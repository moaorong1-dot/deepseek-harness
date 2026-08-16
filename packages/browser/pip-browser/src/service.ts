/**
 * 画中画域服务（`ctx.pip`）：标注状态机 + /pip 命令执行 + verify 转发。
 *
 * 状态唯一权威是会话日志（pip/* 事件，投影折叠纯函数），服务内仅维护
 * per-session 增量投影缓存（对齐 dsh-goal 的 cache/sync 模式）。Remote 方法
 * 的 agent 参数由 typert wire identity 解析。
 * @module @deepseek-ai/dsh-pip-browser/service
 */

import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { assertLoopback, BrowserError } from '@deepseek-ai/dsh-browser'
import type { BrowserWhitelistConfig } from '@deepseek-ai/dsh-browser'
import type { BrowserVerifyRequest, PipVerifyResult } from '@deepseek-ai/dsh-browser/verify'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { Session } from '@deepseek-ai/dsh-session'
import { TypertRemoteService, Remote } from '@deepseek-ai/dsh-typert-protocol'
import { executeBrowserVerify } from '@deepseek-ai/dsh-tool-browser'
import { PipError } from './error.ts'
import { formatAnnotationMessage } from './format.ts'
import { applyPipProjection, emptyPipProjection, MAX_PROJECTION_ANNOTATIONS } from './projection.ts'
import type {
  AddAnnotationRequest,
  EnrichAnnotationRequest,
  PipAnnotationSnapshot,
  PipProjection,
  RemoveAnnotationRequest,
  SendAnnotationsRequest,
  SendAnnotationsResult,
} from './types.ts'

/** 单条标注反馈长度的协议硬上限（invariant 同步校验，配置只能收窄）。 */
export const MAX_ANNOTATION_CHARS = 2000
/** 标注 id 长度上限。 */
const MAX_ANNOTATION_ID = 200
/** 补采 eval 返回的样式键上限（与事件 invariant 对齐）。 */
const MAX_STYLE_KEYS = 20
/** 补采 elementPath 长度上限（与事件 invariant 对齐）。 */
const MAX_ELEMENT_PATH = 500
/** 补采默认超时。 */
const DEFAULT_ENRICH_TIMEOUT_MS = 5000

/** pip 域部署配置。 */
export interface Config {
  /** enrich 完成后是否自动单条注入（默认关）。 */
  autoSendDefault?: boolean
  /** 跨源补采超时毫秒数（默认 5000）。 */
  enrichTimeoutMs?: number
  /** 单次批量发送上限（1..50，默认 50）。 */
  maxAnnotations?: number
  /** 单条标注反馈长度上限（1..2000，默认 2000）。 */
  maxAnnotationChars?: number
  /** 画中画导航回环白名单（默认仅 loopback）。 */
  whitelist?: BrowserWhitelistConfig
}

/** 解析后的 pip 域配置。 */
export interface ResolvedConfig {
  readonly autoSendDefault: boolean
  readonly enrichTimeoutMs: number
  readonly maxAnnotations: number
  readonly maxAnnotationChars: number
  readonly whitelist: BrowserWhitelistConfig
}

/** 校验白名单配置形状（assertLoopback 消费的部署策略）。 */
function resolveWhitelist(config: BrowserWhitelistConfig | undefined): BrowserWhitelistConfig {
  if (config === undefined) return { allowLoopbackOnly: true }
  if (typeof config !== 'object' || config === null) throw new Error('pip-browser: whitelist must be an object')
  const unknown = Object.keys(config).filter(key => key !== 'allowLoopbackOnly' && key !== 'allowRemote')
  if (unknown.length > 0) {
    throw new Error(`pip-browser: whitelist has unknown key(s) ${unknown.join(', ')}`)
  }
  const allowLoopbackOnly = config.allowLoopbackOnly
  if (allowLoopbackOnly !== undefined && typeof allowLoopbackOnly !== 'boolean') {
    throw new Error('pip-browser: whitelist.allowLoopbackOnly must be a boolean')
  }
  const allowRemote = config.allowRemote
  if (allowRemote !== undefined) {
    if (!Array.isArray(allowRemote)) throw new Error('pip-browser: whitelist.allowRemote must be an array')
    for (const entry of allowRemote) {
      if (typeof entry !== 'object' || entry === null
        || typeof entry.host !== 'string' || entry.host.trim().length === 0
        || (entry.port !== undefined
          && (!Number.isSafeInteger(entry.port) || entry.port < 1 || entry.port > 65535))) {
        throw new Error('pip-browser: whitelist.allowRemote entries need a non-empty host and an optional 1-65535 port')
      }
    }
  }
  return {
    ...allowLoopbackOnly === undefined ? { allowLoopbackOnly: true } : { allowLoopbackOnly },
    ...allowRemote === undefined ? {} : { allowRemote },
  }
}

