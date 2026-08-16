/**
 * 标注集合 → 结构化建议消息的纯格式化函数（无 host 依赖，可单测）。
 * 输出为注入会话的 markdown 文本（经 `agent.inject` 投递，见 dsh-pip-browser 主入口）。
 * @module @deepseek-ai/dsh-pip-browser/format
 */

import type { PipAnnotationSnapshot } from './types.ts'

/** 注入消息的总字符上限（对齐 tool-result-pruner 的 8K）。 */
export const MAX_ANNOTATION_MESSAGE_CHARS = 8000

/** 单条标注渲染为 markdown 条目。 */
function renderAnnotation(annotation: PipAnnotationSnapshot): string {
  const lines: string[] = []
  const element = annotation.element
  if (element !== undefined) {
    lines.push(`  Selector: ${element.selector}`)
    lines.push(`  DOM 路径: ${element.elementPath}`)
    if (element.cssClasses !== undefined) lines.push(`  CSS 类: ${element.cssClasses}`)
    if (element.reactComponents !== undefined) lines.push(`  React 组件: ${element.reactComponents}`)
    if (element.selectedText !== undefined) lines.push(`  选中文本: "${element.selectedText}"`)
    if (element.computedStyles !== undefined && Object.keys(element.computedStyles).length > 0) {
      lines.push(`  关键样式: ${JSON.stringify(element.computedStyles)}`)
    }
  }
  if (annotation.coordinates !== undefined) {
    lines.push(`  坐标: (${annotation.coordinates.x}, ${annotation.coordinates.y})`)
  }
  const feedback = annotation.feedback
  if (feedback !== undefined && feedback.trim() !== '') {
    lines.push(`  反馈: ${feedback.trim()}`)
  }
  return lines.join('\n')
}

/** 组装标注区块（含页面 URL 与附加上下文）。 */
function buildMessage(
  annotations: readonly PipAnnotationSnapshot[],
  pageUrl: string,
  additionalContext?: string,
): string {
  const items = annotations.map((annotation, index) =>
    `- 标注 ${index + 1}:\n${renderAnnotation(annotation)}`).join('\n')
  const contextSection = additionalContext !== undefined && additionalContext.trim() !== ''
    ? `\n## 附加上下文\n\n${additionalContext.trim()}\n`
    : ''
  return `【画中画标注】页面: ${pageUrl}\n${contextSection}\n## 标注\n${items}\n\n## 要求\n1. 用 Selector/组件路径定位源码\n2. 实现修改\n3. 用 browser_verify 验证（截图 + 像素 diff）`
}

/**
 * 将标注集合渲染为注入会话的结构化建议文本。
 * 超过 {@link MAX_ANNOTATION_MESSAGE_CHARS} 时截断：前 N 条完整 + 其余摘要。
 * @param annotations - 待注入的标注（state='ready'）。
 * @param pageUrl - 标注所在页面 URL。
 * @param additionalContext - 可选附加上下文（批量发送对话框输入）。
 * @returns 注入 agent 的完整消息文本。
 */
export function formatAnnotationMessage(
  annotations: readonly PipAnnotationSnapshot[],
  pageUrl: string,
  additionalContext?: string,
): string {
  const full = buildMessage(annotations, pageUrl, additionalContext)
  if (full.length <= MAX_ANNOTATION_MESSAGE_CHARS) return full
  // 逐步减少完整标注，直到消息达标（至少保留 1 条完整）。
  for (let count = annotations.length - 1; count >= 1; count -= 1) {
    const rest = annotations.length - count
    const truncated = buildMessage(
      annotations.slice(0, count),
      pageUrl,
      `${additionalContext !== undefined && additionalContext.trim() !== ''
        ? `${additionalContext.trim()}\n` : ''}另有 ${rest} 条标注（见 pip 投影/事件）`,
    )
    if (truncated.length <= MAX_ANNOTATION_MESSAGE_CHARS) return truncated
  }
  // 极端情况：单条也超限 → 硬截断（保留末尾要求段）。
  const single = buildMessage(annotations.slice(0, 1), pageUrl, additionalContext)
  const tail = '\n\n## 要求\n1. 用 Selector/组件路径定位源码\n2. 实现修改\n3. 用 browser_verify 验证（截图 + 像素 diff）'
  return single.slice(0, MAX_ANNOTATION_MESSAGE_CHARS - tail.length) + tail
}
