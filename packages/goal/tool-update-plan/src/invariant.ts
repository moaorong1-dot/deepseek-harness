/** Package-owned durable plan-progress invariants. @module @deepseek-ai/dsh-tool-update-plan/invariant */

import type { Context } from '@deepseek-ai/cordis'
import type { Session, SessionEvent } from '@deepseek-ai/dsh-session'
import type { InvariantFailure, InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-tool-update-plan'
const STEP_STATUSES = new Set(['pending', 'in_progress', 'completed'])

/** Cordis companion plugin name. */
export const name = 'tool-update-plan-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/**
 * Validate one whole-list plan-progress snapshot before it reaches the durable log.
 *
 * The single-in_progress rule is a durable-shape rule here (the tool enforces
 * it at write time and the protocol pins it), so a violating log fails loudly
 * on replay.
 */
function validateProgress(value: unknown, fail: InvariantFailure): void {
  if (typeof value !== 'object' || value === null) fail('plan/progress must be an object')
  const record = value as Record<string, unknown>
  if (!Array.isArray(record['plan'])) fail('plan/progress plan must be an array')
  const steps = record['plan'] as Record<string, unknown>[]
  const seen = new Set<string>()
  let active = 0
  for (const item of steps) {
    const { step, status } = item as { step?: unknown; status?: unknown }
    if (typeof step !== 'string' || step.length === 0 || step.trim() !== step) {
      fail('plan/progress step must be non-empty and already trimmed')
    }
    if (seen.has(step)) fail(`plan/progress repeats step ${JSON.stringify(step)}`)
    seen.add(step)
    if (typeof status !== 'string' || !STEP_STATUSES.has(status)) {
      fail(`plan/progress carries unknown status ${JSON.stringify(status)}`)
    }
    if (status === 'in_progress') active++
  }
  if (active > 1) fail('plan/progress has more than one step in_progress')
  if (typeof record['updatedAt'] !== 'number') fail('plan/progress updatedAt must be a number')
}

/* jscpd:ignore-start -- package companions share replay and dispatch plumbing */
/** Validate the package-owned event fields and ignore unrelated events. */
function validateEvent(event: SessionEvent, fail: InvariantFailure): void {
  if (event.type === 'plan/progress') validateProgress(event.data, fail)
}

/** Install validation for loaded and newly appended whole-list plan snapshots. */
const install: InvariantInstaller = Object.assign((ctx: Context, fail: InvariantFailure) => {
  for (const session of ctx.sessions.list()) {
    for (const event of session.events) validateEvent(event, fail)
  }
  ctx.on('internal/dispatch', (_mode, eventName, args) => {
    if (eventName !== 'session/event') return
    const event = (args as [Session, SessionEvent])[1]
    validateEvent(event, fail)
  }, { global: true })
}, { inject: ['sessions'] })
/* jscpd:ignore-end */

/**
 * Register the plan-progress invariant companion.
 * @param ctx - Cordis context carrying the invariant service.
 * @returns the installed registration's disposer after setup succeeds.
 */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
