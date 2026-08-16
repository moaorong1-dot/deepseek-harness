/**
 * Local Service Provider for the browser capability seam. Drives a headless or
 * local Chrome through the browser tool bridge (`ctx.tools`): every method maps
 * to a configured browser tool and dispatches it with
 * `ctx.tools.execute({ callId, name, arguments, agent, signal })`. Each agent
 * gets its own page context (tracked in a `WeakMap`); the first navigation
 * opens the page and later navigations reuse it. Loopback-allowlist and
 * eval-script filtering are enforced here before any navigation or eval.
 * @module @deepseek-ai/dsh-browser-local
 */

import { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { CallId } from '@deepseek-ai/dsh-llm'
import type { ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type {
  ClickTarget,
  DomOptions,
  ScrollOptions,
  ScreenshotOptions,
  WaitOptions,
} from '@deepseek-ai/dsh-browser'
import type { ImageAttachmentRef, ImageMediaType, SaveImageAttachment } from '@deepseek-ai/dsh-attachment'
import {
  assertEvalAllowed,
  assertLoopback,
  BrowserError,
  BrowserService,
} from '@deepseek-ai/dsh-browser'
import type { AllowRemoteHost } from '@deepseek-ai/dsh-browser'

/** The toolMap keys the provider requires; a missing key fails the load. */
const REQUIRED_TOOL_KEYS = [
  'navigate',
  'openPage',
  'listPages',
  'selectPage',
  'screenshot',
  'snapshot',
  'click',
  'clickAt',
  'type',
  'scroll',
  'eval',
  'wait',
  'diff',
] as const

/** One of the required toolMap keys. */
export type RequiredToolKey = (typeof REQUIRED_TOOL_KEYS)[number]

/** Browser tool bridge mapping: each logical operation to its tool name. */
export type ToolMap = Record<RequiredToolKey, string>

/** Deployment choice for how agents share browser resources. */
export type ConcurrencyMode = 'shared-tabs' | 'per-agent-process'

/** Plugin config for the local browser provider. */
export interface Config {
  /** Maps each logical browser operation to the composed tool's name. */
  toolMap: Record<string, string>
  /** When true (default), navigation is restricted to loopback hosts. */
  allowLoopbackOnly?: boolean
  /** Remote hosts allowed when `allowLoopbackOnly` is false. */
  allowRemote?: readonly AllowRemoteHost[]
  /** Page model: shared tabs or one browser process per agent. */
  concurrency?: ConcurrencyMode
  /** Default per-call timeout in milliseconds. */
  defaultTimeoutMs?: number
}

/** Per-agent page context tracked by the provider. */
interface PageContext {
  /** The page id the bridge assigned when the agent's page was opened. */
  pageId?: string
}

/**
 * Reject a toolMap missing a required key at load, before any call can run.
 * @param toolMap - the deployment's browser tool mapping.
 * @throws {@link BrowserError} `BROWSER_NO_PROVIDER` when a key is absent.
 */
export function assertToolMapComplete(toolMap: Record<string, string>): void {
  for (const key of REQUIRED_TOOL_KEYS) {
    if (typeof toolMap[key] !== 'string' || toolMap[key].length === 0) {
      throw new BrowserError(`browser toolMap 缺少必需键 "${key}"`, 'BROWSER_NO_PROVIDER')
    }
  }
}

/** Extract a field from an opaque tool-result value, or a default. */
function field(value: unknown, key: string, fallback: string): string {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return fallback
  const raw = (value as Record<string, unknown>)[key]
  return typeof raw === 'string' ? raw : fallback
}

/** Narrow a media-type string to the image media types the attachment seam stores. */
function asImageMediaType(value: string): ImageMediaType {
  return value === 'image/jpeg' || value === 'image/webp' || value === 'image/gif'
    ? value
    : 'image/png'
}

/**
 * Local browser provider. Dispatches every operation to a configured browser
 * tool through `ctx.tools.execute`, with `AbortSignal.timeout(defaultTimeoutMs)`
 * as each call's cancellation signal.
 */
export class LocalBrowserService extends BrowserService {
  static inject = ['tools', 'attachments']

  static Config: z<Config> = z.object({
    toolMap: z.dict(z.string()),
    allowLoopbackOnly: z.boolean().default(true),
    allowRemote: z.array(z.object({
      host: z.string(),
      port: z.number(),
    })).default([]),
    concurrency: z.union(['shared-tabs', 'per-agent-process']).default('shared-tabs'),
    defaultTimeoutMs: z.number().default(30000),
  }) as z<Config>

  private readonly toolMap: ToolMap
  private readonly allowLoopbackOnly: boolean
  private readonly allowRemote: readonly AllowRemoteHost[]
  private readonly defaultTimeoutMs: number
  private readonly pages = new WeakMap<Agent, PageContext>()
  private counter = 0

  constructor(ctx: Context, config: Config) {
    super(ctx)
    assertToolMapComplete(config.toolMap)
    // assertToolMapComplete guarantees every required key is present and non-empty.
    this.toolMap = config.toolMap as ToolMap
    this.allowLoopbackOnly = config.allowLoopbackOnly ?? true
    this.allowRemote = config.allowRemote ?? []
    this.defaultTimeoutMs = config.defaultTimeoutMs ?? 30000
  }

  private contextFor(agent: Agent): PageContext {
    let context = this.pages.get(agent)
    if (context === undefined) {
      context = {}
      this.pages.set(agent, context)
    }
    return context
  }

  /** Require a page to already be open for the agent. */
  private requirePageId(agent: Agent): string {
    const pageId = this.contextFor(agent).pageId
    if (pageId === undefined) {
      throw new BrowserError('该 agent 尚未打开页面', 'BROWSER_PAGE_NOT_FOUND')
    }
    return pageId
  }

  /**
   * Dispatch one browser tool and return its settled result. The timeout signal
   * aborts the call at `defaultTimeoutMs`; `ctx.tools.execute` resolves (not
   * rejects) even on abort, so a rejected promise here is an infrastructure
   * failure mapped to {@link BrowserError} `BROWSER_NO_PROVIDER`.
   * @param agent - the owning agent for the call.
   * @param name - the composed tool name.
   * @param args - the tool arguments.
   * @returns the settled tool execution result.
   */
  private async call(agent: Agent, name: string, args: unknown): Promise<ToolExecutionResult> {
    const signal = AbortSignal.timeout(this.defaultTimeoutMs)
    try {
      return await this.ctx.tools.execute({
        callId: CallId(`browser-${++this.counter}`),
        name,
        arguments: args,
        agent,
        signal,
      })
    } catch (error) {
      if (error instanceof Error && error.name === 'TimeoutError') {
        throw new BrowserError('浏览器操作超时', 'BROWSER_TIMEOUT')
      }
      throw new BrowserError(
        `浏览器工具调用失败: ${error instanceof Error ? error.message : String(error)}`,
        'BROWSER_NO_PROVIDER',
      )
    }
  }

  /** Turn a settled error result into a {@link BrowserError} with a stable code. */
  private failResult(result: ToolExecutionResult): never {
    const message = result.isError ? result.error.message : '未知浏览器工具错误'
    const info = result.isError ? result.error.info : undefined
    const code = info?.name === 'AbortError'
      ? 'BROWSER_TIMEOUT'
      : 'BROWSER_NO_PROVIDER'
    throw new BrowserError(message, code)
  }

  /** Extract the canonical `value` from a successful result. */
  private value(result: ToolExecutionResult): unknown {
    if (result.isError) this.failResult(result)
    return result.value
  }

  async navigate(agent: Agent, url: string): Promise<void> {
    assertLoopback(url, {
      allowLoopbackOnly: this.allowLoopbackOnly,
      allowRemote: this.allowRemote,
    })
    const context = this.contextFor(agent)
    if (context.pageId === undefined) {
      // First navigation: open the page and remember its id.
      const result = await this.call(agent, this.toolMap.openPage, { url })
      context.pageId = field(this.value(result), 'pageId', '')
      if (context.pageId.length === 0) {
        throw new BrowserError('打开页面未返回 pageId', 'BROWSER_PAGE_NOT_FOUND')
      }
      return
    }
    // Later navigation: reuse the agent's page.
    await this.call(agent, this.toolMap.navigate, { url })
    await this.call(agent, this.toolMap.selectPage, { pageId: context.pageId })
  }

  async screenshot(agent: Agent, opts: ScreenshotOptions = {}): Promise<ImageAttachmentRef> {
    const result = await this.call(agent, this.toolMap.screenshot, {
      fullPage: opts.fullPage ?? false,
    })
    const value = this.value(result)
    const mediaType = field(value, 'mediaType', 'image/png')
    const base64 = field(value, 'base64', field(value, 'data', ''))
    if (base64.length === 0) {
      throw new BrowserError('截图未返回图片数据', 'BROWSER_SNAPSHOT_EMPTY')
    }
    const data = Uint8Array.from(Buffer.from(base64, 'base64'))
    const input: SaveImageAttachment = { data, mediaType: asImageMediaType(mediaType), name: 'browser-screenshot' }
    return this.ctx.attachments.saveImage(input)
  }

  async dom(agent: Agent, opts: DomOptions = {}): Promise<string> {
    const result = await this.call(agent, this.toolMap.snapshot, {
      mode: 'dom',
      ...opts.selector !== undefined ? { selector: opts.selector } : {},
      ...opts.maxNodes !== undefined ? { maxNodes: opts.maxNodes } : {},
    })
    const text = field(this.value(result), 'text', '')
    if (text.length === 0) throw new BrowserError('DOM 快照为空', 'BROWSER_SNAPSHOT_EMPTY')
    return text
  }

  async aria(agent: Agent): Promise<string> {
    const result = await this.call(agent, this.toolMap.snapshot, { mode: 'aria' })
    const text = field(this.value(result), 'text', '')
    if (text.length === 0) throw new BrowserError('ARIA 快照为空', 'BROWSER_SNAPSHOT_EMPTY')
    return filterAria(text)
  }

  async click(agent: Agent, target: ClickTarget): Promise<void> {
    if (target.selector !== undefined) {
      await this.call(agent, this.toolMap.click, { selector: target.selector })
      return
    }
    if (target.x !== undefined && target.y !== undefined) {
      await this.call(agent, this.toolMap.clickAt, { x: target.x, y: target.y })
      return
    }
    throw new BrowserError('click 需要 selector 或 x/y 坐标', 'BROWSER_PAGE_NOT_FOUND')
  }

  async type(agent: Agent, selector: string, text: string): Promise<void> {
    await this.call(agent, this.toolMap.type, { selector, text })
  }

  async scroll(agent: Agent, opts: ScrollOptions): Promise<void> {
    const script = buildScrollScript(opts)
    await this.call(agent, this.toolMap.eval, { script })
  }

  async eval(agent: Agent, script: string): Promise<unknown> {
    assertEvalAllowed(script)
    const result = await this.call(agent, this.toolMap.eval, { script })
    return this.value(result)
  }

  async wait(agent: Agent, opts: WaitOptions): Promise<void> {
    await this.call(agent, this.toolMap.wait, {
      condition: opts.condition,
      ...opts.timeoutMs !== undefined ? { timeoutMs: opts.timeoutMs } : {},
    })
  }

  async currentUrl(agent: Agent): Promise<string> {
    this.requirePageId(agent)
    const result = await this.call(agent, this.toolMap.eval, { script: 'window.location.href' })
    const value = this.value(result)
    return field(value, 'result', field(value, 'value', ''))
  }
}

/**
 * Build the `window.scrollBy` / `window.scrollTo` script for a scroll request.
 * @param opts - direction and amount.
 * @returns the script to evaluate in the page.
 */
export function buildScrollScript(opts: ScrollOptions): string {
  if (opts.direction === 'to') {
    const target = opts.amount ?? 1
    return `window.scrollTo(0, document.body.scrollHeight * ${target})`
  }
  const amount = opts.amount ?? 500
  const delta = opts.direction === 'up' ? -amount : amount
  return `window.scrollBy(0, ${delta})`
}

/**
 * Project an ARIA snapshot to role+name text: keep lines that carry a `role=`
 * or `name=` attribute, dropping structural noise. Best-effort over the bridge
 * snapshot format, not a page-semantics guarantee.
 * @param text - the raw snapshot text.
 * @returns lines carrying role/name attributes, or a fallback when none match.
 */
export function filterAria(text: string): string {
  const kept = text.split('\n').filter(line => /role\s*=/.test(line) || /name\s*=/.test(line))
  if (kept.length === 0) return '[ARIA 快照未包含 role/name 属性]'
  return kept.join('\n')
}

export default LocalBrowserService
