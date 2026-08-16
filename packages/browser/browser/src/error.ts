/**
 * Error vocabulary for the browser capability seam.
 * @module @deepseek-ai/dsh-browser/error
 */

/**
 * Stable error codes the browser seam and its providers surface.
 *
 * - `BROWSER_LOOPBACK_DENIED` — navigation target rejected by the loopback allowlist.
 * - `BROWSER_NO_PROVIDER` — no usable browser provider is composed.
 * - `BROWSER_TIMEOUT` — a browser operation exceeded its deadline.
 * - `BROWSER_EVAL_BLOCKED` — a script was refused by the eval-script filter.
 * - `BROWSER_SNAPSHOT_EMPTY` — the page produced no DOM/ARIA snapshot.
 * - `BROWSER_PAGE_NOT_FOUND` — no page is open for the agent.
 */
export type BrowserErrorCode =
  | 'BROWSER_LOOPBACK_DENIED'
  | 'BROWSER_NO_PROVIDER'
  | 'BROWSER_TIMEOUT'
  | 'BROWSER_EVAL_BLOCKED'
  | 'BROWSER_SNAPSHOT_EMPTY'
  | 'BROWSER_PAGE_NOT_FOUND'

/** Structured error thrown by the browser seam and its providers. */
export class BrowserError extends Error {
  readonly code: BrowserErrorCode

  constructor(message: string, code: BrowserErrorCode) {
    super(message)
    this.name = 'BrowserError'
    this.code = code
  }
}
