// @vitest-environment jsdom
/**
 * collect.ts：标注元素信息采集纯函数测试。
 * 覆盖：selector 优先级（id/data-testid/class/nth-child）、DOM 路径、React 探测降级、样式快照。
 */

import { describe, expect, it } from 'vitest'
import {
  collectElementInfo,
  cssPath,
  domPath,
  extractReactComponents,
  snapshotStyles,
} from '../src/client/overlay/collect.ts'

describe('cssPath', () => {
  it('prefers data-testid over id over classes over nth-child', () => {
    document.body.innerHTML = `
      <div id="root">
        <button data-testid="submit-btn" id="btn" class="primary big">Submit</button>
      </div>`
    const byTestId = document.querySelector('[data-testid="submit-btn"]')!
    expect(cssPath(byTestId)).toBe('[data-testid="submit-btn"]')

    const byId = document.querySelector('#btn')!
    byId.removeAttribute('data-testid')
    expect(cssPath(byId)).toBe('#btn')

    const byClass = document.querySelector('.primary')!
    byClass.removeAttribute('id')
    expect(cssPath(byClass)).toBe('button.primary.big')

    const byNth = document.querySelector('button')!
    byNth.className = ''
    expect(cssPath(byNth)).toBe('button:nth-child(1)')
  })
})

describe('domPath', () => {
  it('builds a tag:nth-child chain to body', () => {
    document.body.innerHTML = `
      <div id="root">
        <div class="sidebar">
          <button class="primary">Submit</button>
        </div>
      </div>`
    const button = document.querySelector('button')!
    const path = domPath(button)
    expect(path).toBe('body > div:nth-child(1) > div:nth-child(1) > button:nth-child(1)')
  })

  it('caps depth at 8 levels', () => {
    document.body.innerHTML = Array.from({ length: 12 }, () => '<div>').join('') + '</div>'.repeat(12)
    const deep = document.querySelector('div')!.querySelector('div')!
    const path = domPath(deep)
    expect(path.split(' > ').length).toBeLessThanOrEqual(9)
  })
})

describe('extractReactComponents', () => {
  it('returns undefined for plain DOM elements (no react fiber)', () => {
    document.body.innerHTML = '<button class="x">Plain</button>'
    expect(extractReactComponents(document.querySelector('button')!)).toBeUndefined()
  })
})

describe('snapshotStyles', () => {
  it('captures key computed styles', () => {
    document.body.innerHTML = '<button style="color: rgb(255, 0, 0);">Styled</button>'
    const styles = snapshotStyles(document.querySelector('button')!)
    expect(styles['color']).toBe('rgb(255, 0, 0)')
    expect(Object.keys(styles).length).toBeLessThanOrEqual(8)
  })
})

describe('collectElementInfo', () => {
  it('collects the full annotation element info with feedback', () => {
    document.body.innerHTML = '<button data-testid="buy" class="primary">Buy</button>'
    const info = collectElementInfo(document.querySelector('button')!, '颜色不对')
    expect(info.selector).toBe('[data-testid="buy"]')
    expect(info.elementPath).toBe('body > button:nth-child(1)')
    expect(info.cssClasses).toBe('primary')
    expect(info.feedback).toBe('颜色不对')
  })

  it('omits feedback when blank', () => {
    document.body.innerHTML = '<button>Plain</button>'
    const info = collectElementInfo(document.querySelector('button')!, '   ')
    expect('feedback' in info).toBe(false)
  })
})
