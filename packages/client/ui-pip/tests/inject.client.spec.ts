// @vitest-environment jsdom
/**
 * inject.ts：标注包装页/采集脚本生成器测试（纯字符串函数）。
 */

import { describe, expect, it } from 'vitest'
import {
  PIP_MESSAGE_SOURCE,
  buildAnnotationWrapper,
  buildCrossOriginOverlay,
  buildSameOriginCollector,
} from '../src/client/overlay/inject.ts'

const DSH_ORIGIN = 'http://localhost:3080'

describe('buildAnnotationWrapper', () => {
  it('embeds the target URL iframe and the overlay markup', () => {
    const html = buildAnnotationWrapper({
      source: PIP_MESSAGE_SOURCE,
      dshOrigin: DSH_ORIGIN,
      targetUrl: 'http://localhost:5173',
    })
    expect(html).toContain('<iframe id="pip-target" src="http://localhost:5173"')
    expect(html).toContain('id="pip-overlay"')
    expect(html).toContain('id="pip-hint"')
    // 默认（无 collectScript）用跨源遮罩层
    expect(html).toContain('parent.postMessage')
  })

  it('uses a provided collect script when given (same-origin mode)', () => {
    const html = buildAnnotationWrapper({
      source: PIP_MESSAGE_SOURCE,
      dshOrigin: DSH_ORIGIN,
      targetUrl: 'http://localhost:5173',
      collectScript: 'console.log("collector")',
    })
    expect(html).toContain('console.log("collector")')
  })
})

describe('buildCrossOriginOverlay', () => {
  it('emits an IIFE with the pinned source and DSH origin', () => {
    const script = buildCrossOriginOverlay(PIP_MESSAGE_SOURCE, DSH_ORIGIN)
    expect(script).toContain('(function ()')
    expect(script).toContain('dsh-pip-annotation')
    expect(script).toContain(DSH_ORIGIN)
    expect(script).toContain('parent.postMessage')
    expect(script).not.toContain('*')
  })

  it('escapes the origin in the generated script', () => {
    const script = buildCrossOriginOverlay(PIP_MESSAGE_SOURCE, 'http://evil.com"</script>')
    expect(script).not.toContain('</script>')
  })
})

describe('buildSameOriginCollector', () => {
  it('emits a collector with DOM reading helpers', () => {
    const script = buildSameOriginCollector(PIP_MESSAGE_SOURCE, DSH_ORIGIN)
    expect(script).toContain('cssPath')
    expect(script).toContain('domPath')
    expect(script).toContain('parent.postMessage')
  })
})
