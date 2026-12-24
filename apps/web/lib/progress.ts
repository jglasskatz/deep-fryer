import 'server-only';
import { cache } from 'react';
import { and, asc, eq, isNotNull, isNull } from 'drizzle-orm';
import { frameworkDimension } from '@deep-fryer/contract';
import {
  defaultProgressConfig,
  indicatorProgress,
  resolveThreshold,
  type DimensionData,
  type IndicatorProgress,
  type ObservedPoint,
  type ProgressConfig,
  type Ring,
  type TenantConfigMap,
} from '@deep-fryer/core';
import { dimensions, dimensionVersions, tenantBySlug, tenantConfig, type Tenant } from '@deep-fryer/db';
import { userDb } from './db';
import { hasDatabase } from './env';

/**
 * Progress monitoring reads (SPEC-v4 §4). History is every version of a
 * dimension that was ever published — the public record — never drafts.
 * The engine in core turns that history plus the resolved threshold into a
 * status; this module only gathers.
 */

export interface ProgressRow extends IndicatorProgress {
  dimensionSlug: string;
  dimensionName: string;
  ring: Ring;
  displayOrder: number;
  indicatorKey?: string;
  indicatorCleared?: boolean;
  /** True when history has a later point than the one with the published source. */
  sourceMismatch?: boolean;
  /** Planning can only score a target tied to this measure and unit. */
  targetMismatch?: boolean;
  supportingSourceUrl?: string;
  indicator: string;
  unit: string;
  thresholdRef: string | null;
  rationale: string | null;
  source: string | null;
  sourceUrl: string | null;
  geographicScale: string | null;
}

export interface GapRow {
  dimensionSlug: string;
  dimensionName: string;
  indicator: string;
  reason: string;
}

export interface TenantProgress {
  tenant: Tenant;
  config: ProgressConfig;
  rows: ProgressRow[];
  gaps: GapRow[];
}

type Overrides = TenantConfigMap['threshold_overrides'];

