/**
 * 类型总结图的自动缩字逻辑（对应静态生成脚本 type-summary/build.py 里的 fitText）：
 * 封面高度固定；如果简介溢出所在卡片，就逐步缩小简介字号 / 行高 / 字距，
 * 仍然放不下时再缩小标题字号。编辑预览与导出 PNG 共用。
 */

interface FitRule {
  start: number
  min: number
  baseLineHeight: number
  lineHeightDelta: number
  baseLetterSpacing: number
  letterSpacingDelta: number
  titleMinScale: number
  titleScaleStep: number
}

const FEATURE_RULE: FitRule = {
  start: 24,
  min: 15,
  baseLineHeight: 1.65,
  lineHeightDelta: 0.025,
  baseLetterSpacing: 0.3,
  letterSpacingDelta: 0,
  titleMinScale: 0.72,
  titleScaleStep: 0.03,
}

const DOUBLE_RULE: FitRule = {
  start: 17,
  min: 13.5,
  baseLineHeight: 1.62,
  lineHeightDelta: 0.03,
  baseLetterSpacing: 0.2,
  letterSpacingDelta: 0.035,
  titleMinScale: 0.7,
  titleScaleStep: 0.03,
}

const CARD_RULE: FitRule = {
  start: 20,
  min: 14.5,
  baseLineHeight: 1.55,
  lineHeightDelta: 0.028,
  baseLetterSpacing: 0.2,
  letterSpacingDelta: 0.045,
  titleMinScale: 0.7,
  titleScaleStep: 0.03,
}

export interface FitBoxResult {
  fontSize: number
  titleScale: number
  overflow: boolean
}

export interface FitSheetResult {
  features: FitBoxResult[]
  cards: FitBoxResult[]
}

function isOverflow(box: HTMLElement): boolean {
  return box.scrollHeight > box.clientHeight + 0.5
}

function fitBox(box: HTMLElement, blurb: HTMLElement, title: HTMLElement, rule: FitRule): FitBoxResult {
  const spans = Array.from(title.querySelectorAll<HTMLElement>('.en, .cn'))
  for (const span of spans) span.style.fontSize = ''
  blurb.style.fontSize = ''
  blurb.style.lineHeight = ''
  blurb.style.letterSpacing = ''

  // 先按当前 CSS 读取基准字号（`.en` / `.cn` / `.cn.only` 基准各不相同）。
  const bases = spans.map((span) => Number.parseFloat(getComputedStyle(span).fontSize) || 24)

  const applyBlurb = (size: number): void => {
    blurb.style.fontSize = `${size}px`
    blurb.style.lineHeight = String(
      Math.max(1.32, rule.baseLineHeight - (rule.start - size) * rule.lineHeightDelta),
    )
    blurb.style.letterSpacing = `${Math.max(
      0,
      rule.baseLetterSpacing - (rule.start - size) * rule.letterSpacingDelta,
    )}px`
  }
  const applyTitle = (scale: number): void => {
    spans.forEach((span, index) => {
      span.style.fontSize = `${Math.round(bases[index] * scale * 10) / 10}px`
    })
  }

  let size = rule.start
  let guard = 0
  while (isOverflow(box) && size > rule.min && guard < 80) {
    guard += 1
    size = Math.max(rule.min, size - 0.5)
    applyBlurb(size)
  }

  let scale = 1
  guard = 0
  while (isOverflow(box) && scale > rule.titleMinScale && guard < 80) {
    guard += 1
    scale = Math.max(rule.titleMinScale, scale - rule.titleScaleStep)
    applyTitle(scale)
    if (size > 10.5) {
      size = Math.max(10.5, size - 0.5)
      applyBlurb(size)
    }
  }

  return { fontSize: size, titleScale: scale, overflow: isOverflow(box) }
}

/** 在给定根节点内对 `.feature` / `.card` 执行自动缩字，可重复调用（每次先重置）。 */
export function fitSheet(root: HTMLElement): FitSheetResult {
  const result: FitSheetResult = { features: [], cards: [] }

  for (const feature of Array.from(root.querySelectorAll<HTMLElement>('.feature'))) {
    const body = feature.querySelector<HTMLElement>('.f-body')
    const blurb = feature.querySelector<HTMLElement>('.f-blurb')
    const title = feature.querySelector<HTMLElement>('.f-title')
    if (!body || !blurb || !title) continue
    const rule = feature.classList.contains('f2') ? DOUBLE_RULE : FEATURE_RULE
    result.features.push(fitBox(body, blurb, title, rule))
  }

  for (const card of Array.from(root.querySelectorAll<HTMLElement>('.card'))) {
    const body = card.querySelector<HTMLElement>('.c-body')
    const blurb = card.querySelector<HTMLElement>('.c-blurb')
    const title = card.querySelector<HTMLElement>('.c-title')
    if (!body || !blurb || !title) continue
    result.cards.push(fitBox(body, blurb, title, CARD_RULE))
  }

  return result
}
