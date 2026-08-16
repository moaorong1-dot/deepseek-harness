# Agent Note：画中画浏览器——验证类型搬移、root 范围投影桥接与 typert 点号 key 循环

Status: implemented

[English](2026-08-16-pip-browser-verify-type-relocation.md) | 中文

> 范围：让画中画浏览器功能在 Harness 的 composite 项目引用纪律下编译通过的三项跨包决策：`browser_verify` 载荷类型放在哪、root 范围 `shell.overlay` 条目如何读会话绑定的投影、typert 点号 Remote 别名如何调用。另记录本功能暴露的一个 clean-build 张力。

## 问题

画中画域（`@deepseek-ai/dsh-pip-browser`）与工具消费方（`@deepseek-ai/dsh-tool-browser`）都需要 `browser_verify` 的执行结果与请求类型。域拥有 `pip/verify` 会话事件与 `pip.verify` Remote；消费方拥有 `browser_verify` 模型工具与唯一执行实现（`executeBrowserVerify`）。朴素拆分把请求/结果类型放域包、执行放消费方，但消费方需对域做**纯类型**项目引用，而域需对消费方做**运行时**引用——TypeScript composite 项目图拒绝循环（`TS6202`）。此外，画中画面板注册到 `shell.overlay`（root 范围 list slot），其标准 kit 不含会话绑定的 `useProjection`——面板没有框架通道读当前会话的 `pip` 投影。最后，typert 生成器把 `@Remote('annotations.add')` 别名输出为带点字符串 key，不是合法 JS 标识符。

## 决策

### 验证载荷类型放浏览器 Service Definition 包

`BrowserVerifyRequest` 与 `PipVerifyResult` 声明在 `packages/browser/browser/src/verify.ts`，`pip/verify` 的 `SessionEventMap` augmentation 也声明在此。消费方（`dsh-tool-browser`）与域（`dsh-pip-browser`）都已引用 Service Definition 包，故类型边在两侧都单向，composite 图无环。域的 `types.ts` re-export 这两个类型供其 client 命名空间；`pip/panel`、`pip/annotation`、`pip/annotation-clear` 事件留在域（pip 专属）。语义契合：验证结果是浏览器 seam 的产物，被两个角色消费，故 seam 拥有它。

Typert 要求 Remote 边界类型从**公开非 root 类型子路径**导出；验证类型因此走 `@deepseek-ai/dsh-browser/verify`（专用导出），所有消费方从该子路径导入，而非 root。

### 切换 observable 把 root 范围桥接到当前会话的 pip face

`createCurrentPipProjectionSource(sessions)`（`ui-pip/src/client/projection-source.ts`）返回一个 `HostObservable<PipProjection | undefined>`，订阅 `sessions.list`（当前会话切换）并切换订阅当前会话的 `projections.faceOf('pip')`。该 source 从条目的 inject `hooks` 腔返回，renderer 绑定为 `usePipProjection`，面板像任何框架 hook 一样读投影。这是 apply 世界的订阅合成（slot 规则只禁止业务组件内的订阅机制）；两个 observable 身份保持稳定（每个 inject 闭包一个 source；`getSnapshot` 在底层 face 实际变化前返回同一引用）。

### typert 点号别名用方括号访问调用

`@Remote('annotations.add')` 输出 wire key `'annotations.add'`；生成的 client 命名空间将其类型化为字符串 key 成员，调用方用 `ctx.remote.pip['annotations.add'](sessionId, request)`。无点别名（如 `verify`）是普通属性访问。

## 后果

- 消费方与域共享一条执行路径（`executeBrowserVerify`），无重复验证逻辑（R7-H2）：`browser_verify` 工具与 `pip.verify` Remote 都转发到它；只有该函数写 `pip/verify` 事件。
- 面板保持纯 props 组件：当前会话投影经框架绑定 hook 到达，非手写订阅。
- Remote 边界的跨包类型引用必须用非 root 子路径；未来 Remote 方法的载荷类型若只放 root 导出，会在构建时被 typert 分析器拒绝。

## 备选方案

| 否决 | 一句话理由 |
|---|---|
| 验证类型放域，消费方引用域（纯类型） | composite 项目引用循环（`TS6202`）；paths 直读源码绕过碰 `rootDir`/`TS6307` |
| 验证类型放消费方，域引用消费方（纯类型） | 反向同样循环 |
| inject 回调同步读投影快照 | 违反"渲染读取的可变数据必须经框架 hook 到达" |
| 面板用会话范围 slot | 没有全帧浮层；`shell.overlay` 正是为此的 root 范围加性座位 |

## 记录的 clean-build 张力（非引入，仅暴露）

`npx tsc -b tsconfig.client.json --clean` 在 `api/remotes` client 装配静态导入 pip Remote 贡献后，报 `sessions: SessionStore` 与 `sessions: ISessions` 的 `Context` 合并冲突。触发点是 `api/remotes/src/client/agent-lookup.ts` 既有的 `import type { Session } from '@deepseek-ai/dsh-session'`（主入口，携带 host 侧 `Context.sessions: SessionStore` 声明）；pip import 导致装配在 `--clean` 下完整重编，暴露增量构建隐藏的 host/client sessions 类型分裂。增量 `tsc -b tsconfig.client.json` 与 host aggregate（`tsconfig.host.json`）均绿。结构性修复是把 `agent-lookup.ts` 的 `Session` 改走非 root 子路径或本地类型；这是仓库级改动，超出本功能范围，留待单独清扫。
