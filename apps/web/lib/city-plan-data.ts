import 'server-only';
import { asc, eq } from 'drizzle-orm';
import { cityActions } from '@deep-fryer/db';
import { requireRole } from './auth';
import { userDb } from './db';
import type { CityAction } from './city-plan-types';

// Explicit projection for both reads and save responses.
export const cityActionFields = {
  id: cityActions.id,
  dimensionSlug: cityActions.dimensionSlug,
  indicator: cityActions.indicator,
  title: cityActions.title,
  department: cityActions.department,
  dueDate: cityActions.dueDate,
  status: cityActions.status,
  notes: cityActions.notes,
  version: cityActions.version,
};

export async function cityPlanActions(tenantId: string): Promise<CityAction[]> {
  await requireRole(tenantId, 'viewer');
  return userDb((db) =>
    db.select(cityActionFields)
      .from(cityActions)
      .where(eq(cityActions.tenantId, tenantId))
      .orderBy(asc(cityActions.dueDate), asc(cityActions.id)),
  );
}
