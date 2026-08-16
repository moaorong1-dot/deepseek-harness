import { describe, expect, it } from 'vitest'
import { Context, Service } from '@deepseek-ai/cordis'
import { CallId } from '@deepseek-ai/dsh-llm'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'
import {
  BrowserService,
  type ClickTarget,
  type ScrollOptions,
  type WaitOptions,
} from '@deepseek-ai/dsh-browser'

import * as tool from '../src/index.ts'
import type { PipVerifyResult } from '@deepseek-ai/dsh-browser'

const testSignal = new AbortController().signal

/** Minimal in-memory session: append records events, seq counts them. */
function makeFakeAgent(id = 'agent-1'): Agent {
  const events: unknown[] = []
  let seq = 0
  const session = {
    events,
    get seq(): number { return seq },
    append(type: string, data: unknown): void {
      events.push({ type, data, seq })
      seq += 1
    },
  } as unknown as Agent['session']
  return { id, session } as unknown as Agent
}
const fakeAgent = makeFakeAgent()

/** Minimal fake BrowserService driving the seam's abstract methods. */
class FakeBrowser extends BrowserService {
  navigations: string[] = []
  domText = '<html><body><h1>Hello</h1></body></html>'
  ariaText = '<button role="button" name="Go">Go</button>'
  evals: { script: string }[] = []
  clicks: ClickTarget[] = []
  types: { selector: string; text: string }[] = []
  scrolls: ScrollOptions[] = []
  waits: WaitOptions[] = []

  async navigate(_agent: Agent, url: string): Promise<void> {
    this.navigations.push(url)
  }
  async screenshot(_agent: Agent): Promise<ImageAttachmentRef> {
    return {
      attachmentId: 'att-1' as ImageAttachmentRef['attachmentId'],
      mediaType: 'image/png',
      bytes: 10,
      width: 800,
      height: 600,
    }
  }
  async dom(_agent: Agent): Promise<string> {
    return this.domText
  }
  async aria(_agent: Agent): Promise<string> {
    return this.ariaText
  }
  async click(_agent: Agent, target: ClickTarget): Promise<void> {
    this.clicks.push(target)
  }
  async type(_agent: Agent, selector: string, text: string): Promise<void> {
    this.types.push({ selector, text })
  }
  async scroll(_agent: Agent, opts: ScrollOptions): Promise<void> {
    this.scrolls.push(opts)
  }
  async eval(_agent: Agent, script: string): Promise<unknown> {
    this.evals.push({ script })
    return { result: 7 }
  }
  async wait(_agent: Agent, opts: WaitOptions): Promise<void> {
    this.waits.push(opts)
  }
  async currentUrl(_agent: Agent): Promise<string> {
    return 'http://localhost/'
  }
}

/** Fake attachments service: only screenshot rendering reads a ref. */
class FakeAttachments extends Service {
  constructor(ctx: Context) {
    super(ctx, 'attachments')
  }
  async saveImage(): Promise<ImageAttachmentRef> {
    throw new Error('not exercised')
  }
}

async function setup(config: { domMaxChars?: number } = {}) {
  const ctx = new Context()
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(FakeAttachments)
  await ctx.plugin(FakeBrowser)
  await ctx.plugin(tool, { domMaxChars: config.domMaxChars ?? 8000 })
  return { ctx, browser: ctx.browser as unknown as FakeBrowser }
}

let callCounter = 0
function execute(ctx: Context, name: string, args: unknown) {
  return ctx.tools.execute({
    signal: testSignal,
    callId: CallId(`call-${++callCounter}`),
    name,
    arguments: args,
    agent: fakeAgent,
  })
}

function text(result: { content: { type: string; text?: string }[] }): string {
  return result.content.filter(b => b.type === 'text').map(b => b.text).join('')
}

