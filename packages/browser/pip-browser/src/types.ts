/**
 * 画中画域纯类型：`pip` 投影键声明 + 事件载荷类型，free of host-side 依赖。
 * @module @deepseek-ai/dsh-pip-browser/types
 */

import type { ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'
// verify 编排载荷的单一来源在 browser 能力包（消费方免于交叉项目引用）。
export type { BrowserVerifyRequest, PipVerifyResult } from '@deepseek-ai/dsh-browser'

/** 标注采集状态机：落事件待补采 → 补采完成 → 已注入会话。 */
export type PipAnnotationState = 'pending-enrich' | 'ready' | 'sent'

/** 一条标注的完整快照（同 id 多次发：add/enrich/send 各一次，按 id last-wins）。 */
export interface PipAnnotationSnapshot {
  /** 标注 id（UUID）。 */
  readonly id: string
  /** 标注所在页面 URL。 */
  readonly pageUrl: string
  /** 页内采集的元素信息（跨源补采前为 undefined）。 */
  readonly element?: {
    readonly selector: string
    readonly elementPath: string
    readonly cssClasses?: string
    readonly reactComponents?: string
    readonly selectedText?: string
    readonly computedStyles?: Record<string, string>
  }
  /** 跨源态坐标（element 与 coordinates 至少其一）。 */
  readonly coordinates?: { x: number; y: number }
  /** 元素区域截图引用（补拍成功后写入）。 */
  readonly screenshotRef?: ImageAttachmentRef
  /** 用户附言（可省略——只点元素不写备注也是合法标注）。 */
  readonly feedback?: string
  /** 采集状态机。 */
  readonly state: PipAnnotationState
  readonly createdAt: number
}

/** 面板状态投影（client 经 useProjection('pip') 读取）。 */
export interface PipProjection {
  readonly active: boolean
  readonly url?: string
  readonly annotate: boolean
  /** 按 id last-wins 的标注快照（最近 ≤ 50 条）。 */
  readonly annotations: Record<string, PipAnnotationSnapshot>
  readonly lastVerify?: { ok: boolean; at: number }
}

/** client → host 标注上报请求：host 规范化后置 state='pending-enrich'。 */
export interface AddAnnotationRequest {
  /** 标注 id（client 生成 UUID）。 */
  readonly id: string
  readonly pageUrl: string
  readonly element?: {
    readonly selector: string
    readonly elementPath: string
    readonly cssClasses?: string
    readonly reactComponents?: string
    readonly selectedText?: string
    readonly computedStyles?: Record<string, string>
  }
  readonly coordinates?: { x: number; y: number }
  readonly feedback?: string
}

/** client → host 跨源补采请求。 */
export interface EnrichAnnotationRequest {
  readonly annotationId: string
  /** 补采定位：坐标（跨源态默认）或 selector。 */
  readonly target: { selector?: string; x?: number; y?: number }
}

/** client → host 删除请求（仅未发送标注可删）。 */
export interface RemoveAnnotationRequest {
  readonly annotationId: string
}

/** client → host 批量发送请求。 */
export interface SendAnnotationsRequest {
  /** 待发送标注 id（不存在的与已 sent 的将被跳过）。 */
  readonly ids: readonly string[]
  readonly additionalContext?: string
}

/** 批量发送结果。 */
export interface SendAnnotationsResult {
  /** 实际发送的标注 id。 */
  readonly sent: readonly string[]
  /** 被跳过的 id 数（不存在或已 sent）。 */
  readonly skipped: number
}

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /** 画中画面板状态（last-wins）：开关 + 目标 URL + 标注模式。 */
    'pip/panel': { active: boolean; url?: string; annotate?: boolean }
    /** 标注完整快照（同 id 多次发，按 id last-wins）。 */
    'pip/annotation': PipAnnotationSnapshot
    /** 标注删除 tombstone（对齐 goal clear；已发送标注不可撤回）。 */
    'pip/annotation-clear': { annotationId: string; clearedAt: number }
    // 'pip/verify' 声明在 @deepseek-ai/dsh-browser（验证 seam 的单一来源）。
  }
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    /** 画中画面板与标注列表（client 驱动面板 UI 的唯一数据源）。 */
    pip: PipProjection
  }
}
