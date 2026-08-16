/**
 * 标注包装页（srcdoc）生成器：产出含 overlay 脚本 + 目标 URL 子 iframe 的 HTML 字符串。
 * 包装页与 DSH 同源（srcdoc 继承父源，v1 不加 sandbox——见开发文档 §5.3 信任模型），
 * overlay 经 parent.postMessage(msg, dshOrigin) 上报；跨源态 overlay 为透明遮罩层捕获坐标。
 * @module @deepseek-ai/dsh-client-ui-pip/inject
 */

/** 消息来源标记（父页监听 postMessage 时校验）。 */
export const PIP_MESSAGE_SOURCE = 'dsh-pip-annotation'

/** 上报消息的 payload 类型（overlay → 父页）。 */
export interface PipOverlayMessage {
  readonly source: typeof PIP_MESSAGE_SOURCE
  /** 采集到的标注数据（同源态完整；跨源态仅坐标 + 反馈）。 */
  readonly annotation: {
    readonly selector?: string
    readonly elementPath?: string
    readonly cssClasses?: string
    readonly reactComponents?: string
    readonly computedStyles?: Record<string, string>
    readonly coordinates?: { x: number; y: number }
    readonly feedback?: string
  }
}

/**
 * 生成标注包装页的 HTML（srcdoc 内容）。
 * @param opts.source - 消息来源标记（PIP_MESSAGE_SOURCE）。
 * @param opts.dshOrigin - DSH 精确 origin（运行时注入）——postMessage targetOrigin。
 * @param opts.targetUrl - 子 iframe 目标 URL（loopback 校验后）。
 * @param opts.collectScript - 同源态页内采集脚本（IIFE 字符串，可选——跨源态走遮罩层）。
 * @returns srcdoc 包装页 HTML 字符串。
 */
export function buildAnnotationWrapper(opts: {
  source: string
  dshOrigin: string
  targetUrl: string
  collectScript?: string
}): string {
  const { source, dshOrigin, targetUrl, collectScript } = opts
  const overlay = collectScript ?? buildCrossOriginOverlay(source, dshOrigin)
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>DSH PiP 标注</title>
  <style>
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; }
    #pip-target { width: 100%; height: 100%; border: none; display: block; }
    #pip-overlay {
      position: fixed; inset: 0; cursor: crosshair; display: none;
      background: rgba(251, 191, 36, 0.08); z-index: 9999;
    }
    #pip-overlay.active { display: block; }
    #pip-hint {
      position: fixed; top: 8px; left: 50%; transform: translateX(-50%);
      background: rgba(0,0,0,.75); color: #fff; border-radius: 999px;
      padding: 4px 12px; font: 12px/20px sans-serif; z-index: 10000; display: none;
    }
    #pip-hint.active { display: block; }
  </style>
</head>
<body>
  <iframe id="pip-target" src="${targetUrl}" title="目标页面"></iframe>
  <div id="pip-overlay" aria-hidden="true"></div>
  <div id="pip-hint">点击页面元素以标注（Esc 退出标注模式）</div>
  <script>
    ${overlay}
  </script>
</body>
</html>`
}

/**
 * 脚本内嵌字符串转义：JSON.stringify 不转义 `</script>`，需手动替换
 * （origin/source 来自运行时注入，防 srcdoc 内容被意外闭合 script 标签）。
 * @param value - 待内嵌的字符串。
 * @returns 安全的 JS 字符串字面量内容。
 */
function embedString(value: string): string {
  return JSON.stringify(value).replaceAll('</', '<\\/')
}

/**
 * 生成跨源态遮罩层脚本（透明层覆盖子 iframe，捕获坐标换算后 postMessage 上报）。
 * @param source - 消息来源标记。
 * @param dshOrigin - DSH 精确 origin。
 * @returns IIFE 脚本字符串。
 */
export function buildCrossOriginOverlay(source: string, dshOrigin: string): string {
  return `
