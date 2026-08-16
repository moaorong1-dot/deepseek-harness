/**
 * `browser_verify` 编排的唯一执行实现：导航 → 依序 steps → 断言收集 → 可选
 * 像素 diff → 写 `pip/verify` 事件。tool-browser 的 browser_verify 工具与
 * pip-browser 的 `pip.verify` Remote 都转发到这里（R7-H2 职责边界）。
 *
 * diff 走工具级对接（`ctx.tools.execute('vision_pixel_diff')`）：未组合
 * vision-toolkit 时（当前仓库尚无该包）execute 抛错 → 降级为「无 diff」，
 * 结果中不携带 diffRef/diffRegions。
 * @module @deepseek-ai/dsh-tool-browser/verify
 */

import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { BrowserError } from '@deepseek-ai/dsh-browser'
import type { BrowserVerifyRequest, PipVerifyResult } from '@deepseek-ai/dsh-browser/verify'
import type { JsonValue } from '@deepseek-ai/dsh-session/types'
import { CallId } from '@deepseek-ai/dsh-llm'
import type { ToolExecutionInput, ToolExecutionResult } from '@deepseek-ai/dsh-tools'

/** steps 与 asserts 的协议上限（对齐 pip 事件 invariant 的 asserts ≤ 20）。 */
const MAX_STEPS = 20
const MAX_ASSERTS = 20
/** DOM/文本断言 detail 的默认截断预算。 */
export const DEFAULT_VERIFY_ASSERT_CHARS = 8000
/** 像素 diff 工具调用超时。 */
export const DEFAULT_VERIFY_DIFF_TIMEOUT_MS = 30_000

/** 规范化后的验证编排请求（枚举与上限已校验）。 */
interface ResolvedVerifyRequest {
  readonly url: string
  readonly steps: readonly { action: 'navigate' | 'click' | 'type' | 'wait' | 'scroll' | 'eval'; args: Record<string, JsonValue> }[]
  readonly asserts: readonly { kind: 'screenshot' | 'dom' | 'aria' | 'text' | 'element'; selector?: string; expected?: string }[]
  readonly diffBaseline?: string
}

const STEP_ACTIONS = new Set(['navigate', 'click', 'type', 'wait', 'scroll', 'eval'])
const ASSERT_KINDS = new Set(['screenshot', 'dom', 'aria', 'text', 'element'])

/** 校验 wire/model 边界上的验证请求。 */
function resolveRequest(request: BrowserVerifyRequest): ResolvedVerifyRequest {
  if (typeof request !== 'object' || request === null) {
    throw new Error('browser_verify request must be an object')
  }
  if (typeof request.url !== 'string' || request.url.length === 0) {
    throw new Error('browser_verify url must be a non-empty string')
  }
  const steps = request.steps ?? []
  if (!Array.isArray(steps) || steps.length > MAX_STEPS) {
    throw new Error(`browser_verify steps must be an array of at most ${MAX_STEPS}`)
  }
  const resolvedSteps = steps.map((step, index) => {
    if (typeof step !== 'object' || step === null
      || typeof step.action !== 'string' || !STEP_ACTIONS.has(step.action)
      || typeof step.args !== 'object' || step.args === null) {
      throw new Error(`browser_verify steps[${index}] needs a valid action and args object`)
    }
    return { action: step.action, args: step.args }
  })
  const asserts = request.asserts ?? []
  if (!Array.isArray(asserts) || asserts.length > MAX_ASSERTS) {
    throw new Error(`browser_verify asserts must be an array of at most ${MAX_ASSERTS}`)
  }
  const resolvedAsserts = asserts.map((assertion, index) => {
    if (typeof assertion !== 'object' || assertion === null
      || typeof assertion.kind !== 'string' || !ASSERT_KINDS.has(assertion.kind)) {
      throw new Error(`browser_verify asserts[${index}] needs a valid kind`)
    }
    if (assertion.selector !== undefined && typeof assertion.selector !== 'string') {
      throw new Error(`browser_verify asserts[${index}].selector must be a string`)
    }
    if (assertion.expected !== undefined && typeof assertion.expected !== 'string') {
      throw new Error(`browser_verify asserts[${index}].expected must be a string`)
    }
    return {
      kind: assertion.kind,
      ...assertion.selector === undefined ? {} : { selector: assertion.selector },
      ...assertion.expected === undefined ? {} : { expected: assertion.expected },
    }
  })
  const diffBaseline = request.diffBaseline
  if (diffBaseline !== undefined && (typeof diffBaseline !== 'string' || diffBaseline.length === 0)) {
    throw new Error('browser_verify diffBaseline must be a non-empty string')
  }
  return {
    url: request.url,
    steps: resolvedSteps,
    asserts: resolvedAsserts,
    ...diffBaseline === undefined ? {} : { diffBaseline },
  }
}

/** 截断一条断言 detail 到字符预算。 */
function truncateDetail(text: string, maxChars: number): string {
  return text.length <= maxChars ? text : `${text.slice(0, maxChars)}\n…(truncated)`
}

