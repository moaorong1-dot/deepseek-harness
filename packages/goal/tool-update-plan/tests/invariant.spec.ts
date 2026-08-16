import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import SessionStore, { type Session, type SessionEvent } from '@deepseek-ai/dsh-session'
import InvariantRegistry from '@deepseek-ai/dsh-invariants'
import * as PlanProgressInvariant from '@deepseek-ai/dsh-tool-update-plan/invariant'

async function setup(): Promise<Context> {
  const ctx = new Context()
  await ctx.plugin(SessionStore)
  await ctx.plugin(InvariantRegistry, { enabled: true })
  await ctx.plugin(PlanProgressInvariant)
  return ctx
}

function event(data: unknown): SessionEvent {
  return { type: 'plan/progress', seq: 0, time: 0, data } as SessionEvent
}

describe('plan-progress invariants', () => {
  it('accepts a well-formed whole snapshot', async () => {
    const ctx = await setup()
    const snapshot = {
      plan: [
        { step: 'a', status: 'completed' },
        { step: 'b', status: 'in_progress' },
        { step: 'c', status: 'pending' },
      ],
      updatedAt: 1,
    }
    expect(() => { ctx.emit('session/event', {} as Session, event(snapshot)) }).not.toThrow()
  })

  it('rejects more than one in_progress step', async () => {
    const ctx = await setup()
    const snapshot = {
      plan: [
        { step: 'a', status: 'in_progress' },
        { step: 'b', status: 'in_progress' },
      ],
      updatedAt: 1,
    }
    expect(() => { ctx.emit('session/event', {} as Session, event(snapshot)) })
      .toThrow('more than one step in_progress')
  })

  it('rejects untrimmed, empty, or duplicate steps', async () => {
    const ctx = await setup()
    const blank = { plan: [{ step: '  ', status: 'pending' }], updatedAt: 1 }
    expect(() => { ctx.emit('session/event', {} as Session, event(blank)) })
      .toThrow('non-empty and already trimmed')
    const duplicate = {
      plan: [
        { step: 'same', status: 'pending' },
        { step: 'same', status: 'completed' },
      ],
      updatedAt: 1,
    }
    expect(() => { ctx.emit('session/event', {} as Session, event(duplicate)) })
      .toThrow('repeats step')
  })

  it('rejects unknown statuses and missing updatedAt', async () => {
    const ctx = await setup()
    const badStatus = { plan: [{ step: 'a', status: 'done' }], updatedAt: 1 }
    expect(() => { ctx.emit('session/event', {} as Session, event(badStatus)) })
      .toThrow('unknown status')
    const noTime = { plan: [{ step: 'a', status: 'pending' }] }
    expect(() => { ctx.emit('session/event', {} as Session, event(noTime)) })
      .toThrow('updatedAt must be a number')
  })
})