/**
 * 解析并校验 pip 域配置（未知键与非法值加载即失败）。
 * @param config - 原始配置。
 * @returns 分离的已解析配置。
 */
export function resolveConfig(config: Config): ResolvedConfig {
  const unknown = Object.keys(config).filter(key =>
    key !== 'autoSendDefault' && key !== 'enrichTimeoutMs' && key !== 'maxAnnotations'
    && key !== 'maxAnnotationChars' && key !== 'whitelist')
  if (unknown.length > 0) throw new Error(`pip-browser: unknown config key(s) ${unknown.join(', ')}`)
  const enrichTimeoutMs = config.enrichTimeoutMs ?? DEFAULT_ENRICH_TIMEOUT_MS
  if (!Number.isSafeInteger(enrichTimeoutMs) || enrichTimeoutMs < 1 || enrichTimeoutMs > 60_000) {
    throw new Error('pip-browser: enrichTimeoutMs must be an integer in 1..60000')
  }
  const maxAnnotations = config.maxAnnotations ?? MAX_PROJECTION_ANNOTATIONS
  if (!Number.isSafeInteger(maxAnnotations) || maxAnnotations < 1 || maxAnnotations > MAX_PROJECTION_ANNOTATIONS) {
    throw new Error(`pip-browser: maxAnnotations must be an integer in 1..${MAX_PROJECTION_ANNOTATIONS}`)
  }
  const maxAnnotationChars = config.maxAnnotationChars ?? MAX_ANNOTATION_CHARS
  if (!Number.isSafeInteger(maxAnnotationChars) || maxAnnotationChars < 1 || maxAnnotationChars > MAX_ANNOTATION_CHARS) {
    throw new Error(`pip-browser: maxAnnotationChars must be an integer in 1..${MAX_ANNOTATION_CHARS}`)
  }
  return {
    autoSendDefault: config.autoSendDefault === true,
    enrichTimeoutMs,
    maxAnnotations,
    maxAnnotationChars,
    whitelist: resolveWhitelist(config.whitelist),
  }
}

/** per-session 增量投影缓存。 */
interface PipCache {
  state: PipProjection
  observedSeq: number
}

/** 校验并规范化一条 client 标注上报（wire 边界）。 */
function normalizeAnnotationRequest(request: AddAnnotationRequest, maxAnnotationChars: number): PipAnnotationSnapshot {
  const invalid = (message: string): PipError => new PipError(message, 'PIP_INVALID_REQUEST')
  if (typeof request !== 'object' || request === null) throw invalid('annotation request must be an object')
  const id = request.id
  if (typeof id !== 'string' || id.trim().length === 0 || id.length > MAX_ANNOTATION_ID) {
    throw invalid(`annotation id must be a non-empty string of at most ${MAX_ANNOTATION_ID} characters`)
  }
  const pageUrl = request.pageUrl
  if (typeof pageUrl !== 'string' || pageUrl.length === 0 || pageUrl.length > 2000) {
    throw invalid('annotation pageUrl must be 1-2000 characters')
  }
  const element = request.element
  const coordinates = request.coordinates
  if (element === undefined && coordinates === undefined) {
    throw invalid('annotation must carry element or coordinates')
  }
  if (element !== undefined) {
    if (typeof element !== 'object' || element === null) throw invalid('annotation element must be an object')
    if (typeof element.selector !== 'string' || element.selector.length === 0) {
      throw invalid('annotation selector must be a non-empty string')
    }
    if (typeof element.elementPath !== 'string' || element.elementPath.length === 0
      || element.elementPath.length > MAX_ELEMENT_PATH) {
      throw invalid(`annotation elementPath must be 1-${MAX_ELEMENT_PATH} characters`)
    }
    if (element.cssClasses !== undefined && typeof element.cssClasses !== 'string') {
      throw invalid('annotation cssClasses must be a string')
    }
    if (element.reactComponents !== undefined && typeof element.reactComponents !== 'string') {
      throw invalid('annotation reactComponents must be a string')
    }
    if (element.selectedText !== undefined && typeof element.selectedText !== 'string') {
      throw invalid('annotation selectedText must be a string')
    }
    const styles = element.computedStyles
    if (styles !== undefined) {
      if (typeof styles !== 'object' || styles === null || Array.isArray(styles)) {
        throw invalid('annotation computedStyles must be an object')
      }
      const entries = Object.entries(styles)
      if (entries.length > MAX_STYLE_KEYS) throw invalid(`annotation computedStyles must have at most ${MAX_STYLE_KEYS} keys`)
      for (const [, value] of entries) {
        if (typeof value !== 'string') throw invalid('annotation computedStyles values must be strings')
      }
    }
  }
  if (coordinates !== undefined) {
    if (typeof coordinates !== 'object' || coordinates === null
      || !Number.isSafeInteger(coordinates.x) || coordinates.x < 0
      || !Number.isSafeInteger(coordinates.y) || coordinates.y < 0) {
      throw invalid('annotation coordinates must be non-negative integers')
    }
  }
  const feedback = request.feedback
  if (feedback !== undefined) {
    if (typeof feedback !== 'string' || feedback.length > maxAnnotationChars) {
      throw invalid(`annotation feedback must be at most ${maxAnnotationChars} characters`)
    }
  }
  return {
    id,
    pageUrl,
    ...element === undefined ? {} : { element },
    ...coordinates === undefined ? {} : { coordinates },
    ...feedback === undefined || feedback.trim() === '' ? {} : { feedback },
    state: 'pending-enrich',
    createdAt: Date.now(),
  }
}

