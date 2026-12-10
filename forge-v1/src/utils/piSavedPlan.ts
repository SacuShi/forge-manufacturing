export type PiPlanMode = 'efficient' | 'balanced' | 'volume';

/** What the player fills in on the PI Planner. */
export interface PiPlanInputs {
  regionId:    number;
  targets:     { type_id: number; name: string; pi_tier: number | null }[];
  colonySlots: number;
  mode:        PiPlanMode;
}

export interface SavedPiPlan extends PiPlanInputs { slot: number; updatedAt: string; }
