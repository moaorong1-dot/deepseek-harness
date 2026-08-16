/**
 * Browser-verify orchestration payload types, shared by the tool consumer
 * (`@deepseek-ai/dsh-tool-browser`) and the pip domain (`pip.verify` Remote).
 * Lives on the Service Definition package so the seam's consumers stay free
 * of cross-consumer project references.
 * @module @deepseek-ai/dsh-browser/verify
 */

import type { ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'
import type { JsonValue } from '@deepseek-ai/dsh-session/types'

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /**
     * 一次验证结果（截图引用 + 断言 + diff）。声明在浏览器 seam 包：
     * tool-browser（唯一执行实现）与 pip-browser（投影折叠）都消费它，
     * 且两个消费方都单向依赖本包。
     */
    'pip/verify': PipVerifyResult
  }
}

/** 验证编排请求（browser_verify 工具与 pip.verify Remote 共用）。 */
export interface BrowserVerifyRequest {
  /** 初始导航目标。 */
  readonly url: string
  /** ≤ 20 条；eval 步骤受 eval 脚本过滤器约束。args 为 JSON 可序列化值。 */
  readonly steps?: readonly {
    readonly action: 'navigate' | 'click' | 'type' | 'wait' | 'scroll' | 'eval'
    readonly args: Record<string, JsonValue>
  }[]
  /** ≤ 20 条断言。 */
  readonly asserts?: readonly {
    readonly kind: 'screenshot' | 'dom' | 'aria' | 'text' | 'element'
    readonly selector?: string
    readonly expected?: string
    readonly baselineRef?: string
  }[]
  /** attachment id；省略时取同会话最近一张 pip/verify 的 screenshotRef。 */
  readonly diffBaseline?: string
}

/** 一次验证结果（写 `pip/verify` 事件的载荷）。 */
export interface PipVerifyResult {
  readonly id: string
  readonly pageUrl: string
  readonly ok: boolean
  readonly evidence: {
    readonly screenshotRef?: ImageAttachmentRef
    /** 像素 diff 图（vision 工具可用时）。 */
    readonly diffRef?: ImageAttachmentRef
    /** 像素 diff 区域列表（只存坐标，不存像素数据）。 */
    readonly diffRegions?: { x: number; y: number; w: number; h: number }[]
    readonly assertions: { name: string; ok: boolean; detail?: string }[]
  }
  readonly createdAt: number
}