/** 校验后的补采定位。 */
type EnrichTarget = { readonly selector: string } | { readonly x: number; readonly y: number }

/** 校验补采定位请求。 */
function normalizeEnrichTarget(target: EnrichAnnotationRequest['target']): EnrichTarget {
  const invalid = (message: string): PipError => new PipError(message, 'PIP_INVALID_REQUEST')
  if (typeof target !== 'object' || target === null) throw invalid('enrich target must be an object')
  const selector = target.selector
  const x = target.x
  const y = target.y
  if (selector !== undefined) {
    if (typeof selector !== 'string' || selector.length === 0) throw invalid('enrich selector must be a non-empty string')
    return { selector }
  }
  if (x !== undefined || y !== undefined) {
    if (!Number.isSafeInteger(x) || (x as number) < 0
      || !Number.isSafeInteger(y) || (y as number) < 0) {
      throw invalid('enrich coordinates must be non-negative integers')
    }
    return { x: x as number, y: y as number }
  }
  throw invalid('enrich target needs a selector or coordinates')
}

/** 生成跨源补采 eval 脚本（固定模板，host 构造，不触敏感存储，通过 eval-filter）。 */
function buildEnrichScript(target: EnrichTarget): string {
  const spec = JSON.stringify(target)
  return `(() => {
  const spec = ${spec}
  const el = spec.selector !== undefined
    ? document.querySelector(spec.selector)
    : document.elementFromPoint(spec.x, spec.y)
  if (el === null || el === document.documentElement || el === document.body) return null
  const cssPath = (node) => {
    if (node.id) return '#' + CSS.escape(node.id)
    const parts = []
    let current = node
    while (current !== null && current.nodeType === 1 && current !== document.documentElement) {
      let part = current.localName
      if (current.id) { parts.unshift('#' + CSS.escape(current.id)); break }
      let nth = 1
      let sibling = current.previousElementSibling
      while (sibling !== null) {
        if (sibling.localName === current.localName) nth += 1
        sibling = sibling.previousElementSibling
      }
      if (nth > 1 || (current.nextElementSibling !== null && current.nextElementSibling.localName === current.localName)) {
        part += ':nth-of-type(' + nth + ')'
      }
      parts.unshift(part)
      current = current.parentElement
    }
    return parts.join(' > ')
  }
  const domPath = (node) => {
    const parts = []
    let current = node
    while (current !== null && current.nodeType === 1) {
      parts.unshift(current.localName)
      current = current.parentElement
    }
    return parts.join(' > ')
  }
  const computed = getComputedStyle(el)
  const styles = {}
  for (const key of ['display', 'position', 'color', 'background-color', 'font-size', 'font-weight', 'padding', 'margin', 'border']) {
    const value = computed.getPropertyValue(key)
    if (value !== '') styles[key] = value
  }
  const result = { selector: cssPath(el), elementPath: domPath(el), computedStyles: styles }
  if (typeof el.className === 'string' && el.className.trim() !== '') result.cssClasses = el.className.trim()
  return result
})()`
}