export const tenantProgress = cache(async (
  tenantSlug: string,
  mode: 'public' | 'planning' = 'public',
): Promise<TenantProgress | null> => {
  if (!hasDatabase()) return null;
  return userDb(async (db) => {
    const tenant = await tenantBySlug(db, tenantSlug);
    if (!tenant || tenant.archivedAt) return null;

    const [configRows, versionRows] = await Promise.all([
      db.select().from(tenantConfig).where(eq(tenantConfig.tenantId, tenant.id)),
      db
        .select({
          dimensionId: dimensions.id,
          slug: dimensions.slug,
          canonicalSlug: dimensions.canonicalSlug,
          ring: dimensions.ring,
          displayOrder: dimensions.displayOrder,
          currentVersionId: dimensions.publishedVersionId,
          versionId: dimensionVersions.id,
          data: dimensionVersions.data,
          publishedAt: dimensionVersions.publishedAt,
        })
        .from(dimensionVersions)
        .innerJoin(dimensions, eq(dimensions.id, dimensionVersions.dimensionId))
        .where(
          and(
            eq(dimensions.tenantId, tenant.id),
            isNull(dimensions.archivedAt),
            isNotNull(dimensionVersions.publishedAt),
          ),
        )
        // Version number breaks publication-time ties so "latest publication
        // wins" in buildSeries is deterministic.
        .orderBy(asc(dimensions.displayOrder), asc(dimensionVersions.publishedAt), asc(dimensionVersions.versionNum)),
    ]);

    const config = (configRows.find((r) => r.key === 'progress')?.value as ProgressConfig | undefined) ??
      defaultProgressConfig;
    const overrides = (configRows.find((r) => r.key === 'threshold_overrides')?.value ?? {}) as Overrides;

    // Preserve the public series contract. For decisions in a council brief,
    // compare a stable measure only within one unit and geographic scale.
    // A legacy row without a stable identity stands on its own.
    function seriesKey(v: (typeof versionRows)[number], ind: DimensionData['indicators'][number]) {
      if (mode === 'public') return `${v.slug}::${ind.name}`;
      return ind.key && ind.unit && ind.geographic_scale
        ? JSON.stringify([v.dimensionId, ind.key, ind.unit, ind.geographic_scale])
        : JSON.stringify([v.versionId, ind.key, ind.name]);
    }
    const observed = new Map<string, ObservedPoint[]>();
    const current = versionRows.filter((v) => v.versionId === v.currentVersionId);
    for (const v of versionRows) {
      for (const ind of v.data.indicators) {
        if (typeof ind.value !== 'number' || typeof ind.year !== 'number') continue;
        const key = seriesKey(v, ind);
        const list = observed.get(key) ?? [];
        list.push({ year: ind.year, value: ind.value, publishedAt: v.publishedAt! });
        observed.set(key, list);
      }
    }

    const rows: ProgressRow[] = [];
    const gaps: GapRow[] = [];
    for (const v of current) {
      const framework = frameworkDimension(v.slug, v.canonicalSlug);
      for (const ind of v.data.indicators) {
        const measure = framework?.indicators.find(fi =>
          mode === 'planning' && ind.key ? fi.slug === ind.key : fi.name === ind.name);
        const ref = ind.scoring?.threshold_ref ?? measure?.threshold_ref ?? null;
        const threshold = ref ? resolveThreshold(ref, overrides) : undefined;
        // Overrides inherit the framework unit. An edited unit or an unverified
        // custom reference cannot safely give a council brief a target or status.
        const targetMismatch = mode === 'planning' && !!threshold &&
          (!measure || measure.threshold_ref !== ref || !measure.unit || measure.unit !== ind.unit);
        const progress = indicatorProgress(
          observed.get(seriesKey(v, ind)) ?? [],
          threshold && !targetMismatch
            ? {
                target: threshold.target,
                function: threshold.function,
                low: threshold.low,
                high: threshold.high,
                target_year: threshold.target_year,
              }
            : null,
          config,
        );
        rows.push({
          ...progress,
          dimensionSlug: v.slug,
          dimensionName: v.data.name,
          ring: v.ring,
          displayOrder: v.displayOrder,
          indicator: ind.name,
          ...(mode === 'planning' && {
            indicatorKey: ind.key ?? undefined,
            indicatorCleared: ind.value === null,
            targetMismatch,
            supportingSourceUrl: ind.supporting_source_url,
            sourceMismatch: !!progress.current &&
              (progress.current.year !== ind.year || progress.current.value !== ind.value),
          }),
          unit: ind.unit,
          thresholdRef: ref,
          rationale: targetMismatch ? null : threshold?.rationale ?? null,
          source: ind.source || null,
          sourceUrl: ind.source_url || null,
          geographicScale: ind.geographic_scale ?? null,
        });
      }
      for (const gap of v.data.gaps ?? []) {
        gaps.push({
          dimensionSlug: v.slug,
          dimensionName: v.data.name,
          indicator: gap.indicator,
          reason: gap.reason,
        });
      }
    }
    return { tenant, config, rows, gaps };
  });
});

/**
 * CSV for open-data portals and council packets (RFC 4180 quoting). The last
 * column, `sample_data`, is `true` on every row of a portrait seeded with
 * synthetic values (as progress.json's top-level `sample_data` says): a CSV
 * travels without the page's notice, and a comment line would break the
 * portals that read it, so each row carries the mark itself.
 */
export function progressCsv(p: TenantProgress, { sampleData = false }: { sampleData?: boolean } = {}): string {
  const header = [
    'portrait',
    'ring',
    'dimension',
    'indicator',
    'unit',
    'baseline_year',
    'baseline_value',
    'latest_year',
    'latest_value',
    'change_since_baseline',
    'target',
    'target_year',
    'status',
    'expected_now',
    'required_annual_change',
    'geographic_scale',
    'source',
    'source_url',
    'sample_data',
  ];
  const q = (v: unknown) => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [header.join(',')];
  for (const r of p.rows) {
    lines.push(
      [
        p.tenant.slug,
        r.ring,
        r.dimensionName,
        r.indicator,
        r.unit,
        r.baseline?.year,
        r.baseline?.value,
        r.current?.year,
        r.current?.value,
        r.changeSinceBaseline,
        r.target,
        r.targetYear,
        r.status,
        r.expectedNow,
        r.requiredAnnualChange,
        r.geographicScale,
        r.source,
        r.sourceUrl,
        sampleData,
      ]
        .map(q)
        .join(','),
    );
  }
  return `${lines.join('\r\n')}\r\n`;
}
