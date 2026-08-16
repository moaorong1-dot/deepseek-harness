/**
 * Pure types of the plan-progress domain: the ONE home of the
 * `plan-progress` projection-key declaration plus its payload types, free of
 * this package's host-side value imports (dsh-tools, zod).
 *
 * @module @deepseek-ai/dsh-tool-update-plan/types
 */

/** One plan step's status in the update_plan checklist. */
export type PlanStepStatus = 'pending' | 'in_progress' | 'completed'

/** One checklist item of the execution plan. */
export interface PlanStep {
  /** What the step is — a short imperative line. */
  readonly step: string
  /** Current status. */
  readonly status: PlanStepStatus
}

/** Full durable snapshot written by each `plan/progress` event. */
export interface PlanProgressSnapshot {
  /** The complete replacement checklist. */
  readonly plan: readonly PlanStep[]
  /** Optional explanation accompanying this update. */
  readonly explanation?: string
  /** Epoch milliseconds of the update. */
  readonly updatedAt: number
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    /**
     * The session's latest whole update_plan checklist (the latest
     * `plan/progress` snapshot), or `null` before the first update.
     * Whole-value rule: every `plan/progress` carries the complete
     * replacement list, so the fold is last-wins.
     */
    'plan-progress': PlanProgressSnapshot | null
  }
}
