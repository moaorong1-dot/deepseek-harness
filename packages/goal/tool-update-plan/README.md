# @deepseek-ai/dsh-tool-update-plan

Execution-phase checklist maintenance: the `update_plan` tool writes the whole checklist as a `plan/progress` snapshot on the calling agent's session (whole-value replacement, last-wins), and UIs render it through the `plan-progress` projection unit. Plan mode is a planning collaboration state, not a checklist — calling this tool while plan mode is active is rejected, matching the Codex protocol.

## Tool

- `update_plan(plan: [{step, status: pending|in_progress|completed}], explanation?)`:
  - Each call sends the ENTIRE checklist, replacing the previous one (no partial updates);
  - At most one step may be `in_progress`;
  - `step` must be non-empty and unique;
  - Calls while plan mode (`plan/mode` active) are rejected;
  - Returns the accepted checklist and status counts (pending/inProgress/completed).

## Session event

`plan/progress` carries the complete snapshot (`plan` + optional `explanation` + `updatedAt`), folded last-wins into the `plan-progress` projection; before any event the projection is `null`.

## Model Experience

### System prompt

#### What the model sees

Tool registration adds no prompt section; the description documents "whole replacement, single in_progress, unavailable in plan mode".

#### Token impact

Each call adds the argument and result tokens.

#### KV cache impact

None beyond the fixed tool schema.

## Known Limitations and Deferred Work

- The checklist is flat: no dependency edges or subtask hierarchy;
- The plan-mode rejection depends on `ctx.planMode` composition; assemblies without plan-mode degrade to always-available (`foldPlanMode` is always false).
