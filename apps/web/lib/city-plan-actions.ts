'use server';

import { revalidatePath } from 'next/cache';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { cityActions, postgresError } from '@deep-fryer/db';
import { action, UserError } from './action-result';
import { audit } from './audit';
import { requireTenantRole, requireUserId } from './auth';
import { userDb } from './db';
import { cityActionFields } from './city-plan-data';
import {
  CITY_ACTION_LIMITS as limits,
  CITY_ACTION_STATUSES,
  type CityAction,
  type CityActionInput,
} from './city-plan-types';

const inputSchema = z.strictObject({
  tenantSlug: z.string().min(1).max(200),
  dimensionSlug: z.string().min(1).max(200),
  indicator: z.string().max(limits.indicator).regex(/\S/, 'Select an indicator or data gap.'),
  title: z.string().trim().min(1).max(limits.title),
  department: z.string().trim().min(1).max(limits.department),
  dueDate: z.iso.date().refine((v) => !v.startsWith('0000'), 'Choose a valid date.'),
  status: z.enum(CITY_ACTION_STATUSES),
  notes: z.string().trim().max(limits.notes),
  id: z.uuid().optional(),
  version: z.number().int().positive().max(2147483646).optional(),
}).refine((v) => (v.id === undefined) === (v.version === undefined), {
  message: 'An edit needs both the action ID and its version. Reload the plan.',
});

export const saveCityAction = action(async (input: CityActionInput): Promise<CityAction> => {
  await requireUserId();
  const { tenant } = await requireTenantRole(input.tenantSlug, 'editor');
  const { tenantSlug, dimensionSlug, indicator, id, version, ...fields } = inputSchema.parse(input);
  if (tenant.archivedAt) throw new UserError('Archived portraits cannot be edited.');

  const saved = await userDb(async (db) => {
    // A single conditional update decides the winner when editors race.
    const query = id && version
      ? db.update(cityActions)
          .set({ ...fields, version: version + 1 })
          .where(and(
            eq(cityActions.tenantId, tenant.id),
            eq(cityActions.id, id),
            eq(cityActions.version, version),
            eq(cityActions.dimensionSlug, dimensionSlug),
            eq(cityActions.indicator, indicator),
          ))
          .returning(cityActionFields)
      : db.insert(cityActions)
          .values({ ...fields, tenantId: tenant.id, dimensionSlug, indicator })
          .returning(cityActionFields);

    const [row] = await query.catch((err: unknown) => {
      if (postgresError(err)?.constraint_name === 'city_actions_evidence') {
        throw new UserError('Select a current published indicator or data gap in this portrait.');
      }
      throw err;
    });
    if (!row) throw new UserError('This action changed or is unavailable. Reload the plan and try again.');

    // The audit trail records accountability without copying staff-written text.
    await audit(
      tenant.id, 'city_action', row.id, id ? 'update' : 'create',
      version ? { version } : null,
      { version: row.version, status: row.status, dueDate: row.dueDate },
      db,
    );
    return row;
  });

  revalidatePath(`/${tenantSlug}/admin/plan`);
  return saved;
});