describe('dsh-tool-browser', () => {
  it('has the namespace-plugin export shape', () => {
    expect('default' in tool).toBe(false)
    expect(tool.name).toBe('tool-browser')
    expect(tool.inject).toEqual(['browser', 'tools', 'attachments', 'systemPrompt'])
  })

  it('registers all ten browser tools', async () => {
    const { ctx } = await setup()
    const names = ctx.tools.schemas().map(s => s.name)
    for (const expected of [
      'browser_screenshot',
      'browser_dom',
      'browser_aria',
      'browser_click',
      'browser_type',
      'browser_scroll',
      'browser_navigate',
      'browser_eval',
      'browser_wait',
      'browser_verify',
    ]) {
      expect(names).toContain(expected)
    }
  })

  it('exposes the browser_navigate url parameter as required', async () => {
    const { ctx } = await setup()
    const schema = ctx.tools.schemas().find(s => s.name === 'browser_navigate')!
    const params = schema.parameters as { required?: string[]; properties?: Record<string, unknown> }
    expect(params.required).toContain('url')
    expect(params.properties?.url).toBeDefined()
  })

  it('navigates through the fake browser service', async () => {
    const { ctx, browser } = await setup()
    const result = await execute(ctx, 'browser_navigate', { url: 'http://localhost/a' })
    expect(result.isError).toBe(false)
    expect(browser.navigations).toEqual(['http://localhost/a'])
  })

  it('truncates a long DOM snapshot to domMaxChars', async () => {
    const { ctx, browser } = await setup({ domMaxChars: 20 })
    browser.domText = 'x'.repeat(100)
    const result = await execute(ctx, 'browser_dom', {})
    expect(result.isError).toBe(false)
    const rendered = text(result)
    expect(rendered.length).toBeLessThan(100)
    expect(rendered.startsWith('x'.repeat(20))).toBe(true)
    expect(rendered).toContain('truncated')
  })

  it('rejects a missing agent (browser needs an owning session)', async () => {
    const { ctx } = await setup()
    const result = await ctx.tools.execute({
      signal: testSignal,
      callId: CallId('call-no-agent'),
      name: 'browser_navigate',
      arguments: { url: 'http://localhost/' },
    })
    expect(result.isError).toBe(true)
    expect(text(result)).toContain('agent')
  })

  it('routes eval through the fake browser and returns the result', async () => {
    const { ctx, browser } = await setup()
    const result = await execute(ctx, 'browser_eval', { script: 'return 1 + 1' })
    expect(result.isError).toBe(false)
    expect(browser.evals).toEqual([{ script: 'return 1 + 1' }])
    expect(JSON.stringify(result.value)).toContain('7')
  })

  it('click routes selector and coordinates separately', async () => {
    const { ctx, browser } = await setup()
    await execute(ctx, 'browser_click', { selector: '#btn' })
    await execute(ctx, 'browser_click', { x: 10, y: 20 })
    expect(browser.clicks).toEqual([{ selector: '#btn' }, { x: 10, y: 20 }])
  })

  it('browser_verify navigates, runs steps, collects assertions, and writes pip/verify', async () => {
    const agent = makeFakeAgent()
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    await ctx.plugin(FakeAttachments)
    await ctx.plugin(FakeBrowser)
    await ctx.plugin(tool, {})
    const result = await ctx.tools.execute({
      signal: testSignal,
      callId: CallId('call-verify-1'),
      name: 'browser_verify',
      arguments: {
        url: 'http://localhost/',
        steps: [{ action: 'click', args: { selector: '#btn' } }],
        asserts: [
          { kind: 'dom', expected: 'Hello' },
          { kind: 'screenshot' },
        ],
      },
      agent,
    })
    expect(result.isError).toBe(false)
    const value = result.value as unknown as PipVerifyResult
    expect(value.ok).toBe(true)
    expect(value.evidence.assertions).toHaveLength(2)
    expect(value.evidence.screenshotRef).toBeDefined()
    // The pip/verify event was appended to the session log.
    const verifyEvents = (agent.session.events as unknown[]).filter(
      (e): e is { type: string; data: PipVerifyResult } =>
        typeof e === 'object' && e !== null && (e as { type: string }).type === 'pip/verify',
    )
    expect(verifyEvents).toHaveLength(1)
    expect(verifyEvents[0]!.data.ok).toBe(true)
  })

  it('browser_verify aborts on a failing step without writing pip/verify', async () => {
    const agent = makeFakeAgent()
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    await ctx.plugin(FakeAttachments)
    await ctx.plugin(FakeBrowser)
    await ctx.plugin(tool, {})
    const result = await ctx.tools.execute({
      signal: testSignal,
      callId: CallId('call-verify-2'),
      name: 'browser_verify',
      arguments: {
        url: 'http://localhost/',
        steps: [{ action: 'type', args: {} }],
      },
      agent,
    })
    expect(result.isError).toBe(true)
    expect(text(result)).toContain('step 1')
    // No pip/verify event appended on a step failure.
    expect(
      (agent.session.events as unknown[]).some(
        e => typeof e === 'object' && e !== null && (e as { type: string }).type === 'pip/verify',
      ),
    ).toBe(false)
  })

  it('browser_verify requires url', async () => {
    const { ctx } = await setup()
    const result = await execute(ctx, 'browser_verify', { asserts: [] })
    expect(result.isError).toBe(true)
    expect(text(result)).toContain('url')
  })

  it('unregisters the tools when its fiber is disposed (HMR-safety)', async () => {
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    await ctx.plugin(FakeAttachments)
    await ctx.plugin(FakeBrowser)
    const fiber = await ctx.plugin(tool, { domMaxChars: 8000 })
    expect(ctx.tools.schemas().some(s => s.name === 'browser_navigate')).toBe(true)
    await fiber.dispose()
    expect(ctx.tools.schemas().some(s => s.name === 'browser_navigate')).toBe(false)
  })
})
