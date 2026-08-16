# @deepseek-ai/dsh-tool-update-plan

[English](README.md) | 中文

执行阶段的计划清单维护：`update_plan` 工具把完整清单作为 `plan/progress` 快照写入会话日志（整体替换、last-wins），UI 通过 `plan-progress` 投影单元渲染。计划模式是协作状态而非清单——计划模式激活时调用该工具会被拒绝（对齐 Codex 协议）。

## 工具

- `update_plan(plan: [{step, status: pending|in_progress|completed}], explanation?)`：
  - 每次调用发送**完整**清单，替换之前的清单（无部分更新）；
  - 同一时刻至多一个 `in_progress`；
  - `step` 必须非空且唯一；
  - 计划模式（`plan/mode` active）下调用返回错误；
  - 成功后返回清单与状态计数（pending/inProgress/completed）。

## 会话事件

`plan/progress` 携带完整快照（`plan` + 可选 `explanation` + `updatedAt`），last-wins 折叠为 `plan-progress` 投影；无事件时投影为 `null`。

## 模型体验

### 系统提示词

#### 模型所见内容

工具注册本身不注入提示词段落；描述字段向模型说明"整体替换 + 单 in_progress + 计划模式下不可用"。

#### Token 影响

每次调用新增参数与结果的 token 成本。

#### KV Cache 影响

无额外影响（工具 schema 固定）。

## 已知限制与暂缓事项

- 清单无依赖关系/子任务层级（扁平列表）；
- 计划模式拒绝依赖 `ctx.planMode` 的组合；未组合 plan-mode 的装配中该检查退化（`foldPlanMode` 恒为 false，工具始终可用）。
