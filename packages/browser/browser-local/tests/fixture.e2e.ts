/**
 * Real-browser e2e for dsh-browser-local: serves a fixture page, drives the
 * provider through the chrome-devtools-mcp tool suite (navigate, screenshot,
 * DOM, ARIA, click, type, scroll, eval, wait), and asserts each round-trips.
 * Self-skips without `DSH_BROWSER_E2E` (a credentialed workflow opt-in — the
 * suite needs a reachable chrome-devtools-mcp server composed in the profile).
 *
 * Run: `DSH_BROWSER_E2E=1 pnpm run test:e2e -- packages/browser/browser-local/tests/fixture.e2e.ts`
 */

import { createServer, type Server } from 'node:http'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { AddressInfo } from 'node:net'

const FIXTURE_HTML = `<!DOCTYPE html><html><body>
  <h1 id="title">Fixture</h1>
  <button id="btn" class="primary">Click me</button>
  <input id="field" type="text" />
  <div id="counter">0</div>
  <script>
    let n = 0;
    document.getElementById('btn').addEventListener('click', () => {
      n += 1;
      document.getElementById('counter').textContent = String(n);
    });
  </script>
</body></html>`

let server: Server | undefined
let baseUrl: string

beforeEach(async () => {
  server = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    res.end(FIXTURE_HTML)
  })
  await new Promise<void>((resolve) => { server!.listen(0, '127.0.0.1', resolve) })
  const port = (server.address() as AddressInfo).port
  baseUrl = `http://127.0.0.1:${port}/`
})

afterEach(async () => {
  if (server !== undefined) await new Promise<void>(resolve => server!.close(() => resolve()))
  server = undefined
})

