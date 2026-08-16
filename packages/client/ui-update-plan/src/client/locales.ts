/** `update-plan` namespace dictionaries (the execution checklist card's copy). */

/** Simplified Chinese dictionary (the key-set source of truth). */
export const zh = {
  'title': '执行进度',
  'status.pending': '待开始',
  'status.in_progress': '进行中',
  'status.completed': '已完成',
  'summary': '已完成 {completed}，进行中 {inProgress}，待开始 {pending}',
  'collapse': '收起进度',
  'expand': '展开进度',
} satisfies Record<string, string>

/** The update-plan namespace key union. */
export type UpdatePlanKey = keyof typeof zh

/** English dictionary, checked complete against the zh key set. */
export const en = {
  'title': 'Execution Progress',
  'status.pending': 'Pending',
  'status.in_progress': 'In progress',
  'status.completed': 'Completed',
  'summary': '{completed} completed, {inProgress} in progress, {pending} pending',
  'collapse': 'Collapse progress',
  'expand': 'Expand progress',
} satisfies Record<UpdatePlanKey, string>
