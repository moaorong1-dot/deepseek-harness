# @deepseek-ai/dsh-client-ui-update-plan

[English](README.md) | 中文

执行清单界面插件（浏览器端）：`ProgressCard` 条带是 `conversation.input.dock` composer 上下文堆栈中的第三张卡片（order 15，位于 GoalBar 之后）。活值经 `useProjection('plan-progress')` 到达——host 计算的全量值由历史尾页播种、由 `session/projection` 帧更新——因此本插件不持有领域 store、不设刷新链、不挂事件监听。卡片只读：清单的写入由模型的 `update_plan` 工具负责。加载中、无清单和空清单一律不渲染；有清单时显示紧凑摘要（标题 + 状态计数），可展开为完整清单（pending/in_progress/completed 分别以 ○/◐/● 标记）。

## 模型体验

间接影响：卡片只读取 `plan-progress` 投影，不向模型注入任何提示词内容，也不产生会话事件。

#### Token 影响

无（纯 UI 展示）。

#### KV Cache 影响

无。

## 已知限制与暂缓事项

- 只读展示：编辑/添加步骤仍需模型调用 `update_plan`；
- 清单为扁平列表，无依赖关系/子任务层级（与领域形状一致）。