/** 校验补采 eval 返回形状；页面可能被篡改，不合格即忽略（降级）。 */
function normalizeEnrichElement(info: unknown): PipAnnotationSnapshot['element'] | undefined {
  if (typeof info !== 'object' || info === null) return undefined
  const record = info as Record<string, unknown>
  const selector = record['selector']
  const elementPath = record['elementPath']
  if (typeof selector !== 'string' || selector.length === 0
    || typeof elementPath !== 'string' || elementPath.length === 0 || elementPath.length > MAX_ELEMENT_PATH) {
    return undefined
  }
  const element: { selector: string; elementPath: string; cssClasses?: string; computedStyles?: Record<string, string> } = {
    selector,
    elementPath,
  }
  if (typeof record['cssClasses'] === 'string' && record['cssClasses'].trim() !== '') {
    element.cssClasses = record['cssClasses'].trim()
  }
  const styles = record['computedStyles']
  if (typeof styles === 'object' && styles !== null && !Array.isArray(styles)) {
    const entries = Object.entries(styles)
    if (entries.length <= MAX_STYLE_KEYS && entries.every(([, value]) => typeof value === 'string')) {
      element.computedStyles = Object.fromEntries(entries) as Record<string, string>
    }
  }
  return element
}

/** 限时等待一个 promise（超时拒绝，调用方降级处理）。 */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`enrichment timed out after ${ms}ms`)), ms)
    promise.then(
      (value) => { clearTimeout(timer); resolve(value) },
      (error) => { clearTimeout(timer); reject(error) },
    )
  })
}

/** 画中画域服务：`ctx.pip`。 */
export class PipBrowserService extends TypertRemoteService {
  static inject = ['agents']

  private readonly resolved: ResolvedConfig
  private readonly caches = new WeakMap<Session, PipCache>()

  constructor(ctx: Context, config: Config = {}) {
    super(ctx, 'pip')
    this.resolved = resolveConfig(config)
  }

  /**
   * 执行一条 /pip 命令并返回人类可读结果。
   * @param agent - 命令所属 agent。
   * @param rawInput - 命令原始参数。
   * @returns 命令结果（success/error 文本）。
   */
  runCommand(agent: Agent, rawInput: string): { kind: 'success' | 'error'; text: string } {
    const cache = this.prepare(agent)
    const words = rawInput.trim().split(/\s+/).filter(word => word.length > 0)
    const sub = words[0] ?? ''
    switch (sub) {
      case 'open': {
        const url = words.slice(1).join(' ').trim()
        if (url === '') {
          const previous = cache.state.url
          if (previous === undefined) {
            return { kind: 'error', text: 'No previous URL; use /pip open <url>.' }
          }
          this.commitPanel(agent, cache, { active: true, url: previous, annotate: cache.state.annotate })
          return { kind: 'success', text: `Picture-in-picture opened at ${previous}.` }
        }
        assertLoopback(url, this.resolved.whitelist)
        this.commitPanel(agent, cache, { active: true, url, annotate: cache.state.annotate })
        return { kind: 'success', text: `Picture-in-picture opened at ${url}.` }
      }
      case 'close':
        this.commitPanel(agent, cache, {
          active: false,
          url: cache.state.url,
          annotate: cache.state.annotate,
        })
        return { kind: 'success', text: 'Picture-in-picture closed.' }
      case 'annotate': {
        const mode = words[1]
        if (mode !== 'on' && mode !== 'off') {
          return { kind: 'error', text: 'Usage: /pip annotate on|off' }
        }
        this.commitPanel(agent, cache, {
          active: cache.state.active,
          url: cache.state.url,
          annotate: mode === 'on',
        })
        return { kind: 'success', text: `Annotation mode ${mode}.` }
      }
      case 'status': {
        const state = cache.state
        const lines = [
          `Picture-in-picture: ${state.active ? 'open' : 'closed'}${state.url === undefined ? '' : ` (${state.url})`}`,
          `Annotation mode: ${state.annotate ? 'on' : 'off'}`,
          `Annotations: ${Object.keys(state.annotations).length}`,
        ]
        if (state.lastVerify !== undefined) {
          lines.push(`Last verify: ${state.lastVerify.ok ? 'passed' : 'failed'}`)
        }
        return { kind: 'success', text: lines.join('\n') }
      }
      default:
        return { kind: 'error', text: 'Usage: /pip open <url> | /pip close | /pip annotate on|off | /pip status' }
    }
  }

