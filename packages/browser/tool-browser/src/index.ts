/**
 * Model-facing browser tools over the browser capability seam (`ctx.browser`).
 * This package owns schemas, argument validation, DOM-result truncation, and
 * presentation; it never owns a concrete provider or page state. The
 * `browser_verify` orchestration (navigate → steps → assertions → optional
 * pixel diff) lives in verify.ts and is the single execution implementation
 * shared with pip-browser's `pip.verify` Remote.
 * @module @deepseek-ai/dsh-tool-browser
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { ToolRunContext } from '@deepseek-ai/dsh-tools'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'
import type {} from '@deepseek-ai/dsh-system-prompt'
import type {
  ClickTarget,
  ScrollOptions,
  WaitOptions,
} from '@deepseek-ai/dsh-browser'
import type { BrowserVerifyRequest, PipVerifyResult } from '@deepseek-ai/dsh-browser/verify'
import { DEFAULT_VERIFY_DIFF_TIMEOUT_MS, executeBrowserVerify } from './verify.ts'

export { executeBrowserVerify } from './verify.ts'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'tool-browser'

/** Services required by the browser tool suite. */
export const inject = ['browser', 'tools', 'attachments', 'systemPrompt']

/** Default cap on one `browser_dom` output character count. */
export const DEFAULT_DOM_MAX_CHARS = 8000

/** Plugin config for the browser tool suite. */
export interface Config {
  /** Cap on characters returned by one `browser_dom` call. */
  domMaxChars?: number
  /** Deadline for the optional pixel-diff tool call during browser_verify. */
  verifyScreenshotTimeoutMs?: number
}

export const Config: z<Config> = z.object({
  domMaxChars: z.number().default(DEFAULT_DOM_MAX_CHARS),
  verifyScreenshotTimeoutMs: z.number().default(DEFAULT_VERIFY_DIFF_TIMEOUT_MS),
})

/** Resolved config after schemastery applies every field default. */
type ResolvedConfig = Required<Config>

/**
 * Require the executing tool to have an owning agent; browser operations are
 * per-agent page contexts.
 * @param exec - the tool execution context.
 * @returns the owning agent.
 */
function requireAgent(exec: ToolRunContext): Agent {
  if (exec.agent === undefined) {
    throw new Error('browser 工具需要一个拥有会话的 agent')
  }
  return exec.agent
}

/** Truncate a long DOM snapshot to the configured character budget. */
function truncateDom(text: string, maxChars: number): string {
  return text.length <= maxChars ? text : `${text.slice(0, maxChars)}\n…(truncated)`
}

/** Render helper for the ack-style browser tools. */
function ackRender(tool: string): (_args: unknown, _value: unknown) => { type: 'text'; text: string }[] {
  return () => [{ type: 'text', text: `${tool} 完成` }]
}

/**
 * Register the ten browser tools on `ctx.tools` and browser guidance on the
 * system prompt.
 * @param ctx - context whose `tools`, `browser`, `attachments`, and
 *   `systemPrompt` registries receive the tools.
 * @param config - the deployment's DOM truncation budget.
 */
