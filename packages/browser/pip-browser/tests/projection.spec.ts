/**
 * applyPipProjection：pip 投影折叠纯函数测试。
 * 覆盖：面板 last-wins、标注快照按 id last-wins、删除 tombstone、验证摘要、无关事件同引用、上限淘汰。
 */

import { describe, expect, it } from 'vitest'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import {
  MAX_PROJECTION_ANNOTATIONS,
  applyPipProjection,
  emptyPipProjection,
} from '../src/projection.ts'
import type { PipAnnotationSnapshot } from '../src/types.ts'

function annotation(id: string, over: Partial<PipAnnotationSnapshot> = {}): SessionEvent {
  return {
    type: 'pip/annotation',
    seq: 0,
    time: 0,
    data: {
      id,
      pageUrl: 'http://localhost:5173',
      element: { selector: '.x', elementPath: 'body > .x' },
      state: 'ready',
      createdAt: Number(id.slice(1)),
      ...over,
    },
  }
}

function panel(data: { active: boolean; url?: string; annotate?: boolean }): SessionEvent {
  return { type: 'pip/panel', seq: 0, time: 0, data }
}

function clear(id: string): SessionEvent {
  return { type: 'pip/annotation-clear', seq: 0, time: 0, data: { annotationId: id, clearedAt: 1 } }
}

function verify(ok: boolean): SessionEvent {
  return {
    type: 'pip/verify',
    seq: 0,
    time: 0,
    data: { id: 'v1', pageUrl: 'http://localhost:5173', ok, evidence: { assertions: [] }, createdAt: 9 },
  }
}

describe('applyPipProjection', () => {
  it('folds panel state last-wins', () => {
    let state = emptyPipProjection()
    state = applyPipProjection(state, panel({ active: true, url: 'http://localhost:5173', annotate: true }))
    expect(state.active).toBe(true)
    expect(state.url).toBe('http://localhost:5173')
    expect(state.annotate).toBe(true)
    // close 事件携带上次 url（/pip close 的 handler 保证），投影保留供无参重开
    state = applyPipProjection(state, panel({ active: false, url: 'http://localhost:5173' }))
    expect(state.active).toBe(false)
    expect(state.url).toBe('http://localhost:5173')
    // pip/panel 是全快照事件：缺失字段视为未变更（url 保留）
    expect(applyPipProjection(state, panel({ active: true })).url).toBe('http://localhost:5173')
  })

  it('folds annotation snapshots last-wins by id', () => {
    let state = emptyPipProjection()
    state = applyPipProjection(state, annotation('a1', { state: 'pending-enrich' }))
    state = applyPipProjection(state, annotation('a1', { state: 'ready' }))
    expect(state.annotations['a1']?.state).toBe('ready')
    expect(Object.keys(state.annotations)).toHaveLength(1)
  })

  it('removes annotations on clear tombstone and ignores unknown clears', () => {
    let state = emptyPipProjection()
    state = applyPipProjection(state, annotation('a1'))
    const before = state
    state = applyPipProjection(state, clear('a1'))
    expect('a1' in state.annotations).toBe(false)
    // 未知 id 的 clear 返回原引用（同引用不变式）
    expect(applyPipProjection(state, clear('a99'))).toBe(state)
    expect(before).not.toBe(state)
  })

  it('records the last verification summary', () => {
    let state = emptyPipProjection()
    state = applyPipProjection(state, verify(true))
    expect(state.lastVerify).toEqual({ ok: true, at: 9 })
    state = applyPipProjection(state, verify(false))
    expect(state.lastVerify).toEqual({ ok: false, at: 9 })
  })

  it('returns the same reference for unrelated events', () => {
    const state = emptyPipProjection()
    const unrelated = { type: 'turn/start', seq: 0, time: 0, data: { turn: 1 } } as SessionEvent
    expect(applyPipProjection(state, unrelated)).toBe(state)
  })

  it('evicts the oldest annotation beyond the cap', () => {
    let state = emptyPipProjection()
    for (let i = 1; i <= MAX_PROJECTION_ANNOTATIONS + 5; i += 1) {
      state = applyPipProjection(state, annotation(`a${i}`))
    }
    expect(Object.keys(state.annotations)).toHaveLength(MAX_PROJECTION_ANNOTATIONS)
    expect('a1' in state.annotations).toBe(false)   // 最旧的被淘汰
    expect(`a${MAX_PROJECTION_ANNOTATIONS + 5}` in state.annotations).toBe(true)
  })
})
