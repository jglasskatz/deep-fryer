import { randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  appendDimensionVersion, auditLog, dimensions, getDb, latestVersion, organizations,
  provisionTenant, tenantConfig, tenantMembers, tenants, users, type Tenant,
} from '@deep-fryer/db';
import { unwrap } from './action-result';
import { saveCityAction } from './city-plan-actions';
import { cityPlanActions } from './city-plan-data';
import { planEvidence } from './city-plan';
import { tenantProgress } from './progress';
import type { CityActionInput } from './city-plan-types';

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
let signedIn: string | null = null;
vi.mock('@/auth', () => ({
  auth: vi.fn(async () => (await import('../test/database-session')).databaseSession(signedIn)),
}));

const draft: CityActionInput = {
  tenantSlug: 'harbour', dimensionSlug: 'housing', indicator: 'gap-in-local-data',
  title: 'Verify the local denominator', department: 'Housing team', dueDate: '2028-02-29',
  notes: 'Confidential draft memo', status: 'planned',
};

describe.skipIf(!process.env.DATABASE_URL)('city action register', () => {
  const saved = process.env.AUTH_SECRET;
  const cities: Tenant[] = [];
  const people = { editor: '', viewer: '', outsider: '' };
  let local: Tenant;
  let other: Tenant;
  let housingId: string;
  let indicator: string;
  let input: CityActionInput;

  beforeAll(async () => {
    process.env.AUTH_SECRET = 'test-secret';
    const db = getDb();
    for (const name of ['Harbour', 'Valley']) {
      const city = await provisionTenant(db, { name, slug: `plan-${randomUUID().slice(0, 8)}` });
      cities.push(city.tenant);
      const { dimensionId } = city.dimensions.find((d) => d.slug === 'housing')!;
      const original = (await latestVersion(db, dimensionId))!;
      const version = await appendDimensionVersion(db, {
        dimensionId, status: 'published', origin: 'import', publishedAt: new Date(),
        data: {
          ...original.data,
          gaps: [{
            indicator: name === 'Harbour' ? draft.indicator : 'another-city-gap',
            reason: 'Unmeasured', searched_at: '2026-01-01', scales_tried: ['city'],
          }],
        },
      });
      await db.update(dimensions).set({ publishedVersionId: version.id }).where(eq(dimensions.id, dimensionId));
      if (name === 'Harbour') {
        housingId = dimensionId;
        indicator = version.data.indicators[0]!.key!;
      }
    }
    local = cities[0]!;
    other = cities[1]!;
    input = { ...draft, tenantSlug: local.slug };
    for (const role of ['editor', 'viewer', 'outsider'] as const) {
      const [user] = await db.insert(users).values({ email: `${randomUUID()}@example.org` }).returning();
      people[role] = user!.id;
      if (role !== 'outsider') await db.insert(tenantMembers).values({ tenantId: local.id, userId: user!.id, role });
    }
    // One editor in both cities tests tenant predicates independently from role checks.
    await db.insert(tenantMembers).values({ tenantId: other.id, userId: people.editor, role: 'editor' });
  });

  afterAll(async () => {
    signedIn = null;
    if (saved === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = saved;
    const db = getDb();
    for (const city of cities) {
      await db.delete(tenants).where(eq(tenants.id, city.id));
      await db.delete(organizations).where(eq(organizations.id, city.organizationId));
    }
    await db.delete(users).where(inArray(users.id, Object.values(people).filter(Boolean)));
  });

  it.each([
    { title: ' ' }, { department: ' ' }, { indicator: '' }, { dueDate: '2027-02-29' },
    { dueDate: '0000-01-01' }, { dueDate: '2027-03-01T00:00:00Z' }, { notes: 'a'.repeat(2001) },
    { id: randomUUID() }, { version: 1 }, { id: randomUUID(), version: 0 },
    { tenantId: randomUUID() }, { status: 'published' },
  ])('rejects invalid fields or an incomplete edit for an editor (%#)', async (change) => {
    signedIn = people.editor;
    const result = await saveCityAction({ ...input, ...change } as CityActionInput);
    expect(result).toMatchObject({ ok: false });
    if (!result.ok) expect(result.error).not.toContain('logged');
  });

  it('shares saved work with viewers and refuses unauthorised reads and writes', async () => {
    signedIn = people.editor;
    const created = unwrap(await saveCityAction(input));
    expect(created).toMatchObject({ indicator: input.indicator, version: 1, dueDate: input.dueDate });
    expect(created).not.toHaveProperty('tenantId');
    signedIn = people.viewer;
    expect(await cityPlanActions(local.id)).toContainEqual(created);
    expect(await saveCityAction({ ...input, ...created, status: 'done' })).toMatchObject({
      ok: false, error: expect.stringContaining('editor'),
    });
    signedIn = people.outsider;
    await expect(cityPlanActions(local.id)).rejects.toThrow('viewer');
    expect(await saveCityAction(input)).toMatchObject({ ok: false, error: expect.stringContaining('editor') });
  });

  it('refuses foreign evidence, switched links and edits across two authorised portraits', async () => {
    signedIn = people.editor;
    const created = unwrap(await saveCityAction({ ...input, indicator }));
    for (const change of [{ indicator: 'another-city-gap' }, { dimensionSlug: 'food' }]) {
      expect(await saveCityAction({ ...input, ...change })).toMatchObject({
        ok: false, error: expect.stringContaining('published'),
      });
    }
    for (const change of [{ tenantSlug: other.slug }, { indicator: input.indicator }]) {
      expect(await saveCityAction({ ...input, ...created, ...change })).toMatchObject({
        ok: false, error: expect.stringContaining('Reload'),
      });
    }
    expect(await cityPlanActions(other.id)).toEqual([]);
    expect(await cityPlanActions(local.id)).toContainEqual(created);
  });

  it('accepts one concurrent edit, audits only metadata and leaves the measured Doughnut untouched', async () => {
    signedIn = people.editor;
    const db = getDb();
    const published = await latestVersion(db, housingId);
    const opened = unwrap(await saveCityAction({ ...input, indicator }));
    const edits = await Promise.all(['A', 'B'].map((notes) =>
      saveCityAction({ ...input, ...opened, status: 'done', notes }),
    ));
    expect(edits.filter((e) => e.ok)).toHaveLength(1);
    expect(edits.find((e) => !e.ok)).toMatchObject({ error: expect.stringContaining('Reload') });
    const action = (await cityPlanActions(local.id)).find((a) => a.id === opened.id);
    expect(action).toMatchObject({ status: 'done', version: 2 });
    expect(await latestVersion(db, housingId)).toEqual(published);
    const log = await db.select().from(auditLog).where(eq(auditLog.entityId, opened.id)).orderBy(auditLog.id);
    expect(log.map(({ userId, entity, action, before, after }) => ({ userId, entity, action, before, after }))).toEqual([
      { userId: people.editor, entity: 'city_action', action: 'create', before: null,
        after: { version: 1, status: 'planned', dueDate: input.dueDate } },
      { userId: people.editor, entity: 'city_action', action: 'update', before: { version: 1 },
        after: { version: 2, status: 'done', dueDate: input.dueDate } },
    ]);
  });

  it('compares only compatible city measurements and assigns an explicit gap after a prior measurement', async () => {
    signedIn = people.editor;
    const db = getDb();
    const { data } = (await latestVersion(db, housingId))!;
    const ind = data.indicators[0]!;
    await db.update(tenantConfig).set({
      value: { 'housing.cost-burdened-renters': { target: 50, rationale: 'Adopted local percentage' } },
    }).where(and(eq(tenantConfig.tenantId, local.id), eq(tenantConfig.key, 'threshold_overrides')));
    const series = [
      { ...ind, value: 12, year: 2020, geographic_scale: 'county' as const },
      { ...ind, value: 7, year: 2021, geographic_scale: 'city' as const, unit: 'households',
        source_url: 'https://city.example/survey', supporting_source_url: 'https://city.example/correction' },
      { ...ind, value: 45, year: 2022, geographic_scale: 'city' as const },
      { ...ind, value: null, year: 2022, geographic_scale: 'city' as const },
    ];
    for (const point of series) {
      const v = await appendDimensionVersion(db, {
        dimensionId: housingId, status: 'published', origin: 'import', publishedAt: new Date(),
        data: { ...data, indicators: [point], gaps: point.value === null
          ? [{ indicator, reason: 'Measure withdrawn', scales_tried: [], searched_at: '2026-01-01' }] : [] },
      });
      await db.update(dimensions).set({ publishedVersionId: v.id }).where(eq(dimensions.id, housingId));
      if (point.value === 7) {
        const plan = await tenantProgress(local.slug, 'planning');
        expect(plan?.rows[0]).toMatchObject({ status: 'no_target', target: null, targetMismatch: true });
        const [item] = planEvidence(plan);
        expect(item).toMatchObject({ status: 'target_mismatch', observation: '7 households (2021)',
          url: point.source_url, supportingUrl: point.supporting_source_url });
        expect(item?.goal).toBeUndefined();
        expect(item?.caveat).toContain('unit');
        const published = (await tenantProgress(local.slug))?.rows[0];
        expect(published).toMatchObject({ target: 50, status: 'met' });
        expect(published).not.toHaveProperty('supportingSourceUrl');
      }
      if (point.value === 45) {
        const plan = await tenantProgress(local.slug, 'planning');
        expect(plan?.rows[0]?.series).toEqual([{ value: 45, year: 2022 }]);
        expect(plan?.rows[0]).toMatchObject({ target: 50, status: 'met', targetMismatch: false });
        expect((await tenantProgress(local.slug))?.rows[0]?.series).toHaveLength(3);
      }
    }
    const evidence = planEvidence(await tenantProgress(local.slug, 'planning'));
    expect(evidence).toHaveLength(1);
    expect(evidence[0]).toMatchObject({ indicator, name: ind.name, status: 'gap', caveat: 'Measure withdrawn' });
    expect(evidence[0]?.observation).toBeUndefined();
    expect(unwrap(await saveCityAction({ ...input, indicator }))).toMatchObject({ indicator, status: 'planned' });
  });
});
