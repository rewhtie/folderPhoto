/**
 * 类型总结图的纯展示计算：标题中英文拆分 / 手动断行、标题排版、推荐度、
 * 分组统计与封面匹配。与原来的静态生成脚本（type-summary/build.py）保持一致。
 */
import type { ImageAsset } from '../common/contracts/image-library'
import type { TypeSummaryCard, TypeSummaryGroup } from './model'

const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/
const TITLE_TRIM_RE = /^[ \-–—:：·/]+|[ \-–—:：·/]+$/g

export function containsCjk(value: string): boolean {
  return CJK_RE.test(value)
}

function compact(value: string): string {
  return value.replace(/\s+/g, '')
}

/** 把「英文名 + 中文名」的混合标题拆成 en / cn 两段；纯中文或纯英文时只返回一段。 */
export function splitTitle(title: string): { en: string; cn: string } {
  const match = CJK_RE.exec(title)
  if (!match || match.index === 0) return { en: '', cn: title }
  return {
    en: title.slice(0, match.index).replace(TITLE_TRIM_RE, ''),
    cn: title.slice(match.index).replace(TITLE_TRIM_RE, ''),
  }
}

export interface TitleSegment {
  text: string
  cls: 'en' | 'cn' | 'cn only'
}

export interface TitleBreakLine {
  text: string
  cls: 'en' | 'cn'
}

export type TitleLayout =
  | { kind: 'inline'; segments: TitleSegment[] }
  | { kind: 'breaks'; lines: TitleBreakLine[] }

/**
 * 标题排版：优先使用手动断行（每行按是否含中文决定 en / cn 字体），
 * 手动断行与标题不一致时退回按中英文自动拆分。
 */
export function titleLayout(card: Pick<TypeSummaryCard, 'title' | 'breaks'>): TitleLayout {
  const title = card.title.trim()
  const breaks = card.breaks.map((line) => line.trim()).filter(Boolean)
  if (breaks.length > 1 && compact(breaks.join('')) === compact(title)) {
    return {
      kind: 'breaks',
      lines: breaks.map((text) => ({ text, cls: CJK_RE.test(text) ? 'cn' : 'en' })),
    }
  }

  const { en, cn } = splitTitle(title)
  const segments: TitleSegment[] = []
  if (en) segments.push({ text: en, cls: 'en' })
  if (cn) segments.push({ text: cn, cls: en ? 'cn' : 'cn only' })
  return { kind: 'inline', segments }
}

/** 封面角标里的时长文案，例如 `144.3h`。 */
/** 标题渲染用的扁平结构：tbr=true 时用 `.tbr` 包裹并按 br 换行。 */
export interface TitlePart {
  text: string
  cls: 'en' | 'cn' | 'cn only'
  br?: boolean
}

export interface TitleRender {
  tbr: boolean
  parts: TitlePart[]
}

export function titleRender(card: Pick<TypeSummaryCard, 'title' | 'breaks'>): TitleRender {
  const layout = titleLayout(card)
  if (layout.kind === 'breaks') {
    return {
      tbr: true,
      parts: layout.lines.map((line, index) => ({
        text: line.text,
        cls: line.cls,
        br: index < layout.lines.length - 1,
      })),
    }
  }
  return {
    tbr: false,
    parts: layout.segments.map((segment) => ({ text: segment.text, cls: segment.cls })),
  }
}

export function cardBadge(card: Pick<TypeSummaryCard, 'hours'>): string {
  const base = card.hours.trim()
  if (!base) return '0h'
  return /h$/i.test(base) ? base : `${base}h`
}

export function isUnrated(card: Pick<TypeSummaryCard, 'rec'>): boolean {
  return card.rec.trim() === ''
}

/** 推荐度文案；大卡显示「推荐度 X」，小卡只显示等级，未评统一显示「未评」。 */
export function recLabel(card: Pick<TypeSummaryCard, 'rec'>, big = false): string {
  const rec = card.rec.trim()
  if (!rec) return '未评'
  return big ? `推荐度 ${rec}` : rec
}

