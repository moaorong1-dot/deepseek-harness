// @vitest-environment jsdom
/**
 * createCurrentPipProjectionSource: switching observable tracking the current
 * session's pip face. Covers current moves, face changes, no current, subscribe.
 */

import { describe, expect, it, vi } from 'vitest'
import type { HostObservable } from '@deepseek-ai/dsh-client-ui-slots'
import type { SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import type { PipProjection } from '@deepseek-ai/dsh-pip-browser/client'
import { createCurrentPipProjectionSource } from '../src/client/projection-source.ts'

/** Minimal observable snapshot for a face or the list. */
function makeObservable<T>(initial: T) {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => value,
    subscribe(fn: () => void): () => void {
      listeners.add(fn)
      return () => { listeners.delete(fn) }
    },
    set(next: T): void {
      value = next
      for (const fn of listeners) fn()
    },
  }
}

/** Fake sessions: a list observable (current) + per-session binding with a pip face. */
function makeFakeSessions() {
  const listState = { current: undefined as SessionId | undefined }
  const list = makeObservable(listState)
  const faces = new Map<SessionId, ReturnType<typeof makeObservable<PipProjection | undefined>>>()
  const bindings = new Map<SessionId, { session: { projections: { faceOf: (key: string) => unknown } } }>()
  const sessions = {
    list,
    binding(id: SessionId) {
      return bindings.get(id)
    },
  }
  return {
    sessions,
    setCurrent(id: SessionId | undefined) {
      listState.current = id
      list.set(listState)
    },
    installSession(id: SessionId, projection?: PipProjection) {
      const face = makeObservable<PipProjection | undefined>(projection)
      faces.set(id, face)
      bindings.set(id, { session: { projections: { faceOf: (key: string) => key === 'pip' ? face : undefined } } })
      return face
    },
  }
}

describe('createCurrentPipProjectionSource', () => {
  it('returns undefined when no session is current', () => {
    const { sessions } = makeFakeSessions()
    const source = createCurrentPipProjectionSource(sessions as never)
    expect(source.getSnapshot()).toBeUndefined()
  })

  it('returns the current session pip face snapshot', () => {
    const fake = makeFakeSessions()
    const projection: PipProjection = { active: true, url: 'http://localhost:5173', annotate: false, annotations: {} }
    fake.installSession('s1', projection)
    fake.setCurrent('s1')
    const source = createCurrentPipProjectionSource(fake.sessions as never)
    expect(source.getSnapshot()).toBe(projection)
  })

  it('follows a face change and notifies subscribers', () => {
    const fake = makeFakeSessions()
    const face = fake.installSession('s1', { active: false, annotate: false, annotations: {} })
    fake.setCurrent('s1')
    const source = createCurrentPipProjectionSource(fake.sessions as never)
    const listener = vi.fn()
    source.subscribe(listener)
    face.set({ active: true, url: 'http://localhost:5173', annotate: true, annotations: {} })
    expect(listener).toHaveBeenCalled()
    expect(source.getSnapshot()?.active).toBe(true)
  })

  it('switches to the new session on current change', () => {
    const fake = makeFakeSessions()
    fake.installSession('s1', { active: true, annotate: false, annotations: {} })
    fake.installSession('s2', { active: false, annotate: false, annotations: {} })
    fake.setCurrent('s1')
    const source = createCurrentPipProjectionSource(fake.sessions as never)
    expect(source.getSnapshot()?.active).toBe(true)
    fake.setCurrent('s2')
    expect(source.getSnapshot()?.active).toBe(false)
  })

  it('unsubscribe stops notifications', () => {
    const fake = makeFakeSessions()
    const face = fake.installSession('s1', { active: false, annotate: false, annotations: {} })
    fake.setCurrent('s1')
    const source = createCurrentPipProjectionSource(fake.sessions as never) as HostObservable<unknown>
    const listener = vi.fn()
    const dispose = source.subscribe(listener)
    dispose()
    face.set({ active: true, annotate: false, annotations: {} })
    expect(listener).not.toHaveBeenCalled()
  })
})