/** 提取页面可见文本（固定脚本，host 构造，不触敏感存储）。 */
function textScript(selector: string | undefined): string {
  const target = selector === undefined ? 'document.body' : `document.querySelector(${JSON.stringify(selector)})`
  return `(() => { const el = ${target}; return el === null ? null : el.innerText })()`
}

/** 元素存在性检查脚本（固定脚本，host 构造）。 */
function elementScript(selector: string): string {
  return `document.querySelector(${JSON.stringify(selector)}) !== null`
}

/** 像素 diff 执行器注入面（生产接 ctx.tools.execute，测试注入 fake）。 */
export interface PixelDiffExecutor {
  (args: { baseline: string; current: string }, signal: AbortSignal): Promise<unknown>
}

/** 从 diff 工具返回值里提取区域列表；形状不符返回 undefined（降级无 diff）。 */
export function extractDiffRegions(value: unknown): { x: number; y: number; w: number; h: number }[] | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const regions = (value as Record<string, unknown>)['diffRegions']
  if (!Array.isArray(regions) || regions.length === 0) return undefined
  if (!regions.every(region =>
    typeof region === 'object' && region !== null
    && ['x', 'y', 'w', 'h'].every(key => Number.isSafeInteger((region as Record<string, unknown>)[key])),
  )) return undefined
  return regions as unknown as { x: number; y: number; w: number; h: number }[]
}

/** 同会话最近一张 pip/verify 的 screenshotRef（作为隐式 diff baseline）。 */
function latestVerifyScreenshot(agent: Agent): string | undefined {
  for (let index = agent.session.events.length - 1; index >= 0; index -= 1) {
    const event = agent.session.events[index]
    if (event === undefined) continue
    if (event.type !== 'pip/verify') continue
    const screenshotRef = (event.data as PipVerifyResult).evidence.screenshotRef
    if (screenshotRef !== undefined) return screenshotRef.attachmentId
  }
  return undefined
}

/** 执行一次像素 diff；工具缺失或失败时降级返回 undefined（无 diff）。 */
async function runPixelDiff(
  execute: PixelDiffExecutor | undefined,
  baseline: string,
  current: string,
  signal: AbortSignal,
): Promise<{ x: number; y: number; w: number; h: number }[] | undefined> {
  if (execute === undefined) return undefined
  try {
    return extractDiffRegions(await execute({ baseline, current }, signal))
  } catch (_diffUnavailable) {
    return undefined
  }
}

/**
 * 执行一次浏览器验证编排。steps 中间步骤失败即中止（抛错，不写事件）；
 * 断言失败是验证结果的一部分（ok=false，事件照写）。
 * @param ctx - host 上下文（browser 服务 + tools + attachments）。
 * @param agent - 所属 agent（结果写其会话的 pip/verify 事件）。
 * @param request - 验证编排请求。
 * @param options - 字符预算与超时（部署配置）。
 * @returns 验证结果（已写入 pip/verify 事件）。
 */