export function hoursNumber(hours: string): number {
  const value = Number.parseFloat(hours)
  return Number.isFinite(value) && value > 0 ? value : 0
}

export interface GroupStats {
  count: number
  /** 时长合计（按卡片时长数字累加，保留一位小数）。 */
  hours: number
  hoursLabel: string
  /** 已评分卡片的平均分；没有评分时为 null。 */
  avg: number | null
  avgLabel: string
  rated: number
  unrated: number
}

export function formatHours(value: number): string {
  return (Math.round(value * 10) / 10).toFixed(1)
}

export function groupStats(group: Pick<TypeSummaryGroup, 'cards'>): GroupStats {
  let hours = 0
  let ratingSum = 0
  let rated = 0
  for (const card of group.cards) {
    hours += hoursNumber(card.hours)
    if (card.rating > 0) {
      ratingSum += card.rating
      rated += 1
    }
  }
  const avg = rated > 0 ? Math.round((ratingSum / rated) * 10) / 10 : null
  return {
    count: group.cards.length,
    hours: Math.round(hours * 10) / 10,
    hoursLabel: formatHours(hours),
    avg,
    avgLabel: avg === null ? '' : avg.toFixed(1),
    rated,
    unrated: group.cards.length - rated,
  }
}

/** 页头副行：`共 N 款　·　X 小时　·　均分 Y`（没有评分时省略均分）。 */
export function groupSubLine(group: Pick<TypeSummaryGroup, 'cards'>): string {
  const stats = groupStats(group)
  const parts = [`共 ${stats.count} 款`, `${stats.hoursLabel} 小时`]
  if (stats.avg !== null) parts.push(`均分 ${stats.avgLabel}`)
  return parts.join('　·　')
}

export function footerLeft(
  group: Pick<TypeSummaryGroup, 'footerName' | 'name'>,
  year: string,
): string {
  return `${year} 年度游戏总结　·　${group.footerName || `${group.name}篇`}`
}

export function footerRight(group: Pick<TypeSummaryGroup, 'cards'>): string {
  const stats = groupStats(group)
  return `共 ${stats.count} 款　·　合计 ${stats.hoursLabel} 小时`
}

/** 统一相对路径写法（Windows 反斜杠 / 正斜杠、大小写）后用于查表。 */
export function normalizeRelativePath(path: string): string {
  return path.trim().replace(/\\/g, '/').replace(/\/+/g, '/').toLowerCase()
}

export function indexImagesByPath(images: ImageAsset[]): Map<string, ImageAsset> {
  const index = new Map<string, ImageAsset>()
  for (const image of images) {
    index.set(normalizeRelativePath(image.relativePath), image)
  }
  return index
}

export function findImageByPath(
  images: ImageAsset[],
  relativePath: string | undefined,
): ImageAsset | null {
  if (!relativePath) return null
  const target = normalizeRelativePath(relativePath)
  return images.find((image) => normalizeRelativePath(image.relativePath) === target) ?? null
}

/**
 * 按 AppID 在图片文件夹里自动匹配封面（例如碎片/联机/2622380.jpg）。
 * 没有 AppID 的卡片（十三机兵）或无匹配时返回 null，由用户手动选封面。
 */
export function autoMatchCoverFile(
  card: Pick<TypeSummaryCard, 'appId'>,
  images: ImageAsset[],
): string | null {
  const appId = card.appId.trim()
  if (!appId) return null
  const matched = images.find((image) => image.appId === appId)
  return matched ? matched.relativePath : null
}

/** 按游玩时长降序排列（同小时数按标题排序）；返回新数组，不修改入参。 */
export function sortCardsByHours(cards: readonly TypeSummaryCard[]): TypeSummaryCard[] {
  return [...cards].sort((left, right) => {
    const diff = hoursNumber(right.hours) - hoursNumber(left.hours)
    return diff !== 0 ? diff : left.title.localeCompare(right.title, 'zh-Hans-CN')
  })
}
