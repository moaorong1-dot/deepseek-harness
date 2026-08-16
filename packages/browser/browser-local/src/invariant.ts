/**
 * Package-owned invariant companion for `@deepseek-ai/dsh-browser-local`.
 * @module @deepseek-ai/dsh-browser-local/invariant
 */

/* jscpd:ignore-start */
import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-browser-local'

/** Cordis companion plugin name. */
export const name = 'browser-local-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/**
 * No runtime invariant: browser-local is a stateless provider over the tool
 * bridge. Per-agent page contexts and toolMap keys are validated at load or on
 * each call, and it emits no session events, projections, or owned durable
 * data an independent installer could verify.
 */
const install: InvariantInstaller = () => {}

/**
 * Register this package's invariant companion.
 * @param ctx - Cordis context carrying the invariant service.
 * @returns the installed registration's disposer after setup succeeds.
 */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
/* jscpd:ignore-end */