export async function executeBrowserVerify(
  ctx: Context,
  agent: Agent,
  request: BrowserVerifyRequest,
  options: { assertChars?: number; diffTimeoutMs?: number } = {},
): Promise<PipVerifyResult> {
  const resolved = resolveRequest(request)
  const assertChars = options.assertChars ?? DEFAULT_VERIFY_ASSERT_CHARS
  const diffTimeoutMs = options.diffTimeoutMs ?? DEFAULT_VERIFY_DIFF_TIMEOUT_MS
  const browser = ctx.get('browser')
  if (browser === undefined) {
    throw new BrowserError('no browser provider is composed', 'BROWSER_NO_PROVIDER')
  }

  await browser.navigate(agent, resolved.url)
  await browser.wait(agent, { condition: 'load' })

  let stepIndex = 0
  for (const step of resolved.steps) {
    stepIndex += 1
    try {
      switch (step.action) {
        case 'navigate': {
          const url = step.args['url']
          if (typeof url !== 'string' || url.length === 0) throw new Error('navigate step needs a non-empty url')
          await browser.navigate(agent, url)
          await browser.wait(agent, { condition: 'load' })
          break
        }
        case 'click': {
          const selector = step.args['selector']
          const x = step.args['x']
          const y = step.args['y']
          if (selector === undefined && (x === undefined || y === undefined)) {
            throw new Error('click step needs a selector or x/y coordinates')
          }
          await browser.click(agent, {
            ...typeof selector === 'string' && selector.length > 0 ? { selector } : {},
            ...x !== undefined && y !== undefined ? { x: Number(x), y: Number(y) } : {},
          })
          break
        }
        case 'type': {
          const selector = step.args['selector']
          const text = step.args['text']
          if (typeof selector !== 'string' || selector.length === 0 || typeof text !== 'string') {
            throw new Error('type step needs selector and text')
          }
          await browser.type(agent, selector, text)
          break
        }
        case 'wait': {
          const condition = step.args['condition']
          const timeoutMs = step.args['timeoutMs']
          if (typeof condition !== 'string' || condition.length === 0) {
            throw new Error('wait step needs a condition')
          }
          await browser.wait(agent, {
            condition,
            ...timeoutMs === undefined ? {} : { timeoutMs: Number(timeoutMs) },
          })
          break
        }
        case 'scroll': {
          const direction = step.args['direction']
          const amount = step.args['amount']
          if (direction !== 'up' && direction !== 'down' && direction !== 'to') {
            throw new Error('scroll step needs direction up|down|to')
          }
          await browser.scroll(agent, {
            direction,
            ...amount === undefined ? {} : { amount: Number(amount) },
          })
          break
        }
        case 'eval': {
          const script = step.args['script']
          if (typeof script !== 'string' || script.length === 0) {
            throw new Error('eval step needs a script')
          }
          await browser.eval(agent, script)
          break
        }
        /* v8 ignore next 3 -- resolveRequest 已把 action 收窄到枚举 */
        default:
          throw new Error(`unknown step action ${JSON.stringify((step as { action: string }).action)}`)
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error)
      throw new Error(`browser_verify step ${stepIndex} (${step.action}) failed: ${message}`, { cause: error })
    }
  }

  const assertions: PipVerifyResult['evidence']['assertions'] = []
  let screenshotRef: PipVerifyResult['evidence']['screenshotRef']
  for (const assertion of resolved.asserts) {
    const label = `${assertion.kind}${assertion.selector === undefined ? '' : ` ${assertion.selector}`}`
    switch (assertion.kind) {
      case 'screenshot': {
        const ref = await browser.screenshot(agent)
        if (screenshotRef === undefined) screenshotRef = ref
        assertions.push({ name: label, ok: true })
        break
      }
      case 'dom': {
        const dom = await browser.dom(agent, {
          ...assertion.selector === undefined ? {} : { selector: assertion.selector },
        })
        assertions.push(matchAssertion(label, dom, assertion.expected, assertChars))
        break
      }
      case 'aria': {
        const aria = await browser.aria(agent)
        assertions.push(matchAssertion(label, aria, assertion.expected, assertChars))
        break
      }
      case 'text': {
        const text = String(await browser.eval(agent, textScript(assertion.selector)) ?? '')
        assertions.push(matchAssertion(label, text, assertion.expected, assertChars))
        break
      }
      case 'element': {
        const present = await browser.eval(agent, elementScript(assertion.selector ?? 'body'))
        assertions.push({
          name: label,
          ok: present === true,
          ...present === true ? {} : { detail: 'element not found' },
        })
        break
      }
      /* v8 ignore next 3 -- resolveRequest 已把 kind 收窄到枚举 */
      default:
        throw new Error(`unknown assert kind ${JSON.stringify((assertion as { kind: string }).kind)}`)
    }
  }

  const ok = assertions.every(assertion => assertion.ok)
  const baseline = resolved.diffBaseline ?? (screenshotRef === undefined ? undefined : latestVerifyScreenshot(agent))
  let diffRegions: { x: number; y: number; w: number; h: number }[] | undefined
  if (baseline !== undefined && screenshotRef !== undefined) {
    const tools = ctx.get('tools')
    const agents = ctx.get('agents')
    const diffExec: PixelDiffExecutor | undefined = tools === undefined || agents === undefined
      ? undefined
      : ((args, signal) => {
        const exec: ToolExecutionInput = {
          callId: CallId(`verify-diff-${randomUUID()}`),
          name: 'vision_pixel_diff',
          arguments: args,
          agent,
          signal,
        }
        // 工具执行需要 agent scope（withInitiator）；结果按失败处理走降级。
        return agents.withInitiator(agent, async () => {
          const result: ToolExecutionResult = await tools.execute(exec)
          if (result.isError) throw new Error('pixel diff tool failed')
          return result.value
        })
      })
    diffRegions = await runPixelDiff(diffExec, baseline, screenshotRef.attachmentId, AbortSignal.timeout(diffTimeoutMs))
  }

  const result: PipVerifyResult = {
    id: randomUUID(),
    pageUrl: resolved.url,
    ok,
    evidence: {
      ...screenshotRef === undefined ? {} : { screenshotRef },
      ...diffRegions === undefined ? {} : { diffRegions },
      assertions,
    },
    createdAt: Date.now(),
  }
  agent.session.append('pip/verify', result)
  return result
}

/** 子串断言：expected 缺失视为采集成功；存在时做子串匹配并截断 detail。 */
function matchAssertion(
  name: string,
  snapshot: string,
  expected: string | undefined,
  maxChars: number,
): { name: string; ok: boolean; detail?: string } {
  if (expected === undefined) return { name, ok: snapshot.length > 0, ...snapshot.length > 0 ? {} : { detail: 'empty snapshot' } }
  const ok = snapshot.includes(expected)
  return ok
    ? { name, ok }
    : { name, ok, detail: `expected ${JSON.stringify(truncateDetail(expected, maxChars))} not found in ${JSON.stringify(truncateDetail(snapshot, maxChars))}` }
}
