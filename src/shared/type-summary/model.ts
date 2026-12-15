/**
 * 类型总结图（Type Summary）的数据结构、项目文件读写与本地持久化。
 * 纯数据模块：不依赖 Vue / Tauri，方便单测与复用。
 */

export const TYPE_SUMMARY_PROJECT_VERSION = 1
export const TYPE_SUMMARY_PROJECT_STORAGE_KEY = 'steam-image-browser-type-summary-project'
export const DEFAULT_IMAGE_FOLDER = 'C:\\Users\\admin\\Downloads\\26年游戏总结图片\\碎片'
export const DEFAULT_YEAR = '2026'

/** 推荐度可选值；空字符串表示「未评」。 */
export const RECOMMENDATION_OPTIONS = ['S+', 'S', 'A+', 'A', 'B+', 'B', 'C+', 'C'] as const

export interface TypeSummaryCover {
  /** 图片文件夹内的相对路径，例如 `联机\2622380.jpg`。 */
  file?: string
  /** 图片文件夹之外的本地图片绝对路径（通过系统文件选择器选中）。 */
  localPath?: string
}

export interface TypeSummaryCard {
  id: string
  /** Steam AppID；没有 AppID 的卡片（例如十三机兵）留空，使用标题 / 手动封面。 */
  appId: string
  title: string
  /** 手动标题断行；留空时按中英文自动拆分。 */
  breaks: string[]
  tags: string[]
  /** 时长文案（纯数字，如 "144.3"；统计时按数字累加）。 */
  hours: string
  /** 推荐度：S+/S/A+/A/B+/B/C+/C；空字符串表示未评。 */
  rec: string
  /** 0–5，0 表示未评分。 */
  rating: number
  blurb: string
  /** 封面是否模糊（COLOR GAME 等）。 */
  blur: boolean
  cover: TypeSummaryCover
}

export interface TypeSummaryGroup {
  id: string
  name: string
  /** 导出文件名主干，例如 `01-联机游戏`。 */
  fileStem: string
  /** 页脚右侧的类型名，例如 `联机游戏篇`。 */
  footerName: string
  /** 页脚下方的小字注脚，可留空。 */
  note: string
  cards: TypeSummaryCard[]
}

export interface TypeSummaryProject {
  version: 1
  year: string
  imageFolder: string
  groups: TypeSummaryGroup[]
}

export class TypeSummaryProjectError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'TypeSummaryProjectError'
  }
}

export interface ProjectStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function trimmedString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