describe.skipIf(!process.env.DSH_BROWSER_E2E)('dsh-browser-local e2e (real chrome-devtools-mcp)', () => {
  it('navigates to the fixture and screenshots it', async () => {
    const { LocalBrowserService } = await import('../src/index.ts')
    const { default: ToolRuntime } = await import('@deepseek-ai/dsh-tools')
    const { default: SystemPrompt } = await import('@deepseek-ai/dsh-system-prompt')
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    await ctx.plugin(LocalBrowserService, {
      allowLoopbackOnly: true,
      concurrency: 'shared-tabs',
      defaultTimeoutMs: 10_000,
      toolMap: {
        navigate: 'mcp__chrome-devtools__navigate_page',
        openPage: 'mcp__chrome-devtools__new_page',
        listPages: 'mcp__chrome-devtools__list_pages',
        selectPage: 'mcp__chrome-devtools__select_page',
        screenshot: 'mcp__chrome-devtools__take_screenshot',
        snapshot: 'mcp__chrome-devtools__take_snapshot',
        click: 'mcp__chrome-devtools__click',
        clickAt: 'mcp__chrome-devtools__click_at',
        type: 'mcp__chrome-devtools__type_text',
        fill: 'mcp__chrome-devtools__fill',
        pressKey: 'mcp__chrome-devtools__press_key',
        scroll: 'mcp__chrome-devtools__evaluate_script',
        eval: 'mcp__chrome-devtools__evaluate_script',
        wait: 'mcp__chrome-devtools__wait_for',
        uploadFile: 'mcp__chrome-devtools__upload_file',
        handleDialog: 'mcp__chrome-devtools__handle_dialog',
        emulate: 'mcp__chrome-devtools__emulate',
      },
    })
    const agent = { id: 'e2e-agent', session: { events: [], seq: 0, append() {} } } as never
    await ctx.browser.navigate(agent, baseUrl)
    const screenshot = await ctx.browser.screenshot(agent)
    expect(screenshot.width).toBeGreaterThan(0)
    expect(screenshot.height).toBeGreaterThan(0)
    await ctx.fiber.dispose()
  })

  it('reads the fixture DOM and ARIA, clicks the button, and verifies the counter', async () => {
    const { LocalBrowserService } = await import('../src/index.ts')
    const { default: ToolRuntime } = await import('@deepseek-ai/dsh-tools')
    const { default: SystemPrompt } = await import('@deepseek-ai/dsh-system-prompt')
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    await ctx.plugin(LocalBrowserService, {
      allowLoopbackOnly: true,
      concurrency: 'shared-tabs',
      defaultTimeoutMs: 10_000,
      toolMap: {
        navigate: 'mcp__chrome-devtools__navigate_page',
        openPage: 'mcp__chrome-devtools__new_page',
        listPages: 'mcp__chrome-devtools__list_pages',
        selectPage: 'mcp__chrome-devtools__select_page',
        screenshot: 'mcp__chrome-devtools__take_screenshot',
        snapshot: 'mcp__chrome-devtools__take_snapshot',
        click: 'mcp__chrome-devtools__click',
        clickAt: 'mcp__chrome-devtools__click_at',
        type: 'mcp__chrome-devtools__type_text',
        fill: 'mcp__chrome-devtools__fill',
        pressKey: 'mcp__chrome-devtools__press_key',
        scroll: 'mcp__chrome-devtools__evaluate_script',
        eval: 'mcp__chrome-devtools__evaluate_script',
        wait: 'mcp__chrome-devtools__wait_for',
        uploadFile: 'mcp__chrome-devtools__upload_file',
        handleDialog: 'mcp__chrome-devtools__handle_dialog',
        emulate: 'mcp__chrome-devtools__emulate',
      },
    })
    const agent = { id: 'e2e-agent', session: { events: [], seq: 0, append() {} } as never } as never
    await ctx.browser.navigate(agent, baseUrl)
    const dom = await ctx.browser.dom(agent, { selector: '#counter' })
    expect(dom).toContain('0')
    await ctx.browser.click(agent, { selector: '#btn' })
    await ctx.browser.wait(agent, { condition: '#counter' })
    const counterDom = await ctx.browser.dom(agent, { selector: '#counter' })
    expect(counterDom).toContain('1')
    const aria = await ctx.browser.aria(agent)
    expect(aria).toContain('Click me')
    await ctx.fiber.dispose()
  })

  it('types into the field and reads it back via eval', async () => {
    const { LocalBrowserService } = await import('../src/index.ts')
    const { default: ToolRuntime } = await import('@deepseek-ai/dsh-tools')
    const { default: SystemPrompt } = await import('@deepseek-ai/dsh-system-prompt')
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    await ctx.plugin(LocalBrowserService, {
      allowLoopbackOnly: true,
      concurrency: 'shared-tabs',
      defaultTimeoutMs: 10_000,
      toolMap: {
        navigate: 'mcp__chrome-devtools__navigate_page',
        openPage: 'mcp__chrome-devtools__new_page',
        listPages: 'mcp__chrome-devtools__list_pages',
        selectPage: 'mcp__chrome-devtools__select_page',
        screenshot: 'mcp__chrome-devtools__take_screenshot',
        snapshot: 'mcp__chrome-devtools__take_snapshot',
        click: 'mcp__chrome-devtools__click',
        clickAt: 'mcp__chrome-devtools__click_at',
        type: 'mcp__chrome-devtools__type_text',
        fill: 'mcp__chrome-devtools__fill',
        pressKey: 'mcp__chrome-devtools__press_key',
        scroll: 'mcp__chrome-devtools__evaluate_script',
        eval: 'mcp__chrome-devtools__evaluate_script',
        wait: 'mcp__chrome-devtools__wait_for',
        uploadFile: 'mcp__chrome-devtools__upload_file',
        handleDialog: 'mcp__chrome-devtools__handle_dialog',
        emulate: 'mcp__chrome-devtools__emulate',
      },
    })
    const agent = { id: 'e2e-agent', session: { events: [], seq: 0, append() {} } as never } as never
    await ctx.browser.navigate(agent, baseUrl)
    await ctx.browser.type(agent, '#field', 'hello-pip')
    const value = await ctx.browser.eval(agent, 'document.getElementById("field").value')
    expect(String(value)).toBe('hello-pip')
    await ctx.fiber.dispose()
  })
})
