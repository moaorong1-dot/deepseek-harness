/**
 * pip 投影折叠（纯函数）：折叠 pip/panel + 标注快照 Map + lastVerify。
 * @module @deepseek-ai/dsh-pip-browser/projection
 */

import type { SessionEvent } from '@deepseek-ai/dsh-session'
import type { PipAnnotationSnapshot, PipProjection } from './types.ts'

/** 投影中保留的标注快照上限（对齐 maxAnnotations）。 */
export const MAX_PROJECTION_ANNOTATIONS = 50

/** 初始投影状态。 */
export function emptyPipProjection(): PipProjection {
  return { active: false, annotate: false, annotations: {} }
}

/**
 * 折叠一个会话事件进投影状态（纯函数，同引用不变式：无关事件返回原状态）。
 * @param state - 前序投影状态。
 * @param event - 下一个会话事件。
 * @returns 新投影（无关事件返回同一引用）。
 */
export function applyPipProjection(state: PipProjection, event: SessionEvent): PipProjection {
  if (event.type === 'pip/panel') {
    return {
      ...state,
      active: event.data.active,
      ...event.data.url === undefined ? {} : { url: event.data.url },
      annotate: event.data.annotate ?? false,
    }
  }
  if (event.type === 'pip/annotation') {
    const snapshot: PipAnnotationSnapshot = event.data
    const next = { ...state.annotations, [snapshot.id]: snapshot }
    // 超上限时淘汰最旧（按 createdAt，投影内为简单对象，用插入序近似）
    const ids = Object.keys(next)
    const annotations = ids.length > MAX_PROJECTION_ANNOTATIONS
      ? (() => {
        const oldest = ids.reduce((a, b) =>
          (next[a] ?? { createdAt: Infinity }).createdAt <= (next[b] ?? { createdAt: Infinity }).createdAt ? a : b)
        return Object.fromEntries(ids.filter(id => id !== oldest).map(id => [id, next[id] as PipAnnotationSnapshot]))
      })()
      : next
    return { ...state, annotations }
  }
  if (event.type === 'pip/annotation-clear') {
    if (!(event.data.annotationId in state.annotations)) return state
    const annotations = Object.fromEntries(
      Object.entries(state.annotations).filter(([id]) => id !== event.data.annotationId),
    )
    return { ...state, annotations }
  }
  if (event.type === 'pip/verify') {
    return { ...state, lastVerify: { ok: event.data.ok, at: event.data.createdAt } }
  }
  return state
}
