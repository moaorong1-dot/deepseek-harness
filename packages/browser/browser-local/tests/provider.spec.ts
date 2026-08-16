import { describe, expect, it } from 'vitest'
import { Context, Service } from '@deepseek-ai/cordis'
import type { ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'
import { LocalBrowserService } from '../src/index.ts'
import { BrowserError } from '@deepseek-ai/dsh-browser'

/** A minimal Agent stub: the provider only uses it as a WeakMap key. */
const fakeAgent = { id: 'agent-1' } as unknown as Agent

/** Fake `ctx.tools` service that records execute calls and returns a scripted result. */
class FakeTools extends Service {
  readonly calls: { name: string; args: unknown }[] = []
  result: ToolExecutionResult = {
    isError: false,
    value: {},
    content: [{ type: 'text', text: 'ok' }],
  }
  constructor(ctx: Context) {
    super(ctx, 'tools')
  }
  async execute(input: { name: string; arguments: unknown }): Promise<ToolExecutionResult> {
    this.calls.push({ name: input.name, args: input.arguments })
    return this.result
  }
}

/** Fake `ctx.attachments` service that records saveImage inputs. */
class FakeAttachments extends Service {
  readonly saved: { data: Uint8Array; mediaType: string; name?: string }[] = []
  constructor(ctx: Context) {
    super(ctx, 'attachments')
  }
  async saveImage(input: { data: Uint8Array; mediaType: string; name?: string }): Promise<ImageAttachmentRef> {
    this.saved.push(input)
    return {
      attachmentId: 'att-1' as ImageAttachmentRef['attachmentId'],
      mediaType: 'image/png',
      bytes: input.data.byteLength,
      width: 800,
      height: 600,
      ...input.name !== undefined ? { name: input.name } : {},
    }
  }
}

function toolMap(): Record<string, string> {
  return {
    navigate: 'navigate_page',
    openPage: 'new_page',
    listPages: 'list_pages',
    selectPage: 'select_page',
    screenshot: 'take_screenshot',
    snapshot: 'take_snapshot',
    click: 'click',
    clickAt: 'click_at',
    type: 'type_text',
    scroll: 'scroll',
    eval: 'evaluate_script',
    wait: 'wait_for',
    diff: 'diff',
  }
}

async function setup(config: { toolMap: Record<string, string> }) {
  const ctx = new Context()
  await ctx.plugin(FakeTools)
  await ctx.plugin(FakeAttachments)
  await ctx.plugin(LocalBrowserService, config)
  return {
    ctx,
    tools: ctx.tools as unknown as FakeTools,
    attachments: ctx.attachments as unknown as FakeAttachments,
  }
}

describe('dsh-browser-local', () => {
  it('fails the load when toolMap is missing a required key', async () => {
    const ctx = new Context()
    await ctx.plugin(FakeTools)
    await ctx.plugin(FakeAttachments)
    const incomplete = toolMap()
    delete incomplete['navigate']
    await expect(ctx.plugin(LocalBrowserService, { toolMap: incomplete }))
      .rejects.toThrow(/缺少必需键 "navigate"/)
  })

  it('opens the page on first navigation and reuses it afterwards', async () => {
    const { ctx, tools } = await setup({ toolMap: toolMap() })
    tools.result = { isError: false, value: { pageId: 'page-1' }, content: [] }
    await ctx.browser.navigate(fakeAgent, 'http://localhost:3000/')
    expect(tools.calls).toEqual([{ name: 'new_page', args: { url: 'http://localhost:3000/' } }])

    tools.calls.length = 0
    await ctx.browser.navigate(fakeAgent, 'http://localhost:3000/about')
    expect(tools.calls).toEqual([
      { name: 'navigate_page', args: { url: 'http://localhost:3000/about' } },
      { name: 'select_page', args: { pageId: 'page-1' } },
    ])
  })

  it('rejects a remote navigation target under loopback-only', async () => {
    const { ctx, tools } = await setup({ toolMap: toolMap() })
    await expect(ctx.browser.navigate(fakeAgent, 'https://example.com/')).rejects.toBeInstanceOf(BrowserError)
    expect(tools.calls).toEqual([])
  })

  it('evaluates a script after the eval filter, refusing storage access', async () => {
    const { ctx, tools } = await setup({ toolMap: toolMap() })
    tools.result = { isError: false, value: { result: 42 }, content: [] }
    await expect(ctx.browser.eval(fakeAgent, 'return 40 + 2')).resolves.toEqual({ result: 42 })
    expect(tools.calls).toEqual([{ name: 'evaluate_script', args: { script: 'return 40 + 2' } }])

    tools.calls.length = 0
    await expect(ctx.browser.eval(fakeAgent, "document['coo'+'kie']")).rejects.toMatchObject({
      code: 'BROWSER_EVAL_BLOCKED',
    })
    expect(tools.calls).toEqual([])
  })

  it('saves a screenshot through the attachments service', async () => {
    const { ctx, tools, attachments } = await setup({ toolMap: toolMap() })
    const base64 = Buffer.from('png-bytes').toString('base64')
    tools.result = { isError: false, value: { base64, mediaType: 'image/png' }, content: [] }
    const ref = await ctx.browser.screenshot(fakeAgent, { fullPage: true })
    expect(tools.calls).toEqual([{ name: 'take_screenshot', args: { fullPage: true } }])
    expect(attachments.saved).toHaveLength(1)
    const saved = attachments.saved[0]
    expect(saved?.mediaType).toBe('image/png')
    expect(Buffer.from(saved?.data ?? new Uint8Array()).toString()).toBe('png-bytes')
    expect(ref.bytes).toBe('png-bytes'.length)
  })

  it('maps a tool failure to BROWSER_NO_PROVIDER', async () => {
    const { ctx, tools } = await setup({ toolMap: toolMap() })
    tools.result = { isError: true, error: { message: 'tool not found' }, content: [] }
    await expect(ctx.browser.dom(fakeAgent)).rejects.toMatchObject({ code: 'BROWSER_NO_PROVIDER' })
  })

  it('requires a page to be open for currentUrl', async () => {
    const { ctx } = await setup({ toolMap: toolMap() })
    await expect(ctx.browser.currentUrl(fakeAgent)).rejects.toMatchObject({ code: 'BROWSER_PAGE_NOT_FOUND' })
  })

  it('filters ARIA snapshots to role/name lines', async () => {
    const { ctx, tools } = await setup({ toolMap: toolMap() })
    tools.result = {
      isError: false,
      value: { text: '<button role="button" name="Submit">x</button>\n<div>noise</div>' },
      content: [],
    }
    const aria = await ctx.browser.aria(fakeAgent)
    expect(aria).toContain('role=')
    expect(aria).toContain('name=')
    expect(aria).not.toContain('noise')
  })
})
