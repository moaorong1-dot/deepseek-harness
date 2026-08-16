/**
 * 画中画域事件 invariant：校验 pip/* 事件形状（DSH 规范每包必有）。
 * @module @deepseek-ai/dsh-pip-browser/invariant
 */

import type { Context } from '@deepseek-ai/cordis'
import type { Session, SessionEvent } from '@deepseek-ai/dsh-session'
import type { InvariantFailure, InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-pip-browser'
const STATES = new Set(['pending-enrich', 'ready', 'sent'])
const MAX_FEEDBACK = 2000
const MAX_STYLE_KEYS = 20
const MAX_ELEMENT_PATH = 500
const MAX_DIFF_REGIONS = 50
const MAX_ASSERTIONS = 20
const MAX_URL = 2000

/** Cordis companion plugin name. */
export const name = 'pip-browser-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/** 校验标注快照。 */
function validateAnnotation(value: unknown, fail: InvariantFailure): void {
  if (typeof value !== 'object' || value === null) fail('pip/annotation must be an object')
  const record = value as Record<string, unknown>
  if (typeof record['id'] !== 'string' || record['id'].length === 0) fail('pip/annotation id must be non-empty')
  if (typeof record['pageUrl'] !== 'string' || record['pageUrl'].length === 0
    || record['pageUrl'].length > MAX_URL) {
    fail(`pip/annotation pageUrl must be 1-${MAX_URL} characters`)
  }
  const element = record['element']
  const coordinates = record['coordinates']
  if (element === undefined && coordinates === undefined) {
    fail('pip/annotation must carry element or coordinates')
  }
  if (element !== undefined) {
    if (typeof element !== 'object' || element === null) fail('pip/annotation element must be an object')
    const el = element as Record<string, unknown>
    if (typeof el['selector'] !== 'string' || el['selector'].length === 0) fail('pip/annotation selector must be non-empty')
    if (typeof el['elementPath'] !== 'string' || el['elementPath'].length === 0
      || el['elementPath'].length > MAX_ELEMENT_PATH) {
      fail(`pip/annotation elementPath must be 1-${MAX_ELEMENT_PATH} characters`)
    }
    const styles = el['computedStyles']
    if (styles !== undefined) {
      if (typeof styles !== 'object' || styles === null
        || Object.keys(styles).length > MAX_STYLE_KEYS) {
        fail(`pip/annotation computedStyles must have at most ${MAX_STYLE_KEYS} keys`)
      }
    }
  }
  if (coordinates !== undefined) {
    if (typeof coordinates !== 'object' || coordinates === null) fail('pip/annotation coordinates must be an object')
    const c = coordinates as Record<string, unknown>
    if (!Number.isSafeInteger(c['x']) || (c['x'] as number) < 0
      || !Number.isSafeInteger(c['y']) || (c['y'] as number) < 0) {
      fail('pip/annotation coordinates must be non-negative integers')
    }
  }
  const feedback = record['feedback']
  if (feedback !== undefined) {
    if (typeof feedback !== 'string' || feedback.length > MAX_FEEDBACK) {
      fail(`pip/annotation feedback must be at most ${MAX_FEEDBACK} characters`)
    }
  }
  if (typeof record['state'] !== 'string' || !STATES.has(record['state'])) {
    fail('pip/annotation state must be pending-enrich, ready, or sent')
  }
  if (!Number.isSafeInteger(record['createdAt'])) fail('pip/annotation createdAt must be an integer')
}

/** 校验面板状态。 */
function validatePanel(value: unknown, fail: InvariantFailure): void {
  if (typeof value !== 'object' || value === null) fail('pip/panel must be an object')
  const record = value as Record<string, unknown>
  if (typeof record['active'] !== 'boolean') fail('pip/panel active must be a boolean')
  const url = record['url']
  if (url !== undefined) {
    if (typeof url !== 'string' || url.length === 0 || url.length > MAX_URL) {
      fail(`pip/panel url must be 1-${MAX_URL} characters`)
    }
  }
  if (record['annotate'] !== undefined && typeof record['annotate'] !== 'boolean') {
    fail('pip/panel annotate must be a boolean when present')
  }
}

/** 校验删除 tombstone。 */
function validateClear(value: unknown, fail: InvariantFailure): void {
  if (typeof value !== 'object' || value === null) fail('pip/annotation-clear must be an object')
  const record = value as Record<string, unknown>
  if (typeof record['annotationId'] !== 'string' || record['annotationId'].length === 0) {
    fail('pip/annotation-clear annotationId must be non-empty')
  }
  if (!Number.isSafeInteger(record['clearedAt'])) fail('pip/annotation-clear clearedAt must be an integer')
}

/** 校验验证结果。 */
function validateVerify(value: unknown, fail: InvariantFailure): void {
  if (typeof value !== 'object' || value === null) fail('pip/verify must be an object')
  const record = value as Record<string, unknown>
  if (typeof record['ok'] !== 'boolean') fail('pip/verify ok must be a boolean')
  if (typeof record['pageUrl'] !== 'string' || record['pageUrl'].length === 0
    || record['pageUrl'].length > MAX_URL) {
    fail(`pip/verify pageUrl must be 1-${MAX_URL} characters`)
  }
  const evidence = record['evidence']
  if (typeof evidence !== 'object' || evidence === null) fail('pip/verify evidence must be an object')
  const assertions = (evidence as Record<string, unknown>)['assertions']
  if (!Array.isArray(assertions) || assertions.length > MAX_ASSERTIONS) {
    fail(`pip/verify assertions must be an array of at most ${MAX_ASSERTIONS}`)
  }
  for (const assertion of assertions) {
    if (typeof assertion !== 'object' || assertion === null) fail('pip/verify assertions must be objects')
    const a = assertion as Record<string, unknown>
    if (typeof a['name'] !== 'string' || a['name'].length === 0) fail('pip/verify assertion name must be non-empty')
    if (typeof a['ok'] !== 'boolean') fail('pip/verify assertion ok must be a boolean')
  }
  const diffRegions = (evidence as Record<string, unknown>)['diffRegions']
  if (diffRegions !== undefined) {
    if (!Array.isArray(diffRegions) || diffRegions.length > MAX_DIFF_REGIONS) {
      fail(`pip/verify diffRegions must be an array of at most ${MAX_DIFF_REGIONS}`)
    }
    for (const region of diffRegions) {
      if (typeof region !== 'object' || region === null) fail('pip/verify diffRegions must be objects')
      const r = region as Record<string, unknown>
      for (const key of ['x', 'y', 'w', 'h']) {
        if (!Number.isSafeInteger(r[key]) || (r[key] as number) < 0) {
          fail(`pip/verify diffRegions ${key} must be a non-negative integer`)
        }
      }
    }
  }
}

/** 校验包自有事件字段并忽略无关事件。 */
function validateEvent(event: SessionEvent, fail: InvariantFailure): void {
  if (event.type === 'pip/panel') validatePanel(event.data, fail)
  else if (event.type === 'pip/annotation') validateAnnotation(event.data, fail)
  else if (event.type === 'pip/annotation-clear') validateClear(event.data, fail)
  else if (event.type === 'pip/verify') validateVerify(event.data, fail)
}

/* jscpd:ignore-start -- package companions share replay and dispatch plumbing */
/** 为已加载与新追加的 pip 事件安装校验。 */
const install: InvariantInstaller = Object.assign((ctx: Context, fail: InvariantFailure) => {
  for (const session of ctx.sessions.list()) {
    for (const event of session.events) validateEvent(event, fail)
  }
  ctx.on('internal/dispatch', (_mode, eventName, args) => {
    if (eventName !== 'session/event') return
    const event = (args as [Session, SessionEvent])[1]
    validateEvent(event, fail)
  }, { global: true })
}, { inject: ['sessions'] })
/* jscpd:ignore-end */

/**
 * 注册画中画事件 invariant 伴生插件。
 * @param ctx - Cordis context 携带 invariant 服务。
 * @returns 安装成功后的注册 disposer。
 */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