  /**
   * 上报一条标注：规范化后落 `pip/annotation`（state='pending-enrich'），不注入。
   * @param agent - 所属 agent。
   * @param request - client 提交的标注草稿。
   * @returns 规范化后的快照。
   */
  @Remote('annotations.add')
  add(agent: Agent, request: AddAnnotationRequest): PipAnnotationSnapshot {
    const snapshot = normalizeAnnotationRequest(request, this.resolved.maxAnnotationChars)
    const cache = this.prepare(agent)
    this.commitAnnotation(agent, cache, snapshot)
    return snapshot
  }

  /**
   * 补采一条标注（跨源态：host 在 headless 页内按坐标/selector 取元素信息）。
   * 补采失败或超时降级完成（保留坐标 + 反馈，state='ready'）；补采期间被删除
   * 的标注不回写（tombstone 检查）。
   * @param agent - 所属 agent。
   * @param request - 标注 id 与补采定位。
   * @returns 最新快照。
   */
  @Remote('annotations.enrich')
  async enrich(agent: Agent, request: EnrichAnnotationRequest): Promise<PipAnnotationSnapshot> {
    const cache = this.prepare(agent)
    const current = cache.state.annotations[request.annotationId]
    if (current === undefined) {
      throw new PipError(`annotation "${request.annotationId}" not found`, 'PIP_ANNOTATION_NOT_FOUND')
    }
    const target = normalizeEnrichTarget(request.target)
    let snapshot: PipAnnotationSnapshot = { ...current, state: 'ready' }
    const browser = this.ctx.get('browser')
    if (browser !== undefined) {
      try {
        const info = await withTimeout(browser.eval(agent, buildEnrichScript(target)), this.resolved.enrichTimeoutMs)
        const element = normalizeEnrichElement(info)
        snapshot = { ...current, ...element === undefined ? {} : { element }, state: 'ready' }
      } catch (_enrichmentFailure) {
        // 补采失败/超时降级：保留坐标 + 反馈
      }
    }
    this.sync(agent.session, cache)
    if (!(request.annotationId in cache.state.annotations)) {
      throw new PipError(`annotation "${request.annotationId}" was removed during enrichment`, 'PIP_ANNOTATION_NOT_FOUND')
    }
    this.commitAnnotation(agent, cache, snapshot)
    if (this.resolved.autoSendDefault) {
      await this.send(agent, { ids: [request.annotationId] })
    }
    const committed = cache.state.annotations[request.annotationId]
    /* v8 ignore next -- the commit above installs the snapshot before this read */
    if (committed === undefined) throw new Error('enriched annotation disappeared unexpectedly')
    return committed
  }

  /**
   * 删除一条未发送标注（tombstone；已 sent 拒绝）。
   * @param agent - 所属 agent。
   * @param request - 标注 id。
   * @returns 是否实际删除（不存在的 id 幂等返回 false）。
   */
  @Remote('annotations.remove')
  remove(agent: Agent, request: RemoveAnnotationRequest): { removed: boolean } {
    const cache = this.prepare(agent)
    const current = cache.state.annotations[request.annotationId]
    if (current === undefined) return { removed: false }
    if (current.state === 'sent') {
      throw new PipError(`annotation "${request.annotationId}" was already sent`, 'PIP_ALREADY_SENT')
    }
    this.commitClear(agent, cache, request.annotationId)
    return { removed: true }
  }

