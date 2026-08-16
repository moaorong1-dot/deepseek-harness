/**
 * Model-facing `update_plan` tool: maintains the execution-phase checklist as
 * a whole-value replacement `plan/progress` snapshot on the calling agent's
 * session. Replay is last-write-wins; UIs render from session events through
 * the `plan-progress` projection unit. Plan mode is a planning collaboration
 * state, not a checklist — calling this tool while plan mode is active is
 * rejected, matching the Codex protocol.
 * @module @deepseek-ai/dsh-tool-update-plan
 */

import type { Context } from '@deepseek-ai/cordis'
import { z as zod } from 'zod'
import type { ZodType } from 'zod'
import { defineTool } from '@deepseek-ai/dsh-tools'
// Type-only: resolves ctx.planMode for the plan-mode rejection check.
import type {} from '@deepseek-ai/dsh-plan-mode'
import { foldPlanMode } from '@deepseek-ai/dsh-plan-mode'
// Type-only: resolves ctx.sessionProjections for the optional unit child.
import type {} from '@deepseek-ai/dsh-session-projection'
import type { PlanProgressSnapshot, PlanStep, PlanStepStatus } from './types.ts'
// The `plan-progress` projection-key declaration lives in src/types.ts (its
// one home); this re-export projects the type face onto the package root AND
// keeps the module edge in the emitted index.d.ts, so aggregate programs
// consuming the declarations still receive the SessionProjectionMap merge.
export type * from './types.ts'

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /**
     * Whole-replacement execution checklist snapshot. The last `plan/progress`
     * wins; a log with none folds to null through the `plan-progress` unit.
     */
    'plan/progress': PlanProgressSnapshot
  }
}

export const name = 'tool-update-plan'
export const inject = ['tools', 'planMode']

const STATUSES: readonly PlanStepStatus[] = ['pending', 'in_progress', 'completed']

const DESCRIPTION
  = 'Record and update the execution-phase task checklist for the current work. '
  + 'Send the ENTIRE checklist every call — it REPLACES the previous list (no partial '
  + 'updates, no per-item edits). At most one step may be in_progress at a time; while work '
  + 'remains, exactly one active step should be in_progress. Mark a step completed the moment '
  + 'it is done; keep unstarted steps pending. Skip the list for trivial single-step work. '
  + 'Statuses: pending (not started), in_progress (being worked on now), completed (finished).'

/** Wire payload schema of the `plan-progress` projection. */
const progressProjectionSchema = zod.union([
  zod.object({
    plan: zod.array(zod.object({
      step: zod.string(),
      status: zod.union([
        zod.literal('pending'),
        zod.literal('in_progress'),
        zod.literal('completed'),
      ]),
    })),
    explanation: zod.string().optional(),
    updatedAt: zod.number(),
  }),
  zod.null(),
]) as ZodType<PlanProgressSnapshot | null>

/** Canonical tool output: the accepted checklist plus status counts. */
interface UpdatePlanOutput {
  readonly plan: readonly PlanStep[]
  readonly counts: {
    readonly pending: number
    readonly inProgress: number
    readonly completed: number
  }
}

/**
 * Validate the value constraints the ParameterSchemaSpec can't express and
 * build the canonical {@link PlanStep}[]: trimmed non-empty unique steps, and
 * at most one `in_progress` item. The registry has already enforced the status
 * enum and rejected unknown step keys; the cast below records that guarantee.
 * @param raw - the model-supplied list, already schema-checked.
 * @returns the canonical list.
 */
function toPlanSteps(raw: { step: string; status: string }[]): PlanStep[] {
  const steps: PlanStep[] = []
  const seen = new Set<string>()
  let active = 0
  for (const item of raw) {
    const step = item.step.trim()
    if (step.length === 0) {
      throw new Error('invalid plan step: `step` must be a non-empty string')
    }
    if (seen.has(step)) {
      throw new Error(`invalid plan steps: duplicate step ${JSON.stringify(step)}`)
    }
    seen.add(step)
    if (item.status === 'in_progress') active++
    steps.push({ step, status: item.status as PlanStepStatus })
  }
  if (active > 1) {
    throw new Error(`invalid plan steps: at most one step may be in_progress (got ${active})`)
  }
  return steps
}

/** Count statuses of one accepted checklist. */
function countsOf(steps: readonly PlanStep[]): UpdatePlanOutput['counts'] {
  let pending = 0
  let inProgress = 0
  let completed = 0
  for (const step of steps) {
    if (step.status === 'pending') pending++
    else if (step.status === 'in_progress') inProgress++
    else completed++
  }
  return { pending, inProgress, completed }
}

/**
 * Register the `update_plan` tool on `ctx.tools` and, when the
 * session-projection seam is composed, the `plan-progress` unit.
 * @param ctx - registrant context carrying the tool registry and plan-mode controller.
 */
export function apply(ctx: Context): void {
  // The unit child activates only when a projection registry is composed
  // (headless assemblies without the seam stay unaffected). Last-wins fold of
  // whole `plan/progress` snapshots; every other event returns the same state
  // reference.
  ctx.inject(['sessionProjections'], (projectionCtx) => {
    projectionCtx.sessionProjections.register<'plan-progress', PlanProgressSnapshot | null>({
      key: 'plan-progress',
      schema: progressProjectionSchema,
      init: () => null,
      apply: (state, event) => {
        if (event.type === 'plan/progress') return event.data
        return state
      },
      view: state => state,
      stateVersion: 1,
    })
  })

  ctx.tools.register(defineTool({
    name: 'update_plan',
    description: DESCRIPTION,
    parameters: {
      plan: {
        type: 'array',
        required: true,
        description: 'The COMPLETE checklist, replacing any previous list.',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            step: { type: 'string', required: true, description: 'What the step is — a short imperative line.' },
            status: {
              type: 'string',
              required: true,
              enum: [...STATUSES],
              description: 'pending (not started) | in_progress (now) | completed (done).',
            },
          },
        },
      },
      explanation: {
        type: 'string',
        description: 'Optional explanation for this checklist update.',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          plan: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                step: { type: 'string', required: true },
                status: { type: 'string', required: true, enum: [...STATUSES] },
              },
            },
          },
          counts: {
            type: 'object',
            additionalProperties: false,
            required: true,
            properties: {
              pending: { type: 'integer', required: true },
              inProgress: { type: 'integer', required: true },
              completed: { type: 'integer', required: true },
            },
          },
        },
      },
      render: (_args, value: UpdatePlanOutput) => [{
        type: 'text',
        text: `Plan updated: ${value.counts.completed} completed, `
          + `${value.counts.inProgress} in progress, ${value.counts.pending} pending.`,
      }],
    },
    execute: (args, exec) => {
      const agent = exec.agent
      if (agent === undefined) throw new Error('update_plan requires a calling agent')
      if (foldPlanMode(agent.session.events)) {
        throw new Error('update_plan is unavailable in plan mode; it tracks execution, not planning')
      }
      const steps = toPlanSteps(args.plan)
      const snapshot: PlanProgressSnapshot = {
        plan: steps,
        ...args.explanation === undefined || args.explanation === ''
          ? {}
          : { explanation: args.explanation },
        updatedAt: Date.now(),
      }
      agent.session.append('plan/progress', snapshot)
      return Promise.resolve({
        plan: steps,
        counts: countsOf(steps),
      })
    },
    presentCall: args => ({
      card: 'generic',
      title: 'Update plan progress',
      kind: 'other',
      rawInput: args,
    }),
  }))
}
