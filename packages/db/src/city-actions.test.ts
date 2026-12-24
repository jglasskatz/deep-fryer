import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { expect, it } from 'vitest';
import {
  appendDimensionVersion, cityActions, dimensions, getDb, latestVersion, organizations,
  provisionTenant, tenantMembers, tenants, users, withAuthContext, withPostgresError,
} from './index.js';

it.skipIf(!process.env.DATABASE_URL)('keeps actions private and their evidence fixed under the app role', async () => {
  const db = getDb();
  const slug = `plan-${randomUUID().slice(0, 8)}`;
  const city = await provisionTenant(db, { name: 'Plan City', slug });
  const tenantId = city.tenant.id;
  const [editor, viewer, outsider] = await db.insert(users)
    .values(['editor', 'viewer', 'outsider'].map((role) => ({ email: `${role}-${slug}@example.org` })))
    .returning();
  try {
    await db.insert(tenantMembers).values([
      { tenantId, userId: editor!.id, role: 'editor' },
      { tenantId, userId: viewer!.id, role: 'viewer' },
    ]);
    const { dimensionId } = city.dimensions.find((d) => d.slug === 'housing')!;
    const draft = (await latestVersion(db, dimensionId))!;
    const input = {
      tenantId, dimensionSlug: 'housing', indicator: draft.data.indicators[0]!.key!,
      title: 'Check coverage', department: 'Housing', dueDate: '2027-05-01', status: 'planned' as const,
    };
    const create = (userId: string, indicator = input.indicator) => withPostgresError(withAuthContext(db, userId, (tx) =>
      tx.insert(cityActions).values({ ...input, indicator }).returning(),
    ));
    await expect(create(editor!.id)).rejects.toMatchObject({ constraint_name: 'city_actions_evidence' });

    const version = await appendDimensionVersion(db, {
      dimensionId, data: draft.data, status: 'published', origin: 'import', publishedAt: new Date(),
    });
    await db.update(dimensions).set({ publishedVersionId: version.id }).where(eq(dimensions.id, dimensionId));

    await expect(create(editor!.id, draft.data.indicators[0]!.name))
      .rejects.toMatchObject({ constraint_name: 'city_actions_evidence' });
    const [opened] = await create(editor!.id);
    const isOpened = eq(cityActions.id, opened!.id);
    const read = (userId: string | null) => withAuthContext(db, userId, (tx) =>
      tx.select().from(cityActions).where(isOpened),
    );
    expect(await read(null)).toEqual([]);
    expect(await read(outsider!.id)).toEqual([]);
    expect(await read(viewer!.id)).toEqual([opened]);
    await expect(create(viewer!.id)).rejects.toThrow();
    const update = (userId: string, version: number) => withPostgresError(withAuthContext(db, userId, (tx) =>
      tx.update(cityActions).set({ version, status: 'done' }).where(isOpened).returning(),
    ));
    expect(await update(viewer!.id, 2)).toEqual([]);
    await expect(update(editor!.id, 3)).rejects.toMatchObject({ code: '23514' });
    await expect(withPostgresError(withAuthContext(db, editor!.id, (tx) =>
      tx.update(cityActions).set({ indicator: 'other', version: 2 }).where(isOpened),
    ))).rejects.toMatchObject({ code: '42501' });
    await expect(withPostgresError(withAuthContext(db, editor!.id, (tx) =>
      tx.delete(cityActions).where(isOpened),
    ))).rejects.toMatchObject({ code: '42501' });

    // Retiring the measure prevents new assignments but does not strand open work.
    await db.update(dimensions).set({ archivedAt: new Date() }).where(eq(dimensions.id, dimensionId));
    await expect(create(editor!.id)).rejects.toMatchObject({ constraint_name: 'city_actions_evidence' });
    expect(await update(editor!.id, 2)).toMatchObject([{ status: 'done', version: 2 }]);
  } finally {
    await db.delete(tenants).where(eq(tenants.id, tenantId));
    await db.delete(organizations).where(eq(organizations.id, city.tenant.organizationId));
    await db.delete(users).where(inArray(users.id, [editor!.id, viewer!.id, outsider!.id]));
  }
});