  /**
   * 批量发送标注：格式化 → 逐条 state='sent' 落事件 → agent.inject。
   * 不存在的与已 sent 的 id 被跳过；无任何可发送标注时失败。
   * @param agent - 所属 agent。
   * @param request - 待发送 id 与可选附加上下文。
   * @returns 实际发送的 id 与跳过数。
   */
  @Remote('annotations.send')
  send(agent: Agent, request: SendAnnotationsRequest): SendAnnotationsResult {
    const cache = this.prepare(agent)
    const ids = [...new Set(request.ids)]
    const sendable = ids.filter((id) => {
      const annotation = cache.state.annotations[id]
      return annotation !== undefined && annotation.state !== 'sent'
    })
    if (sendable.length === 0) {
      throw new PipError('no sendable annotations', 'PIP_NO_SENDABLE_ANNOTATIONS')
    }
    if (sendable.length > this.resolved.maxAnnotations) {
      throw new PipError(`at most ${this.resolved.maxAnnotations} annotations per send`, 'PIP_TOO_MANY_ANNOTATIONS')
    }
    const annotations = sendable
      .map((id): PipAnnotationSnapshot | undefined => cache.state.annotations[id])
      .filter((annotation): annotation is PipAnnotationSnapshot => annotation !== undefined)
    const first = annotations[0]
    /* v8 ignore next -- sendable is non-empty (checked above), so first is defined */
    if (first === undefined) throw new Error('sendable annotations unexpectedly empty')
    const pageUrl = cache.state.url ?? first.pageUrl
    const message = createUserMessage({
      content: [{
        type: 'text',
        text: formatAnnotationMessage(annotations, pageUrl, request.additionalContext),
      }],
      source: {
        kind: 'plugin',
        plugin: 'pip-browser',
        form: 'notice',
        summary: `画中画标注：${annotations.length} 条`,
      },
    })
    for (const annotation of annotations) {
      this.commitAnnotation(agent, cache, { ...annotation, state: 'sent' })
    }
    agent.inject(message)
    return { sent: sendable, skipped: ids.length - sendable.length }
  }

  /**
   * 单条自动发送（enrich 完成后 host 内部调用）。
   * @param agent - 所属 agent。
   * @param request - 标注 id。
   * @returns 发送结果。
   */
  @Remote('annotations.autosend')
  autosend(agent: Agent, request: { annotationId: string }): SendAnnotationsResult {
    return this.send(agent, { ids: [request.annotationId] })
  }

  /**
   * 触发一次浏览器验证（转发 tool-browser 的唯一执行实现）。
   * @param agent - 所属 agent。
   * @param request - 验证编排请求。
   * @returns 验证结果（成功时已写 pip/verify 事件）。
   */
  @Remote('verify')
  verify(agent: Agent, request: BrowserVerifyRequest): Promise<PipVerifyResult> {
    return executeBrowserVerify(this.ctx, agent, request)
  }

  /** 断言 agent 存活并返回同步后的投影缓存。 */
  private prepare(agent: Agent): PipCache {
    if (this.ctx.agents.get(agent.id) !== agent) {
      throw new PipError(`agent "${agent.id}" is not live in this registry`, 'PIP_NO_SESSION')
    }
    const cache = this.cache(agent.session)
    this.sync(agent.session, cache)
    return cache
  }

  /** 首次折叠整个日志建立缓存。 */
  private cache(session: Session): PipCache {
    let cache = this.caches.get(session)
    if (cache !== undefined) return cache
    let state = emptyPipProjection()
    for (const event of session.events) state = applyPipProjection(state, event)
    cache = { state, observedSeq: session.seq }
    this.caches.set(session, cache)
    return cache
  }

  /** 增量观察持久化事件。 */
  private sync(session: Session, cache: PipCache): void {
    for (const event of session.events.slice(cache.observedSeq)) {
      cache.state = applyPipProjection(cache.state, event)
      cache.observedSeq += 1
    }
  }

  /** 落一条 pip/annotation 事件并同步缓存。 */
  private commitAnnotation(agent: Agent, cache: PipCache, snapshot: PipAnnotationSnapshot): void {
    agent.session.append('pip/annotation', snapshot)
    this.sync(agent.session, cache)
  }

  /** 落一条 pip/annotation-clear tombstone 并同步缓存。 */
  private commitClear(agent: Agent, cache: PipCache, annotationId: string): void {
    agent.session.append('pip/annotation-clear', { annotationId, clearedAt: Date.now() })
    this.sync(agent.session, cache)
  }

  /** 落一条 pip/panel 事件并同步缓存。 */
  private commitPanel(agent: Agent, cache: PipCache, data: { active: boolean; url: string | undefined; annotate: boolean }): void {
    agent.session.append('pip/panel', {
      active: data.active,
      ...data.url === undefined ? {} : { url: data.url },
      ...data.annotate === undefined ? {} : { annotate: data.annotate },
    })
    this.sync(agent.session, cache)
  }
}

/** 把服务抛出的域错误转成命令错误结果（非域错误继续抛出）。 */
export function commandError(error: unknown): { kind: 'error'; text: string } {
  if (error instanceof PipError || error instanceof BrowserError) {
    return { kind: 'error', text: error.message }
  }
  throw error
}
