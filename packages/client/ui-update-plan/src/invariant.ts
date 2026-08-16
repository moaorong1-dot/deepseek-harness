/** Package-owned invariant companion for the plan-progress UI package. @module @deepseek-ai/dsh-client-ui-update-plan/invariant */

import type { Context } from '@deepseek-ai/cordis'
import type { InvariantFailure, InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-client-ui-update-plan'

/** Cordis companion plugin name. */
export const name = 'ui-update-plan-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/**
 * Install the package invariant companion. The durable plan-progress stream
 * is validated by the owning `@deepseek-ai/dsh-tool-update-plan` package; this
 * UI package adds no durable event of its own.
 * @param ctx - Cordis context carrying the invariant service.
 * @returns the installed registration's disposer after setup succeeds.
 */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))

/** No runtime invariant: this package owns no durable event or data relation. */
const install: InvariantInstaller = Object.assign((_ctx: Context, _fail: InvariantFailure) => {
  // The plan-progress stream contract belongs to dsh-tool-update-plan.
}, { inject: [] })
