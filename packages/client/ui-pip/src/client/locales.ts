/** `pip` namespace dictionaries（画中画面板 + 标注 UI 的文案）。 */

/** Simplified Chinese dictionary (the key-set source of truth). */
export const zh = {
  'frame.title': '画中画浏览器',
  'frame.annotate.title': '画中画浏览器（标注模式）',
  'address.aria': '目标页面地址',
  'address.placeholder': '输入 loopback 页面 URL（如 http://localhost:5173）',
  'refresh': '刷新',
  'annotate.on': '开启标注',
  'annotate.off': '关闭标注',
  'annotate.hint': '点击页面元素以标注',
  'annotations.count': '{n} 条标注',
  'send': '发送给 agent',
  'send.context': '附加上下文（可选）',
  'send.success': '已发送 {n} 条标注',
  'remove': '删除标注',
  'collapse': '收起画中画',
  'expand': '展开画中画',
  'lastVerify.ok': '上次验证通过',
  'lastVerify.fail': '上次验证未通过',
  'sent.badge': '已发送',
  'pending.badge': '待补采',
} satisfies Record<string, string>

/** The pip namespace key union. */
export type PipKey = keyof typeof zh

/** English dictionary, checked complete against the zh key set. */
export const en = {
  'frame.title': 'Picture-in-picture browser',
  'frame.annotate.title': 'Picture-in-picture browser (annotation mode)',
  'address.aria': 'Target page URL',
  'address.placeholder': 'Enter a loopback page URL (e.g. http://localhost:5173)',
  'refresh': 'Refresh',
  'annotate.on': 'Start annotating',
  'annotate.off': 'Stop annotating',
  'annotate.hint': 'Click page elements to annotate',
  'annotations.count': '{n} annotations',
  'send': 'Send to agent',
  'send.context': 'Additional context (optional)',
  'send.success': 'Sent {n} annotations',
  'remove': 'Remove annotation',
  'collapse': 'Collapse PiP',
  'expand': 'Expand PiP',
  'lastVerify.ok': 'Last verification passed',
  'lastVerify.fail': 'Last verification failed',
  'sent.badge': 'Sent',
  'pending.badge': 'Awaiting enrichment',
} satisfies Record<PipKey, string>
