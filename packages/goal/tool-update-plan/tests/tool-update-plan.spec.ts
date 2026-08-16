import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { CallId } from '@deepseek-ai/dsh-llm'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import { Session, SessionId } from '@deepseek-ai/dsh-session'
import type { Agent } from '@deepseek-ai/dsh-agent'
import PlanModeController from '@deepseek-ai/dsh-plan-mode'

import * as tool from '../src/index.ts'

const testToolSignal = new AbortController().signal

/** A parent Agent backed by a real Session — the tool reads `agent.session`. */
function agentWithSession(id = 'parent-1'): Agent & { session: Session } {
  const session = Session.create(SessionId(id))
  return { id: SessionId(id), session } as unknown as Agent & { session: Session }
}

async function setup(): Promise<Context> {
  const ctx = new Context()
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(PlanModeController, { section: 'test plan section' })
  await ctx.plugin(tool)
  return ctx
}

let callCounter = 0
function callUpdatePlan(ctx: Context, args: unknown, over: { agent?: Agent | undefined } = {}) {
  const agent = 'agent' in over ? over.agent : agentWithSession()
  return ctx.tools.execute({
    signal: testToolSignal,
    callId: CallId(`call-${++callCounter}`),
    name: 'update_plan',
    arguments: args,
    ...agent ? { agent } : {},
  })
}

describe('dsh-tool-update-plan', () => {
  it('registers an `update_plan` tool whose schema is an array of {step,status} plus explanation', async () => {
    const ctx = await setup()
    const schema = ctx.tools.schemas().find(s => s.name === 'update_plan')
    expect(schema).toBeDefined()
    const props = (schema!.parameters as { properties?: Record<string, unknown> }).properties ?? {}
    expect(Object.keys(props).sort()).toEqual(['explanation', 'plan'])
  })

  it('appends a whole-list plan/progress snapshot and returns counts', async () => {
    const ctx = await setup()
    const agent = agentWithSession()
    const result = await callUpdatePlan(ctx, {
      plan: [
        { step: 'Set up the project skeleton', status: 'completed' },
        { step: 'Implement the auth middleware', status: 'in_progress' },
        { step: 'Write unit tests', status: 'pending' },
      ],
      explanation: 'First pass',
    }, { agent })
    expect(result.content.some(b => b.type === 'text' && b.text.includes('1 completed, 1 in progress, 1 pending'))).toBe(true)
    const progress = agent.session.events.findLast(event => event.type === 'plan/progress')
    if (progress?.type !== 'plan/progress') throw new Error('expected a plan/progress event')
    expect(progress.data.plan).toEqual([
      { step: 'Set up the project skeleton', status: 'completed' },
      { step: 'Implement the auth middleware', status: 'in_progress' },
      { step: 'Write unit tests', status: 'pending' },
    ])
    expect(progress.data.explanation).toBe('First pass')
    expect(progress.data.updatedAt).toBeTypeOf('number')
  })

  it('rejects more than one in_progress step', async () => {
    const ctx = await setup()
    const agent = agentWithSession()
    const result = await callUpdatePlan(ctx, {
      plan: [
        { step: 'one', status: 'in_progress' },
        { step: 'two', status: 'in_progress' },
      ],
    }, { agent })
    expect(result.isError).toBe(true)
    expect(textOf(result)).toContain('at most one step may be in_progress')
  })

  it('rejects empty or duplicate steps', async () => {
    const ctx = await setup()
    const agent = agentWithSession()
    const empty = await callUpdatePlan(ctx, {
      plan: [{ step: '   ', status: 'pending' }],
    }, { agent })
    expect(empty.isError).toBe(true)
    expect(textOf(empty)).toContain('non-empty')
    const duplicate = await callUpdatePlan(ctx, {
      plan: [
        { step: 'same', status: 'pending' },
        { step: 'same', status: 'completed' },
      ],
    }, { agent })
    expect(duplicate.isError).toBe(true)
    expect(textOf(duplicate)).toContain('duplicate')
  })

  it('rejects calls while plan mode is active', async () => {
    const ctx = await setup()
    const agent = agentWithSession()
    agent.session.append('plan/mode', { active: true })
    const result = await callUpdatePlan(ctx, {
      plan: [{ step: 'one', status: 'pending' }],
    }, { agent })
    expect(result.isError).toBe(true)
    expect(textOf(result)).toContain('unavailable in plan mode')
  })

  it('rejects calls without a calling agent', async () => {
    const ctx = await setup()
    const result = await callUpdatePlan(ctx, {
      plan: [{ step: 'one', status: 'pending' }],
    }, { agent: undefined })
    expect(result.isError).toBe(true)
  })
})

function textOf(result: { content: { type: string; text?: string }[] }): string {
  return result.content.filter(b => b.type === 'text').map(b => b.text).join('')
}
