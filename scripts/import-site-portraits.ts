#!/usr/bin/env tsx
/**
 * Import all 13 existing portraits from `site/data/portraits.json` plus
 * pinned imports (`california`, `san-francisco`) into Postgres so the live
 * deployment lists every existing community doughnut on the homepage and at `/{slug}`.
 *
 * Idempotent: skips any portrait that already has a published dimension version
 * unless `--force` is passed.
 *
 * Usage:
 *   tsx scripts/import-site-portraits.ts [--site-dir /site] [--force]
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { and, eq, isNull } from 'drizzle-orm';
import { slugify, type DimensionData, type Ring } from '@deep-fryer/core';
import {
  appendDimensionVersion,
  dimensions,
  getDb,
  organizationBySlug,
  organizations,
  provisionTenant,
  tenantBySlug,
} from '@deep-fryer/db';
import { importedPortraits } from './portrait-imports.mjs';

interface SiteIndicator {
  name?: string;
  value?: string | number | null;
  unit?: string;
  year?: number | null;
  target?: string | null;
  source?: string;
  source_url?: string;
  geography?: string;
  notes?: string;
}

interface SiteDimension {
  slug: string;
  ring: Ring;
  name: string;
  level: number | null;
  context?: string;
  actions?: string[];
  indicators?: SiteIndicator[];
}

interface SitePortrait {
  slug: string;
  name: string;
  group?: string;
  region?: string;
  population?: string | number | null;
  status?: string;
  dimensions: SiteDimension[];
}

interface PortraitsBundle {
  portraits: SitePortrait[];
}

const SHORT_REGION_BY_SLUG: Record<string, string> = {
  'santa-cruz': 'CA, USA',
  'santa-cruz-county': 'CA, USA',
  watsonville: 'CA, USA',
  carmel: 'CA, USA',
  'monterey-county': 'CA, USA',
  california: 'USA',
  'san-francisco': 'CA, USA',
  nyc: 'NY, USA',
  manhattan: 'NY, USA',
  brooklyn: 'NY, USA',
  queens: 'NY, USA',
  bronx: 'NY, USA',
  'staten-island': 'NY, USA',
};

function parsePopulation(raw: string | number | null | undefined): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return Math.round(raw);
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().toLowerCase();
  const match = cleaned.match(/(\d+(?:[.,]\d+)?)\s*(million|m\b|thousand|k\b)?/);
  if (!match) return undefined;
  let numStr = match[1]!;
  const unit = match[2] ?? '';
  if (unit) {
    const val = Number(numStr.replace(/,/g, ''));
    if (!Number.isFinite(val) || val <= 0) return undefined;
    const mult = unit.startsWith('m') ? 1_000_000 : 1_000;
    return Math.round(val * mult);
  }
  const digits = cleaned.replace(/[^0-9]/g, '');
  if (!digits) return undefined;
  const n = Number(digits);
  return Number.isSafeInteger(n) && n > 0 ? n : undefined;
}

function titleCase(s: string): string {
  return s.replace(/(^|\s)\S/g, (c) => c.toUpperCase());
}

async function ensureOrganization(db: ReturnType<typeof getDb>, groupName: string) {
  const slug = slugify(groupName) || 'community';
  const existing = await organizationBySlug(db, slug);
  if (existing) return existing;
  const [created] = await db
    .insert(organizations)
    .values({ slug, name: groupName })
    .returning();
  if (!created) throw new Error(`failed to create organization ${slug}`);
  return created;
}

async function main() {
  const argv = process.argv.slice(2);
  const siteIdx = argv.indexOf('--site-dir');
  const siteDir =
    siteIdx >= 0 && argv[siteIdx + 1]
      ? argv[siteIdx + 1]!
      : path.resolve(process.cwd(), 'site');
  const force = argv.includes('--force');

  const raw = await readFile(path.join(siteDir, 'data', 'portraits.json'), 'utf8');
  const bundle = JSON.parse(raw) as PortraitsBundle;

  let extra: SitePortrait[] = [];
  try {
    extra = importedPortraits() as unknown as SitePortrait[];
  } catch (err) {
    console.warn(`Could not load pinned imports (california/san-francisco): ${err instanceof Error ? err.message : err}`);
  }

  const seenSlugs = new Set<string>();
  const allPortraits: SitePortrait[] = [];
  for (const p of [...bundle.portraits, ...extra]) {
    if (!p?.slug || seenSlugs.has(p.slug)) continue;
    seenSlugs.add(p.slug);
    allPortraits.push(p);
  }

  const db = getDb();
  let importedCount = 0;
  let skippedCount = 0;

  for (let i = 0; i < allPortraits.length; i++) {
    const p = allPortraits[i]!;
    const existing = await tenantBySlug(db, p.slug);
    if (existing?.firstPublishedAt && !force) {
      console.log(`skip ${p.slug} (already published)`);
      skippedCount++;
      continue;
    }

    const groupName = p.group?.trim() || p.name;
    const org = await ensureOrganization(db, groupName);
    const shortRegion =
      SHORT_REGION_BY_SLUG[p.slug] ??
      (p.region && p.region.length <= 40 ? p.region : undefined);

    let tenant = existing;
    if (!tenant) {
      ({ tenant } = await provisionTenant(db, {
        slug: p.slug,
        name: p.name,
        region: shortRegion,
        population: parsePopulation(p.population),
        description: p.region && p.region !== shortRegion ? p.region : undefined,
        organizationId: org.id,
        familyOrder: i,
      }));
      console.log(`provisioned ${p.slug} (${p.name}) under org '${org.slug}'`);
    }

    const existingDims = await db
      .select()
      .from(dimensions)
      .where(eq(dimensions.tenantId, tenant.id));
    const dimBySlug = new Map(existingDims.map((d) => [d.slug, d]));

    let socialIdx = 0;
    let ecoIdx = 0;
    let dimCount = 0;

    for (const entry of p.dimensions) {
      const slug = slugify(entry.slug || entry.name);
      if (!slug) continue;
      const ring: Ring = entry.ring === 'ecological' ? 'ecological' : 'social';
      const displayOrder = ring === 'ecological' ? 100 + ecoIdx++ : socialIdx++;

      let dim = dimBySlug.get(slug);
      if (dim && dim.displayOrder !== displayOrder) {
        await db.update(dimensions).set({ displayOrder }).where(eq(dimensions.id, dim.id));
        dim = { ...dim, displayOrder };
      }
      if (!dim) {
        [dim] = await db
          .insert(dimensions)
          .values({
            tenantId: tenant.id,
            ring,
            slug,
            canonicalSlug: null,
            displayOrder,
          })
          .returning();
        if (!dim) throw new Error(`failed to insert dimension ${slug} for ${p.slug}`);
        dimBySlug.set(slug, dim);
      }

      const indicators = (entry.indicators ?? []).map((ind) => ({
        name: ind.name?.trim() || titleCase(entry.name),
        value: ind.value ?? null,
        unit: ind.unit ?? '',
        year: typeof ind.year === 'number' ? ind.year : null,
        target: ind.target ?? null,
        source: ind.source ?? '',
        source_url: ind.source_url ?? '',
        confidence: 'medium' as const,
        geographic_scale: 'city' as const,
      }));

      const data: DimensionData = {
        name: titleCase(entry.name),
        icon: '',
        description: '',
        context: entry.context ?? '',
        indicators,
        actions: entry.actions ?? [],
      };

      const version = await appendDimensionVersion(db, {
        dimensionId: dim.id,
        status: 'published',
        data,
        vizLevel: typeof entry.level === 'number' ? entry.level : null,
        origin: 'import',
        publishedAt: new Date(),
      });

      await db
        .update(dimensions)
        .set({ publishedVersionId: version.id, archivedAt: null })
        .where(eq(dimensions.id, dim.id));
      dimCount++;
    }

    await db
      .update(dimensions)
      .set({ archivedAt: new Date() })
      .where(
        and(
          eq(dimensions.tenantId, tenant.id),
          isNull(dimensions.archivedAt),
          isNull(dimensions.publishedVersionId),
        ),
      );

    console.log(`published ${p.slug}: ${dimCount} dimensions`);
    importedCount++;
  }

  console.log(`Done: imported ${importedCount} portrait(s), skipped ${skippedCount}.`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