export function createId(prefix = 'ts'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

export function createEmptyCard(partial: Partial<TypeSummaryCard> = {}): TypeSummaryCard {
  return {
    id: partial.id ?? createId('card'),
    appId: partial.appId ?? '',
    title: partial.title ?? '',
    breaks: partial.breaks ? [...partial.breaks] : [],
    tags: partial.tags ? [...partial.tags] : [],
    hours: partial.hours ?? '0',
    rec: partial.rec ?? '',
    rating: partial.rating ?? 0,
    blurb: partial.blurb ?? '',
    blur: partial.blur ?? false,
    cover: partial.cover ? { ...partial.cover } : {},
  }
}

export function createEmptyGroup(partial: Partial<TypeSummaryGroup> = {}): TypeSummaryGroup {
  const name = partial.name ?? '新类型'
  return {
    id: partial.id ?? createId('group'),
    name,
    fileStem: partial.fileStem ?? name,
    footerName: partial.footerName ?? `${name}篇`,
    note: partial.note ?? '',
    cards: partial.cards ? partial.cards.map((card) => createEmptyCard(card)) : [],
  }
}

function normalizeCover(value: unknown): TypeSummaryCover {
  if (!isRecord(value)) return {}
  const cover: TypeSummaryCover = {}
  const file = trimmedString(value.file)
  if (file) cover.file = file
  const localPath = trimmedString(value.localPath)
  if (localPath) cover.localPath = localPath
  return cover
}

function normalizeCard(value: unknown): TypeSummaryCard {
  const item = isRecord(value) ? value : {}
  const rawRating = item.rating
  const rating = typeof rawRating === 'number' && Number.isFinite(rawRating)
    ? Math.round(rawRating)
    : 0
  const rec = trimmedString(item.rec)
  return {
    id: trimmedString(item.id) || createId('card'),
    appId: trimmedString(item.appId),
    title: trimmedString(item.title) || '未命名游戏',
    breaks: Array.isArray(item.breaks)
      ? item.breaks.map((line) => trimmedString(line)).filter(Boolean)
      : [],
    tags: Array.isArray(item.tags)
      ? [...new Set(item.tags.map((tag) => trimmedString(tag)).filter(Boolean))]
      : [],
    hours: trimmedString(typeof item.hours === 'number' ? String(item.hours) : item.hours),
    rec: (RECOMMENDATION_OPTIONS as readonly string[]).includes(rec) ? rec : '',
    rating: Math.min(5, Math.max(0, rating)),
    blurb: trimmedString(item.blurb),
    blur: item.blur === true,
    cover: normalizeCover(item.cover),
  }
}

function normalizeGroup(value: unknown): TypeSummaryGroup {
  if (!isRecord(value)) throw new TypeSummaryProjectError('项目文件格式无效：类型不是对象')
  const name = trimmedString(value.name) || '未命名类型'
  const rawCards = Array.isArray(value.cards) ? value.cards : []
  return {
    id: trimmedString(value.id) || createId('group'),
    name,
    fileStem: trimmedString(value.fileStem) || name,
    footerName: trimmedString(value.footerName) || `${name}篇`,
    note: trimmedString(value.note),
    cards: rawCards.map((card) => normalizeCard(card)),
  }
}

/** 校验并规范化项目 JSON（导入项目文件 / 读取 localStorage 时使用）。 */
export function normalizeProject(value: unknown): TypeSummaryProject {
  if (!isRecord(value)) throw new TypeSummaryProjectError('项目文件格式无效：不是 JSON 对象')
  if (value.version !== TYPE_SUMMARY_PROJECT_VERSION) {
    throw new TypeSummaryProjectError('项目文件格式无效：版本号不受支持')
  }
  const rawGroups = value.groups
  if (!Array.isArray(rawGroups)) {
    throw new TypeSummaryProjectError('项目文件格式无效：缺少类型列表（groups）')
  }
  if (rawGroups.length === 0) {
    throw new TypeSummaryProjectError('项目文件里没有任何类型')
  }
  const groups = rawGroups.map((group) => normalizeGroup(group))

  // 保证 id 唯一，避免编辑器按 id 选中时出现歧义。
  const groupIds = new Set<string>()
  const cardIds = new Set<string>()
  for (const group of groups) {
    if (groupIds.has(group.id)) group.id = createId('group')
    groupIds.add(group.id)
    for (const card of group.cards) {
      if (cardIds.has(card.id)) card.id = createId('card')
      cardIds.add(card.id)
    }
  }

  return {
    version: 1,
    year: trimmedString(value.year) || DEFAULT_YEAR,
    imageFolder: trimmedString(value.imageFolder) || DEFAULT_IMAGE_FOLDER,
    groups,
  }
}

/** 序列化为可存档的项目 JSON 文本。 */
export function serializeProject(project: TypeSummaryProject): string {
  return `${JSON.stringify(project, null, 2)}\n`
}

/** 解析项目 JSON 文本；格式不对时抛出 TypeSummaryProjectError。 */
export function parseProjectFile(text: string): TypeSummaryProject {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new TypeSummaryProjectError('项目文件不是有效的 JSON')
  }
  return normalizeProject(value)
}

export function loadStoredProject(storage: ProjectStorage): TypeSummaryProject | null {
  try {
    const raw = storage.getItem(TYPE_SUMMARY_PROJECT_STORAGE_KEY)
    if (!raw) return null
    return normalizeProject(JSON.parse(raw))
  } catch {
    return null
  }
}

export function saveStoredProject(storage: ProjectStorage, project: TypeSummaryProject): void {
  try {
    storage.setItem(TYPE_SUMMARY_PROJECT_STORAGE_KEY, JSON.stringify(project))
  } catch {
    // 存储配额满 / 隐私模式等情况下忽略：编辑内容仍在内存里，可导出项目文件保底。
  }
}
