/**
 * Execution checklist surface plugin, browser half: the ProgressCard entry in
 * the conversation.input.dock strip (after GoalBar). Projection-mode surface —
 * the live checklist arrives through `useProjection('plan-progress')` (seeded
 * by the history tail page, updated by session/projection frames), so this
 * plugin owns no store and no event listener. The card is read-only; the
 * model's `update_plan` tool owns checklist mutations.
 */
import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
// Type-only: pulls the ui-conversation SlotMap merge (the input.dock entry).
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@deepseek-ai/dsh-client-locale/client'
// Type-only: the `plan-progress` SessionProjectionMap key merge (single source,
// the domain's pure outlet).
import type { PlanProgressSnapshot } from '@deepseek-ai/dsh-tool-update-plan/client'
import { ProgressDock } from './ProgressCard.tsx'
import { en, zh, type UpdatePlanKey } from './locales.ts'

export { ProgressCard, ProgressDock } from './ProgressCard.tsx'
export type { UpdatePlanKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** The progress card's copy. */
    'update-plan': UpdatePlanKey
  }
}

/** Dictionary namespace owned by this plugin. */
const NS = 'update-plan'

/** Required services: the dock slot registry and the locale registry. */
export const inject = ['slots', 'locale']

/**
 * Client plugin body: register the progress card dock entry.
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-update-plan: dictionaries')

  ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
    name: 'conversation.input.dock',
    id: 'update-plan',
    order: 15,
    locale: NS,
  }, ProgressDock))
}

/** The projection value type consumed by the dock adapter (whole snapshot or null). */
export type ProgressProjection = PlanProgressSnapshot | null
