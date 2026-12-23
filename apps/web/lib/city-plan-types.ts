export const CITY_ACTION_LIMITS = { indicator: 500, title: 200, department: 120, notes: 2000 } as const;
export const CITY_ACTION_STATUSES = ['planned', 'in_progress', 'done'] as const;

export interface CityAction {
  id: string;
  dimensionSlug: string;
  /** Published indicator key, legacy name or gap reference, fixed when the action opens. */
  indicator: string;
  title: string;
  department: string;
  dueDate: string;
  status: (typeof CITY_ACTION_STATUSES)[number];
  notes: string;
  version: number;
}

export type CityActionInput = Omit<CityAction, 'id' | 'version'> & {
  tenantSlug: string;
  id?: string;
  version?: number;
};
