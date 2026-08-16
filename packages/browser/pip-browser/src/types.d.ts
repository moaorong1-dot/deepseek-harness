/**
 * 画中画域纯类型：`pip` 投影键声明 + 事件载荷类型，free of host-side 依赖。
 * @module @deepseek-ai/dsh-pip-browser/types
 */
import type { ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'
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
  readonly coordinates?: {
    x: number
    y: number
  }
  /** 元素区域截图引用（补拍成功后写入）。 */
  readonly screenshotRef?: ImageAttachmentRef
  /** 用户附言（可省略——只点元素不写备注也是合法标注）。 */
  readonly feedback?: string
  /** 采集状态机。 */
  readonly state: PipAnnotationState
  readonly createdAt: number
}
/** 一次验证结果（browser_verify 编排产物）。 */
export interface PipVerifyResult {
  readonly id: string
  readonly pageUrl: string
  readonly ok: boolean
  readonly evidence: {
    readonly screenshotRef?: ImageAttachmentRef
    readonly diffRef?: ImageAttachmentRef
    readonly diffRegions?: {
      x: number
      y: number
      w: number
      h: number
    }[]
    readonly assertions: {
      name: string
      ok: boolean
      detail?: string
    }[]
  }
  readonly createdAt: number
}
/** 面板状态投影（client 经 useProjection('pip') 读取）。 */
export interface PipProjection {
  readonly active: boolean
  readonly url?: string
  readonly annotate: boolean
  /** 按 id last-wins 的标注快照（最近 ≤ 50 条）。 */
  readonly annotations: Record<string, PipAnnotationSnapshot>
  readonly lastVerify?: {
    ok: boolean
    at: number
  }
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
  readonly coordinates?: {
    x: number
    y: number
  }
  readonly feedback?: string
}
/** client → host 跨源补采请求。 */
export interface EnrichAnnotationRequest {
  readonly annotationId: string
  /** 补采定位：坐标（跨源态默认）或 selector。 */
  readonly target: {
    selector?: string
    x?: number
    y?: number
  }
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
/** browser_verify 编排请求（tool-browser 工具 schema 与 pip.verify Remote 共用）。 */
export interface BrowserVerifyRequest {
  readonly url: string
  /** ≤ 20 条；eval 步骤受同一只读策略约束。 */
  readonly steps?: readonly {
    readonly action: 'navigate' | 'click' | 'type' | 'wait' | 'scroll' | 'eval'
    readonly args: Record<string, unknown>
  }[]
  /** ≤ 20 条。 */
  readonly asserts?: readonly {
    readonly kind: 'screenshot' | 'dom' | 'aria' | 'text' | 'element'
    readonly selector?: string
    readonly expected?: string
    readonly baselineRef?: string
  }[]
  /** attachment ref；省略时取同会话最近一张 pip/verify 的 screenshotRef。 */
  readonly diffBaseline?: string
}
declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /** 画中画面板状态（last-wins）：开关 + 目标 URL + 标注模式。 */
    'pip/panel': {
      active: boolean
      url?: string
      annotate?: boolean
    }
    /** 标注完整快照（同 id 多次发，按 id last-wins）。 */
    'pip/annotation': PipAnnotationSnapshot
    /** 标注删除 tombstone（对齐 goal clear；已发送标注不可撤回）。 */
    'pip/annotation-clear': {
      annotationId: string
      clearedAt: number
    }
    /** 一次验证结果（截图引用 + 断言 + diff）。 */
    'pip/verify': PipVerifyResult
  }
}
declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    /** 画中画面板与标注列表（client 驱动面板 UI 的唯一数据源）。 */
    pip: PipProjection
  }
}
//# sourceMappingURL=types.d.ts.map
