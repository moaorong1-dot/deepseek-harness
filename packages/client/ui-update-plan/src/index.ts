/**
 * Execution checklist surface plugin, node half: an empty apply on the host
 * roster — all behavior lives in the browser half (`./client`).
 * @module @deepseek-ai/dsh-client-ui-update-plan
 */

import type { Context } from '@deepseek-ai/cordis'

/** Node-half plugin name. */
export const name = 'ui-update-plan'

/**
 * Empty host apply: the browser half owns the checklist card.
 * @param _ctx - registrant context (unused on the host side).
 */
export function apply(_ctx: Context): void {
  // The browser half registers the plan-progress card through its own entry.
}
