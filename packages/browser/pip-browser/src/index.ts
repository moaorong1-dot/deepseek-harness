/**
 * 画中画域入口：`ctx.plugin(PipBrowserService)` + `/pip` 命令 + `pip` 投影单元。
 * 投影单元仅当投影注册表被组合时激活（headless 组合不受影响）。
 * @module @deepseek-ai/dsh-pip-browser
 */

import type { Context } from '@deepseek-ai/cordis'
import { z as zod } from 'zod'
import type { ZodType } from 'zod'
import type { CommandInvocation, CommandResult } from '@deepseek-ai/dsh-commands'
// Type-only: resolves ctx.sessionProjections for the optional unit child.
import type {} from '@deepseek-ai/dsh-session-projection'
import { applyPipProjection, emptyPipProjection } from './projection.ts'
import { PipBrowserService, commandError } from './service.ts'
import type { Config } from './service.ts'
import type { PipProjection } from './types.ts'

// The pure payload outlet (./types.ts, ONE home of the `pip` projection-key
// declaration) re-exported onto the package root keeps the module edge in
// the emitted index.d.ts, so aggregate programs consuming the declarations
// still receive the SessionProjectionMap merge.
export type * from './types.ts'
export { PipError } from './error.ts'
export type { PipErrorCode } from './error.ts'
export { MAX_ANNOTATION_MESSAGE_CHARS, formatAnnotationMessage } from './format.ts'
export { MAX_PROJECTION_ANNOTATIONS, applyPipProjection, emptyPipProjection } from './projection.ts'
export { PipBrowserService } from './service.ts'
export type { Config, ResolvedConfig } from './service.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    pip: PipBrowserService
  }
}

/** Plugin identity for the Loader. */
export const name = 'pip-browser'
/** Required services: agents (Remote 解析) + commands (/pip 命令)。 */
export const inject = ['agents', 'commands']

/** Wire payload schema of the `pip` projection. */
const pipProjectionSchema: ZodType<PipProjection> = zod.object({
  active: zod.boolean(),
  url: zod.string().max(2000).optional(),
  annotate: zod.boolean(),
  annotations: zod.record(zod.string(), zod.unknown()),
  lastVerify: zod.object({ ok: zod.boolean(), at: zod.number() }).optional(),
}) as ZodType<PipProjection>

/** 执行一条 /pip 命令，域错误转成命令错误结果。 */
function executePipCommand(service: PipBrowserService, invocation: CommandInvocation): CommandResult {
  try {
    return service.runCommand(invocation.agent, invocation.rawInput)
  } catch (error: unknown) {
    return commandError(error)
  }
}

/**
 * 组合画中画域：Remote 服务、命令、投影单元。
 * @param ctx - host 上下文。
 * @param config - pip 域部署配置。
 */
export async function apply(ctx: Context, config: Config = {}): Promise<void> {
  // cordis 的 plugin() 对 class 插件推断 Fiber；类声明的 inject 已保证依赖，
  // await 完成挂载后实例即 PipBrowserService。
  const service = await ctx.plugin(PipBrowserService, config) as unknown as PipBrowserService

  // The `pip` projection unit: last-wins fold of pip/* events serving clients
  // the whole panel + annotation map. Activates only with a projection registry.
  ctx.inject(['sessionProjections'], (projectionCtx) => {
    projectionCtx.sessionProjections.register<'pip', PipProjection>({
      key: 'pip',
      schema: pipProjectionSchema,
      init: emptyPipProjection,
      apply: applyPipProjection,
      view: state => state,
      stateVersion: 2,
    })
  })

  ctx.commands.register({
    name: 'pip',
    description: 'Control the picture-in-picture browser',
    input: { hint: '[open <url>|close|annotate on|off|status]' },
    handler: invocation => executePipCommand(service, invocation),
  })
}
