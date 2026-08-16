/**
 * Browser-safe projection of plan-progress types: re-exports the pure types
 * from ./types.ts for client aggregates without host-side value imports.
 * @module @deepseek-ai/dsh-tool-update-plan/client
 */

export type {
  PlanProgressSnapshot,
  PlanStep,
  PlanStepStatus,
} from './types.ts'