export function apply(ctx: Context, config: Config): void {
  const resolved = config as ResolvedConfig
  ctx.systemPrompt.section({
    name: 'tool:tool-browser',
    order: 130,
    text: 'Use the browser_* tools to drive a browser page for the current agent. browser_navigate opens the page; browser_dom/browser_aria read its structure; browser_click/browser_type/browser_scroll interact with it; browser_screenshot captures a view; browser_eval runs a script; browser_wait waits for a condition.',
  })

  ctx.tools.register(defineTool({
    name: 'browser_screenshot',
    description: 'Capture a screenshot of the agent\'s browser page as an image attachment. Set fullPage to capture the whole scrollable page instead of the viewport.',
    parameters: {
      fullPage: { type: 'boolean', description: 'Capture the full page instead of the viewport.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          attachmentId: { type: 'string', required: true },
          mediaType: { type: 'string', required: true },
          bytes: { type: 'integer', required: true },
          width: { type: 'integer', required: true },
          height: { type: 'integer', required: true },
        },
      },
      render: (_args, value) => {
        const ref = value as ImageAttachmentRef
        return [{ type: 'text', text: `Captured browser screenshot (attachment ${ref.attachmentId}, ${ref.width}×${ref.height}).` }]
      },
    },
    async execute(args, exec) {
      const agent = requireAgent(exec)
      const ref = await ctx.browser.screenshot(agent, { fullPage: args.fullPage ?? false })
      return { attachmentId: ref.attachmentId, mediaType: ref.mediaType, bytes: ref.bytes, width: ref.width, height: ref.height }
    },
    presentCall: args => ({ card: 'generic', title: 'Browser screenshot', kind: 'other', rawInput: args }),
  }))

  ctx.tools.register(defineTool({
    name: 'browser_dom',
    description: 'Read the agent\'s browser page DOM as structured text. Optionally restrict to a CSS selector subtree and cap the number of nodes.',
    parameters: {
      selector: { type: 'string', description: 'CSS selector restricting the snapshot to a subtree.' },
      maxNodes: { type: 'integer', description: 'Upper bound on DOM nodes returned.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          dom: { type: 'string', required: true },
          truncated: { type: 'boolean', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: (value as { dom: string }).dom }],
    },
    async execute(args, exec) {
      const agent = requireAgent(exec)
      const text = await ctx.browser.dom(agent, {
        ...args.selector !== undefined ? { selector: args.selector } : {},
        ...args.maxNodes !== undefined ? { maxNodes: args.maxNodes } : {},
      })
      return truncateDomResult(text, resolved.domMaxChars)
    },
    presentCall: args => ({ card: 'generic', title: 'Read browser DOM', kind: 'other', rawInput: args }),
  }))

  ctx.tools.register(defineTool({
    name: 'browser_aria',
    description: 'Read the agent\'s browser page accessibility tree as role+name text.',
    parameters: {},
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          aria: { type: 'string', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: (value as { aria: string }).aria }],
    },
    async execute(_args, exec) {
      const agent = requireAgent(exec)
      const aria = await ctx.browser.aria(agent)
      return { aria }
    },
    presentCall: () => ({ card: 'generic', title: 'Read browser ARIA', kind: 'other' }),
  }))

  ctx.tools.register(defineTool({
    name: 'browser_click',
    description: 'Click an element in the agent\'s browser page by CSS selector, or by viewport x/y coordinates.',
    parameters: {
      selector: { type: 'string', description: 'CSS selector of the element to click.' },
      x: { type: 'integer', description: 'Viewport x coordinate, used when no selector is given.' },
      y: { type: 'integer', description: 'Viewport y coordinate, used when no selector is given.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {},
      },
      render: ackRender('browser_click'),
    },
    async execute(args, exec) {
      const agent = requireAgent(exec)
      const target: ClickTarget = {
        ...args.selector !== undefined ? { selector: args.selector } : {},
        ...args.x !== undefined && args.y !== undefined ? { x: args.x, y: args.y } : {},
      }
      await ctx.browser.click(agent, target)
      return {}
    },
    presentCall: args => ({ card: 'generic', title: 'Click in browser', kind: 'other', rawInput: args }),
  }))

  ctx.tools.register(defineTool({
    name: 'browser_type',
    description: 'Type text into the element matched by a CSS selector in the agent\'s browser page.',
    parameters: {
      selector: { type: 'string', required: true, description: 'CSS selector of the input/textarea.' },
      text: { type: 'string', required: true, description: 'The text to type.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {},
      },
      render: ackRender('browser_type'),
    },
    async execute(args, exec) {
      const agent = requireAgent(exec)
      await ctx.browser.type(agent, args.selector, args.text)
      return {}
    },
    presentCall: args => ({ card: 'generic', title: 'Type in browser', kind: 'other', rawInput: args }),
  }))

  ctx.tools.register(defineTool({
    name: 'browser_scroll',
    description: 'Scroll the agent\'s browser page. direction "to" scrolls to a fraction of the page height; "up"/"down" scroll by amount pixels.',
    parameters: {
      direction: { type: 'string', required: true, enum: ['up', 'down', 'to'], description: 'Scroll direction.' },
      amount: { type: 'integer', description: 'Pixels for up/down, or target height fraction (0-1) for "to".' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {},
      },
      render: ackRender('browser_scroll'),
    },
    async execute(args, exec) {
      const agent = requireAgent(exec)
      const opts: ScrollOptions = {
        direction: args.direction,
        ...args.amount !== undefined ? { amount: args.amount } : {},
      }
      await ctx.browser.scroll(agent, opts)
      return {}
    },
    presentCall: args => ({ card: 'generic', title: 'Scroll browser', kind: 'other', rawInput: args }),
  }))

  ctx.tools.register(defineTool({
    name: 'browser_navigate',
    description: 'Navigate the agent\'s browser page to a URL. The first call opens the page; later calls reuse it.',
    parameters: {
      url: { type: 'string', required: true, description: 'The http/https URL to navigate to.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {},
      },
      render: ackRender('browser_navigate'),
    },
    async execute(args, exec) {
      const agent = requireAgent(exec)
      await ctx.browser.navigate(agent, args.url)
      return {}
    },
    presentCall: args => ({ card: 'generic', title: 'Navigate browser', kind: 'other', rawInput: args }),
  }))

  ctx.tools.register(defineTool({
    name: 'browser_eval',
    description: 'Evaluate a script in the agent\'s browser page and return its JSON-serializable result. Scripts that reach browser storage (cookies, localStorage, sessionStorage, indexedDB) are refused.',
    parameters: {
      script: { type: 'string', required: true, description: 'The script to evaluate.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          result: { type: 'json' },
        },
      },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify((value as { result: unknown }).result) }],
    },
    async execute(args, exec) {
      const agent = requireAgent(exec)
      const result = await ctx.browser.eval(agent, args.script)
      return { result: JSON.parse(JSON.stringify(result)) }
    },
    presentCall: args => ({ card: 'generic', title: 'Evaluate in browser', kind: 'other', rawInput: args }),
  }))

  ctx.tools.register(defineTool({
    name: 'browser_wait',
    description: 'Wait until a condition holds in the agent\'s browser page or a deadline passes. The condition is a CSS selector to await visibility, or a JS expression to await truthiness.',
    parameters: {
      condition: { type: 'string', required: true, description: 'A CSS selector or a JS boolean expression.' },
      timeoutMs: { type: 'integer', description: 'Override of the provider default timeout (ms).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {},
      },
      render: ackRender('browser_wait'),
    },
    async execute(args, exec) {
      const agent = requireAgent(exec)
      const opts: WaitOptions = {
        condition: args.condition,
        ...args.timeoutMs !== undefined ? { timeoutMs: args.timeoutMs } : {},
      }
      await ctx.browser.wait(agent, opts)
      return {}
    },
    presentCall: args => ({ card: 'generic', title: 'Wait in browser', kind: 'other', rawInput: args }),
  }))

  ctx.tools.register(defineTool({
    name: 'browser_verify',
    description: 'Verify the agent\'s browser page: navigate, run ordered interaction steps (max 20), collect assertions (max 20; screenshot/dom/aria/text/element), and optionally pixel-diff the screenshot against a baseline. Fails immediately when a step fails; assertion failures are reported with ok=false.',
    parameters: {
      url: { type: 'string', required: true, description: 'The http/https URL to navigate to first.' },
      steps: {
        type: 'array',
        description: 'Ordered interaction steps; a failing step aborts the verify.',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            action: { type: 'string', required: true, enum: ['navigate', 'click', 'type', 'wait', 'scroll', 'eval'] },
            args: { type: 'object', required: true, additionalProperties: true },
          },
        },
      },
      asserts: {
        type: 'array',
        description: 'Assertions to collect; each produces one named ok/fail entry.',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            kind: { type: 'string', required: true, enum: ['screenshot', 'dom', 'aria', 'text', 'element'] },
            selector: { type: 'string', description: 'CSS selector for dom/text/element assertions.' },
            expected: { type: 'string', description: 'Substring expected in dom/aria/text snapshots.' },
          },
        },
      },
      diffBaseline: { type: 'string', description: 'Attachment id to pixel-diff against; omitted uses the latest pip/verify screenshot.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string', required: true },
          pageUrl: { type: 'string', required: true },
          ok: { type: 'boolean', required: true },
          evidence: {
            type: 'object',
            additionalProperties: false,
            required: true,
            properties: {
              assertions: {
                type: 'array',
                required: true,
                items: {
                  type: 'object',
                  additionalProperties: false,
                  properties: {
                    name: { type: 'string', required: true },
                    ok: { type: 'boolean', required: true },
                    detail: { type: 'string' },
                  },
                },
              },
              screenshotRef: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  attachmentId: { type: 'string', required: true },
                  mediaType: { type: 'string', required: true },
                  bytes: { type: 'integer', required: true },
                  width: { type: 'integer', required: true },
                  height: { type: 'integer', required: true },
                },
              },
              diffRegions: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: false,
                  properties: {
                    x: { type: 'integer', required: true },
                    y: { type: 'integer', required: true },
                    w: { type: 'integer', required: true },
                    h: { type: 'integer', required: true },
                  },
                },
              },
            },
          },
          createdAt: { type: 'integer', required: true },
        },
      },
      render: (_args, value: PipVerifyResult) => [{
        type: 'text',
        text: verifySummary(value),
      }],
    },
    async execute(args, exec) {
      const agent = requireAgent(exec)
      const request: BrowserVerifyRequest = {
        url: args.url,
        ...args.steps === undefined ? {} : { steps: args.steps },
        ...args.asserts === undefined ? {} : { asserts: args.asserts },
        ...typeof args.diffBaseline === 'string' && args.diffBaseline.length > 0
          ? { diffBaseline: args.diffBaseline }
          : {},
      }
      return await executeBrowserVerify(ctx, agent, request, { diffTimeoutMs: resolved.verifyScreenshotTimeoutMs })
    },
    presentCall: args => ({ card: 'generic', title: 'Verify browser page', kind: 'other', rawInput: args }),
  }))
}

/** Human-readable verify summary (success/failure with counts). */
function verifySummary(result: PipVerifyResult): string {
  const passed = result.evidence.assertions.filter(assertion => assertion.ok).length
  const total = result.evidence.assertions.length
  const diff = result.evidence.diffRegions === undefined
    ? '像素 diff: 无 diff 数据（vision 未组合或无可比基线）'
    : `像素 diff: ${result.evidence.diffRegions.length} 处差异`
  const head = result.ok
    ? `验证通过 ✅ 页面: ${result.pageUrl}`
    : `验证未通过 ❌ 页面: ${result.pageUrl}`
  return `${head}\n- 断言: ${passed}/${total} 通过\n- ${diff}`
}

/** Project a DOM snapshot plus its truncation flag. */
function truncateDomResult(text: string, maxChars: number): { dom: string; truncated: boolean } {
  const truncated = text.length > maxChars
  return { dom: truncateDom(text, maxChars), truncated }
}
