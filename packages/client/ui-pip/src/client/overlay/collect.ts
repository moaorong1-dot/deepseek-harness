/**
 * 标注元素信息采集（纯 DOM 函数，jsdom 可单测）。
 * 仅同源态使用；跨源态走遮罩层 + 坐标 + headless 补采（见开发文档 §3.5）。
 * @module @deepseek-ai/dsh-client-ui-pip/collect
 */

import type { PipAnnotationSnapshot } from '@deepseek-ai/dsh-pip-browser/types'

/** 关键样式快照键（≤ 20 键上限的子集）。 */
const STYLE_KEYS = [
  'display',
  'position',
  'color',
  'fontSize',
  'margin',
  'padding',
  'background',
  'border',
] as const

/** 提取元素 ID（优先 data-testid，其次 id）。 */
function stableId(el: Element): string | undefined {
  const testId = el.getAttribute('data-testid')
  if (testId !== null && testId !== '') return `[data-testid="${testId}"]`
  const id = el.id
  return id !== undefined && id !== '' ? `#${id}` : undefined
}

/** 类名路径（截断前 3 个类）。 */
function classPath(el: Element): string | undefined {
  const classes = Array.from(el.classList).filter(Boolean)
  if (classes.length === 0) return undefined
  const tag = el.tagName.toLowerCase()
  return `${tag}.${classes.slice(0, 3).join('.')}`
}

/** nth-child 兜底：tag:nth-child(n)。 */
function nthFallback(el: Element): string {
  const parent = el.parentElement
  if (parent === null) return el.tagName.toLowerCase()
  const index = Array.from(parent.children).indexOf(el) + 1
  return `${el.tagName.toLowerCase()}:nth-child(${index})`
}

/**
 * CSS 选择器：id/data-testid > 类名路径 > nth-child 兜底。
 * @param el - 目标元素。
 * @returns 可用选择器。
 */
export function cssPath(el: Element): string {
  return stableId(el) ?? classPath(el) ?? nthFallback(el)
}

/**
 * 完整 DOM 路径（tag:nth-child 链，向上到 body，≤ 8 层）。
 * @param el - 目标元素。
 * @returns DOM 路径字符串。
 */
export function domPath(el: Element): string {
  const parts: string[] = []
  let current: Element | null = el
  let depth = 0
  while (current !== null && current !== document.body && depth < 8) {
    const parent: Element | null = current.parentElement
    const index = parent === null ? 1 : Array.from(parent.children).indexOf(current) + 1
    parts.unshift(`${current.tagName.toLowerCase()}:nth-child(${index})`)
    current = parent
    depth += 1
  }
  parts.unshift('body')
  return parts.join(' > ')
}

/**
 * React 组件路径探测（`__reactFiber$` / `__reactInternalInstance$`），尽力而为。
 * @param el - 目标元素。
 * @returns 组件路径，或 undefined（非 React / 生产构建）。
 */
export function extractReactComponents(el: Element): string | undefined {
  const fiber = (el as unknown as Record<string, unknown>)
  const keys = Object.keys(fiber).filter(key => key.startsWith('__reactFiber$'))
  if (keys.length === 0) return undefined
  const names: string[] = []
  let node: unknown = fiber[keys[0] as string]
  let depth = 0
  while (node !== null && node !== undefined && depth < 8) {
    const record = node as Record<string, unknown>
    const type = record['type']
    if (typeof type === 'string') names.unshift(type)
    else if (typeof type === 'function' && type.name !== '') names.unshift(type.name)
    node = record['return']
    depth += 1
  }
  return names.length > 0 ? names.join(' > ') : undefined
}

/**
 * 关键样式快照（display/position/color/fontSize/margin/padding/background/border）。
 * @param el - 目标元素。
 * @returns 计算样式键值对（空对象当样式不可读）。
 */
export function snapshotStyles(el: Element): Record<string, string> {
  const style = getComputedStyle(el)
  const result: Record<string, string> = {}
  for (const key of STYLE_KEYS) {
    const value = style.getPropertyValue(
      key.replace(/([A-Z])/g, '-$1').toLowerCase(),
    )
    if (value !== '') result[key] = value
  }
  return result
}

/**
 * 采集一个元素的完整标注信息（同源态）。
 * @param el - 目标元素。
 * @param feedback - 用户附言（可省略）。
 * @returns 标注元素信息（element 部分）。
 */
export function collectElementInfo(
  el: Element,
  feedback?: string,
): PipAnnotationSnapshot['element'] & { feedback?: string } {
  const cssClasses = Array.from(el.classList).filter(Boolean).join(' ')
  const reactComponents = extractReactComponents(el)
  const trimmedFeedback = feedback === undefined || feedback.trim() === '' ? undefined : feedback.trim()
  return {
    selector: cssPath(el),
    elementPath: domPath(el),
    ...cssClasses === '' ? {} : { cssClasses },
    ...reactComponents === undefined ? {} : { reactComponents },
    ...trimmedFeedback === undefined ? {} : { feedback: trimmedFeedback },
  }
}
