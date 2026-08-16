# @deepseek-ai/dsh-client-ui-update-plan

Execution-checklist surface plugin (browser half): the `ProgressCard` strip is the third card in the `conversation.input.dock` composer context stack (order 15, after GoalBar). Live values arrive through `useProjection('plan-progress')` — the host-computed whole value seeded by the history tail page and updated by `session/projection` frames — so this plugin owns no domain store, no refresh chain, and no event listener. The card is read-only: checklist writes belong to the model's `update_plan` tool. Loading, absent, and empty checklists render nothing; a present checklist shows a compact summary (title + status counts) expandable to the full checklist (pending/in_progress/completed marked ○/◐/●).

## Model Experience

Indirect: the card only reads the `plan-progress` projection and injects no prompt content and no session events.

#### Token impact

None (pure UI presentation).

#### KV cache impact

None.

## Known Limitations and Deferred Work

- Read-only presentation: adding or editing steps still requires the model to call `update_plan`;
- The checklist is flat: no dependency edges or subtask hierarchy (matching the domain shape).