(function () {
  const SOURCE = ${embedString(source)};
  const DSH_ORIGIN = ${embedString(dshOrigin)};
  const overlay = document.getElementById('pip-overlay');
  const hint = document.getElementById('pip-hint');
  const target = document.getElementById('pip-target');
  const state = { active: false, feedback: '' };

  function activate(feedback) {
    state.active = true;
    state.feedback = feedback || '';
    overlay.classList.add('active');
    hint.classList.add('active');
  }
  function deactivate() {
    state.active = false;
    overlay.classList.remove('active');
    hint.classList.remove('active');
  }

  overlay.addEventListener('click', function (event) {
    if (!state.active) return;
    // 包装页坐标 → 子 iframe 内容坐标（1:1 近似，v1 假设无缩放）
    const rect = target.getBoundingClientRect();
    const x = Math.max(0, Math.round(event.clientX - rect.left));
    const y = Math.max(0, Math.round(event.clientY - rect.top));
    parent.postMessage({
      source: SOURCE,
      annotation: { coordinates: { x, y }, feedback: state.feedback },
    }, DSH_ORIGIN);
    deactivate();
  });

  window.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') deactivate();
  });

  // 父页控制：postMessage 通道接收 activate/deactivate 指令
  window.addEventListener('message', function (event) {
    if (event.origin !== DSH_ORIGIN) return;
    const message = event.data;
    if (message && message.source === SOURCE && message.command === 'activate') {
      activate(message.feedback);
    } else if (message && message.source === SOURCE && message.command === 'deactivate') {
      deactivate();
    }
  });
})();`
}

/**
 * 生成同源态页内采集脚本（页面与 DSH 同源时注入目标页，直接读 DOM 采集完整元素信息）。
 * @param source - 消息来源标记。
 * @param dshOrigin - DSH 精确 origin。
 * @returns IIFE 脚本字符串。
 */
export function buildSameOriginCollector(source: string, dshOrigin: string): string {
  return `
(function () {
  const SOURCE = ${embedString(source)};
  const DSH_ORIGIN = ${embedString(dshOrigin)};
  const state = { active: false, feedback: '', highlight: null };

  function stableId(el) {
    const t = el.getAttribute('data-testid');
    if (t) return '[data-testid="' + t + '"]';
    return el.id ? '#' + el.id : undefined;
  }
  function classPath(el) {
    const classes = Array.from(el.classList).filter(Boolean);
    if (!classes.length) return undefined;
    return el.tagName.toLowerCase() + '.' + classes.slice(0, 3).join('.');
  }
  function cssPath(el) {
    return stableId(el) || classPath(el) || el.tagName.toLowerCase();
  }
  function domPath(el) {
    const parts = [];
    let cur = el, depth = 0;
    while (cur && cur !== document.body && depth < 8) {
      const parent = cur.parentElement;
      const index = parent ? Array.from(parent.children).indexOf(cur) + 1 : 1;
      parts.unshift(cur.tagName.toLowerCase() + ':nth-child(' + index + ')');
      cur = parent; depth++;
    }
    parts.unshift('body');
    return parts.join(' > ');
  }
  function collect(el) {
    return {
      selector: cssPath(el),
      elementPath: domPath(el),
      cssClasses: el.className && typeof el.className === 'string' && el.className !== ''
        ? el.className : undefined,
      computedStyles: {},
      feedback: state.feedback || undefined,
    };
  }

  function onMouseOver(event) {
    if (!state.active) return;
    if (state.highlight) state.highlight.style.outline = '';
    state.highlight = event.target;
    event.target.style.outline = '2px solid #fbbf24';
  }
  function onClick(event) {
    if (!state.active) return;
    event.preventDefault();
    event.stopPropagation();
    const info = collect(event.target);
    parent.postMessage({ source: SOURCE, annotation: info }, DSH_ORIGIN);
    if (state.highlight) state.highlight.style.outline = '';
    state.active = false;
  }

  document.addEventListener('mouseover', onMouseOver, true);
  document.addEventListener('click', onClick, true);
  window.addEventListener('message', function (event) {
    if (event.origin !== DSH_ORIGIN) return;
    const m = event.data;
    if (m && m.source === SOURCE && m.command === 'activate') { state.active = true; state.feedback = m.feedback; }
    if (m && m.source === SOURCE && m.command === 'deactivate') { state.active = false; if (state.highlight) state.highlight.style.outline = ''; }
  });
})();`
}
