/**
 * PipBrowserService 单元测试：命令解析、投影缓存、标注状态机。
 */

import { describe, expect, it } from 'vitest'
import { Context, Service } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { Session } from '@deepseek-ai/dsh-session'
import { BrowserService } from '@deepseek-ai/dsh-browser'
import type { ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'
import { PipBrowserService } from '../src/service.ts'
import { PipError } from '../src/error.ts'

/** Minimal fake session recording appended events. */
function makeSession() {
  const events: { type: string; data: unknown; seq: number }[] = []
  let seq = 0
  const session = {
    events,
    get seq(): number { return seq },
    append(type: string, data: unknown): void {
      events.push({ type, data, seq })
      seq += 1
    },
  } as unknown as Session
  return { session, events }
}

/** Minimal fake agents registry returning the same agent instance. */
class FakeAgents extends Service {
  private readonly live: Agent
  constructor(ctx: Context, live: Agent) {
    super(ctx, 'agents')
    this.live = live
  }
  get(id: string): Agent | undefined {
    return this.live.id === id ? this.live : undefined
  }
}

/** Fake BrowserService whose eval returns a fixed element-info shape. */
class FakeBrowser extends BrowserService {
  evalResult: unknown = null
  evalShouldFail = false
  async navigate(): Promise<void> {}
  async screenshot(): Promise<ImageAttachmentRef> {
    return { attachmentId: 'att' as ImageAttachmentRef['attachmentId'], mediaType: 'image/png', bytes: 1, width: 1, height: 1 }
  }
  async dom(): Promise<string> { return '' }
  async aria(): Promise<string> { return '' }
  async click(): Promise<void> {}
  async type(): Promise<void> {}
  async scroll(): Promise<void> {}
  async eval(): Promise<unknown> {
    if (this.evalShouldFail) throw new Error('eval failed')
    return this.evalResult
  }
  async wait(): Promise<void> {}
  async currentUrl(): Promise<string> { return 'http://localhost/' }
}

/** Build a service with a live agent and optional browser. */
async function harness(opts: { browser?: boolean; autoSend?: boolean } = {}) {
  const { session, events } = makeSession()
  const injected: unknown[] = []
  const agent = {
    id: 'agent-1',
    session,
    inject(message: unknown): void { injected.push(message) },
  } as unknown as Agent
  const ctx = new Context()
  await ctx.plugin(FakeAgents, agent)
  if (opts.browser === true) await ctx.plugin(FakeBrowser)
  // the live instance the service reads via ctx.get('browser')
  const browser = opts.browser === true ? ctx.get('browser') as unknown as FakeBrowser : undefined
  const service = new PipBrowserService(ctx, {
    ...opts.autoSend === undefined ? {} : { autoSendDefault: opts.autoSend },
    whitelist: { allowLoopbackOnly: true },
  })
  return { service, agent, events, injected, ctx, browser }
}

describe('PipBrowserService.runCommand', () => {
  it('open writes a panel event with the loopback url and success text', async () => {
    const { service, agent, events } = await harness()
    const result = service.runCommand(agent, 'open http://localhost:5173')
    expect(result.kind).toBe('success')
    expect(result.text).toContain('http://localhost:5173')
    expect(events[0]).toMatchObject({ type: 'pip/panel', data: { active: true, url: 'http://localhost:5173', annotate: false } })
  })

  it('open rejects a non-loopback url (assertLoopback throws)', async () => {
    const { service, agent, events } = await harness()
    expect(() => service.runCommand(agent, 'open http://example.com')).toThrow()
    expect(events).toHaveLength(0)
  })

  it('close without a prior open reports no previous url', async () => {
    const { service, agent } = await harness()
    const result = service.runCommand(agent, 'open')
    expect(result.kind).toBe('error')
    expect(result.text).toContain('previous URL')
  })

  it('close after open preserves the url for reopen', async () => {
    const { service, agent, events } = await harness()
    service.runCommand(agent, 'open http://localhost:5173')
    service.runCommand(agent, 'close')
    const result = service.runCommand(agent, 'open')
    expect(result.kind).toBe('success')
    expect(result.text).toContain('http://localhost:5173')
    // three panel events: open, close (url preserved), reopen
    const panels = events.filter(e => e.type === 'pip/panel')
    expect(panels).toHaveLength(3)
    expect(panels[1]!.data).toMatchObject({ active: false, url: 'http://localhost:5173' })
  })

  it('annotate on/off toggles the annotate flag', async () => {
    const { service, agent, events } = await harness()
    service.runCommand(agent, 'open http://localhost:5173')
    service.runCommand(agent, 'annotate on')
    service.runCommand(agent, 'annotate off')
    const panels = events.filter(e => e.type === 'pip/panel').map(e => e.data as { annotate: boolean })
    expect(panels[1]!.annotate).toBe(true)
    expect(panels[2]!.annotate).toBe(false)
  })

  it('status reports panel state and annotation count', async () => {
    const { service, agent } = await harness()
    service.runCommand(agent, 'open http://localhost:5173')
    service.runCommand(agent, 'annotate on')
    const result = service.runCommand(agent, 'status')
    expect(result.kind).toBe('success')
    expect(result.text).toContain('open')
    expect(result.text).toContain('Annotation mode: on')
    expect(result.text).toContain('Annotations: 0')
  })
})

describe('PipBrowserService annotations', () => {
  it('add normalizes and appends a pending-enrich snapshot', async () => {
    const { service, agent, events } = await harness()
    const snapshot = service.add(agent, {
      id: 'a1',
      pageUrl: 'http://localhost:5173',
      element: { selector: '.btn', elementPath: 'body > .btn' },
      feedback: 'change color',
    })
    expect(snapshot.state).toBe('pending-enrich')
    expect(snapshot.createdAt).toBeTypeOf('number')
    expect(events[0]).toMatchObject({ type: 'pip/annotation' })
  })

  it('add rejects a request without element or coordinates', async () => {
    const { service, agent } = await harness()
    expect(() => service.add(agent, { id: 'a1', pageUrl: 'http://localhost:5173' })).toThrow(PipError)
  })

  it('remove drops a non-sent annotation via a tombstone', async () => {
    const { service, agent, events } = await harness()
    service.add(agent, { id: 'a1', pageUrl: 'http://localhost:5173', element: { selector: '.x', elementPath: 'body > .x' } })
    const result = service.remove(agent, { annotationId: 'a1' })
    expect(result.removed).toBe(true)
    expect(events.some(e => e.type === 'pip/annotation-clear')).toBe(true)
  })

  it('remove refuses an already-sent annotation', async () => {
    const { service, agent } = await harness()
    service.add(agent, { id: 'a1', pageUrl: 'http://localhost:5173', element: { selector: '.x', elementPath: 'body > .x' } })
    service.send(agent, { ids: ['a1'] })
    expect(() => service.remove(agent, { annotationId: 'a1' })).toThrow(PipError)
  })

  it('send injects a formatted message and marks annotations sent', async () => {
    const { service, agent, injected, events } = await harness()
    service.add(agent, { id: 'a1', pageUrl: 'http://localhost:5173', element: { selector: '.x', elementPath: 'body > .x' }, feedback: 'fix' })
    service.add(agent, { id: 'a2', pageUrl: 'http://localhost:5173', element: { selector: '.y', elementPath: 'body > .y' } })
    const result = service.send(agent, { ids: ['a1', 'a2', 'missing'], additionalContext: 'brand color' })
    expect(result.sent).toEqual(['a1', 'a2'])
    expect(result.skipped).toBe(1)
    expect(injected).toHaveLength(1)
    // both annotations transitioned to sent
    const annotations = events.filter(e => e.type === 'pip/annotation').map(e => (e.data as { id: string; state: string }))
    expect(annotations[2]!.state).toBe('sent')
    expect(annotations[3]!.state).toBe('sent')
  })

  it('send with no sendable annotations throws', async () => {
    const { service, agent } = await harness()
    expect(() => service.send(agent, { ids: ['missing'] })).toThrow(PipError)
  })

  it('enrich without a browser degrades to ready (keeps coordinates)', async () => {
    const { service, agent } = await harness()
    service.add(agent, { id: 'a1', pageUrl: 'http://localhost:5173', coordinates: { x: 10, y: 20 }, feedback: 'here' })
    const snapshot = await service.enrich(agent, { annotationId: 'a1', target: { x: 10, y: 20 } })
    expect(snapshot.state).toBe('ready')
    expect(snapshot.coordinates).toEqual({ x: 10, y: 20 })
  })

  it('enrich with a browser merges element info from eval', async () => {
    const { service, agent, browser } = await harness({ browser: true })
    browser!.evalResult = { selector: '#resolved', elementPath: 'body > div#resolved', computedStyles: { color: 'red' } }
    service.add(agent, { id: 'a1', pageUrl: 'http://localhost:5173', coordinates: { x: 10, y: 20 } })
    const snapshot = await service.enrich(agent, { annotationId: 'a1', target: { x: 10, y: 20 } })
    expect(snapshot.state).toBe('ready')
    expect(snapshot.element).toMatchObject({ selector: '#resolved', elementPath: 'body > div#resolved' })
  })

  it('enrich with a failing eval degrades to ready', async () => {
    const { service, agent, browser } = await harness({ browser: true })
    browser!.evalShouldFail = true
    service.add(agent, { id: 'a1', pageUrl: 'http://localhost:5173', coordinates: { x: 10, y: 20 } })
    const snapshot = await service.enrich(agent, { annotationId: 'a1', target: { x: 10, y: 20 } })
    expect(snapshot.state).toBe('ready')
    expect(snapshot.element).toBeUndefined()
  })

  it('enrich on a missing annotation throws', async () => {
    const { service, agent } = await harness()
    await expect(service.enrich(agent, { annotationId: 'nope', target: { x: 1, y: 2 } })).rejects.toThrow(PipError)
  })

  it('autosend with autoSendDefault sends the enriched annotation', async () => {
    const { service, agent, injected } = await harness({ autoSend: true })
    service.add(agent, { id: 'a1', pageUrl: 'http://localhost:5173', coordinates: { x: 1, y: 2 }, feedback: 'f' })
    await service.enrich(agent, { annotationId: 'a1', target: { x: 1, y: 2 } })
    expect(injected).toHaveLength(1)
  })
})
