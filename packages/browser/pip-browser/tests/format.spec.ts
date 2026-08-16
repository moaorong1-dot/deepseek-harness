/**
 * formatAnnotationMessage：标注集合 → 结构化建议文本的纯函数测试。
 * 覆盖：完整渲染、可选字段省略、附加上下文、超限截断（含单条硬截断）。
 */

import { describe, expect, it } from 'vitest'
import { MAX_ANNOTATION_MESSAGE_CHARS, formatAnnotationMessage } from '../src/format.ts'
import type { PipAnnotationSnapshot } from '../src/types.ts'

/** Overrides allowing explicit `undefined` to express omission (exactOptional-safe). */
type AnnotationOverrides = {
  id?: string
  pageUrl?: string
  element?: PipAnnotationSnapshot['element'] | undefined
  coordinates?: PipAnnotationSnapshot['coordinates'] | undefined
  feedback?: string | undefined
  state?: PipAnnotationSnapshot['state'] | undefined
  createdAt?: number | undefined
}

function makeAnnotation(over: AnnotationOverrides = {}): PipAnnotationSnapshot {
  // exactOptional: a key present with `undefined` omits the base field; an absent key keeps the default.
  const element = 'element' in over && over.element === undefined
    ? undefined
    : over.element ?? {
      selector: '.sidebar > button.primary',
      elementPath: 'body > div.sidebar > button',
      cssClasses: 'primary',
      reactComponents: 'Sidebar.tsx > SubscribeButton',
      computedStyles: { color: '#fff', padding: '8px 16px' },
    }
  const feedback = 'feedback' in over ? over.feedback : '订阅按钮颜色与整体风格不符，应改为品牌蓝'
  return {
    id: over.id ?? 'a1',
    pageUrl: over.pageUrl ?? 'http://localhost:5173',
    ...element === undefined ? {} : { element },
    ...over.coordinates === undefined ? {} : { coordinates: over.coordinates },
    ...feedback === undefined ? {} : { feedback },
    state: over.state ?? 'ready',
    createdAt: over.createdAt ?? 1,
  }
}

describe('formatAnnotationMessage', () => {
  it('renders the full structured suggestion with page URL and requirements', () => {
    const text = formatAnnotationMessage([makeAnnotation()], 'http://localhost:5173')
    expect(text).toContain('【画中画标注】页面: http://localhost:5173')
    expect(text).toContain('Selector: .sidebar > button.primary')
    expect(text).toContain('DOM 路径: body > div.sidebar > button')
    expect(text).toContain('CSS 类: primary')
    expect(text).toContain('React 组件: Sidebar.tsx > SubscribeButton')
    expect(text).toContain('反馈: 订阅按钮颜色与整体风格不符，应改为品牌蓝')
    expect(text).toContain('## 要求')
    expect(text).toContain('browser_verify')
  })

  it('omits optional fields and empty feedback', () => {
    const text = formatAnnotationMessage([makeAnnotation({
      element: { selector: '.x', elementPath: 'body > .x' },
      feedback: undefined,
    })], 'http://localhost:5173')
    expect(text).not.toContain('CSS 类')
    expect(text).not.toContain('React 组件')
    expect(text).not.toContain('反馈')
  })

  it('renders coordinate-only annotations (cross-origin) and includes additional context', () => {
    const text = formatAnnotationMessage(
      [makeAnnotation({ element: undefined, coordinates: { x: 120, y: 80 } })],
      'http://localhost:5173',
      '整体风格偏暗，统一为品牌色',
    )
    expect(text).toContain('坐标: (120, 80)')
    expect(text).toContain('## 附加上下文')
    expect(text).toContain('整体风格偏暗，统一为品牌色')
  })

  it('keeps messages within the size cap by summarizing overflow annotations', () => {
    const annotations = Array.from({ length: 30 }, (_, i) => makeAnnotation({
      id: `a${i}`,
      feedback: `长反馈内容 ${i} —— ${'x'.repeat(500)}`,
    }))
    const text = formatAnnotationMessage(annotations, 'http://localhost:5173')
    expect(text.length).toBeLessThanOrEqual(MAX_ANNOTATION_MESSAGE_CHARS)
    expect(text).toContain('另有')
  })

  it('hard-truncates a single oversized annotation while keeping the requirements tail', () => {
    const huge = makeAnnotation({ feedback: 'y'.repeat(MAX_ANNOTATION_MESSAGE_CHARS + 100) })
    const text = formatAnnotationMessage([huge], 'http://localhost:5173')
    expect(text.length).toBeLessThanOrEqual(MAX_ANNOTATION_MESSAGE_CHARS)
    expect(text).toContain('## 要求')
    expect(text).toContain('browser_verify')
  })
})
