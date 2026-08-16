/**
 * Service Definition for the browser capability seam (`ctx.browser`): a
 * provider-pluggable control surface for driving a browser page on behalf of
 * one agent. The abstract class is never composed directly — a concrete
 * provider (headless Chrome, a local Chrome) subclasses it, implements the
 * abstract methods, and registers as `ctx.browser` (one provider per context;
 * loading a second throws cordis' standard duplicate-service error).
 *
 * Every method takes the owning agent so a provider can keep one page context
 * per agent. The methods the model sees are surfaced by the tool consumer
 * (`@deepseek-ai/dsh-tool-browser`); `currentUrl` is orchestration-internal
 * and never exposed as a model tool.
 * @module @deepseek-ai/dsh-browser
 */

import { Context, Service } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'

export { BrowserError } from './error.ts'
export type { BrowserErrorCode } from './error.ts'
export { assertLoopback } from './whitelist.ts'
export type { AllowRemoteHost, BrowserWhitelistConfig } from './whitelist.ts'
export { assertEvalAllowed } from './eval-filter.ts'
export type { BrowserVerifyRequest, PipVerifyResult } from './verify.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    browser: BrowserService
  }
}

/** Options controlling a page screenshot. */
export interface ScreenshotOptions {
  /** When true, capture the full scrollable page rather than the viewport. */
  readonly fullPage?: boolean
}

/** Options controlling a DOM snapshot. */
export interface DomOptions {
  /** CSS selector restricting the snapshot to a subtree; omitted = whole document. */
  readonly selector?: string
  /** Upper bound on snapshot DOM nodes; large pages are truncated. */
  readonly maxNodes?: number
}

/** Coordinates or selector used to target a click. */
export interface ClickTarget {
  /** CSS selector for the element to click. */
  readonly selector?: string
  /** Viewport-relative x coordinate, used when no selector is given. */
  readonly x?: number
  /** Viewport-relative y coordinate, used when no selector is given. */
  readonly y?: number
}

/** Scroll direction and amount. */
export interface ScrollOptions {
  /** `up`/`down` scroll by `amount` px; `to` scrolls to a scroll-height fraction. */
  readonly direction: 'up' | 'down' | 'to'
  /** Pixels to scroll for `up`/`down`; target scroll-height fraction for `to`. */
  readonly amount?: number
}

/** Condition and deadline for {@link BrowserService.wait}. */
export interface WaitOptions {
  /** A CSS selector to await visibility, or a JS expression to await truthiness. */
  readonly condition: string
  /** Override of the provider default timeout, in milliseconds. */
  readonly timeoutMs?: number
}

/**
 * Abstract browser control surface. Providers implement the abstract methods
 * and, for shared-tab concurrency, manage a page context per agent.
 */
export abstract class BrowserService extends Service {
  constructor(ctx: Context) {
    super(ctx, 'browser')
  }

  /**
   * Navigate the agent's page to a URL. v1 semantics are single-page: the first
   * navigation opens the agent's page; later navigations reuse it.
   * @param agent - the owning live agent.
   * @param url - the target URL, validated by the provider's loopback allowlist.
   */
  abstract navigate(agent: Agent, url: string): Promise<void>

  /**
   * Capture a screenshot of the agent's page and store it as an image
   * attachment.
   * @param agent - the owning live agent.
   * @param opts - viewport vs full-page control.
   * @returns the durable image attachment reference.
   */
  abstract screenshot(agent: Agent, opts?: ScreenshotOptions): Promise<ImageAttachmentRef>

  /**
   * Snapshot the page's DOM as structured text.
   * @param agent - the owning live agent.
   * @param opts - selector subtree and node bound.
   * @returns the DOM snapshot text.
   */
  abstract dom(agent: Agent, opts?: DomOptions): Promise<string>

  /**
   * Snapshot the page's accessibility tree as role+name text.
   * @param agent - the owning live agent.
   * @returns the ARIA snapshot text.
   */
  abstract aria(agent: Agent): Promise<string>

  /**
   * Click an element by selector or by viewport coordinates.
   * @param agent - the owning live agent.
   * @param target - the element or coordinates to click.
   */
  abstract click(agent: Agent, target: ClickTarget): Promise<void>

  /**
   * Type text into the element matched by a selector.
   * @param agent - the owning live agent.
   * @param selector - the target input/textarea.
   * @param text - the text to type.
   */
  abstract type(agent: Agent, selector: string, text: string): Promise<void>

  /**
   * Scroll the page.
   * @param agent - the owning live agent.
   * @param opts - direction and amount.
   */
  abstract scroll(agent: Agent, opts: ScrollOptions): Promise<void>

  /**
   * Evaluate a script in the page. Providers run the eval-script filter first
   * and refuse scripts that reach forbidden storage.
   * @param agent - the owning live agent.
   * @param script - the script to evaluate.
   * @returns the script's return value, JSON-serializable when possible.
   */
  abstract eval(agent: Agent, script: string): Promise<unknown>

  /**
   * Wait until a condition holds or a deadline passes.
   * @param agent - the owning live agent.
   * @param opts - condition and optional timeout override.
   */
  abstract wait(agent: Agent, opts: WaitOptions): Promise<void>

  /**
   * Read the agent's current page URL. Orchestration-internal (used by the
   * verify flow); never exposed to the model as a tool.
   * @param agent - the owning live agent.
   * @returns the current URL.
   */
  abstract currentUrl(agent: Agent): Promise<string>
}

export default BrowserService
