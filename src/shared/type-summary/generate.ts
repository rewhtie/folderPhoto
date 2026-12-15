/**
 * 类型总结图的「从 JSON + 图片文件夹生成」与「把新测评记录合并回项目」逻辑。
 * 复用游戏测评模块的备份导入结果（reviews / customGames）与图片扫描结果。
 */
import type { ImageAsset } from '../common/contracts/image-library'
import type {
  GameReviewDraft,
  StoredCustomGame,
  StoredGameReview,
} from '../game-review/model'
import { autoMatchCoverFile, sortCardsByHours } from './build'
import {
  createEmptyCard,
  DEFAULT_IMAGE_FOLDER,
  DEFAULT_YEAR,
  RECOMMENDATION_OPTIONS,
  type TypeSummaryCard,
  type TypeSummaryGroup,
  type TypeSummaryProject,
} from './model'

export interface GroupTemplate {
  key: string
  name: string
  fileStem: string
  footerName: string
  note: string
}

/** 类型 -> 分组模板；顺序即导出顺序（COLOR GAME 永远最后一组）。 */
export const GROUP_TEMPLATES: GroupTemplate[] = [
  {
    key: 'online',
    name: '联机游戏',
    fileStem: '01-联机游戏',
    footerName: '联机游戏篇',
    note: '注：Pummel Party 未放入「碎片/联机」文件夹，封面取自素材根目录 880940.jpg，按测评记录计入本类。',
  },
  {
    key: 'souls',
    name: '类魂游戏',
    fileStem: '02-类魂游戏',
    footerName: '类魂游戏篇',
    note: '',
  },
  {
    key: 'roguelike-card',
    name: '肉鸽 / 卡牌游戏',
    fileStem: '03-肉鸽卡牌游戏',
    footerName: '肉鸽 / 卡牌游戏篇',
    note: '注：游戏王 Master Duel 时长按 2026 年差值 1140.7 − 1138 计为 2.7 小时。',
  },
  {
    key: 'jrpg',
    name: 'JRPG',
    fileStem: '04-JRPG',
    footerName: 'JRPG 篇',
    note: '',
  },
  {
    key: 'horror',
    name: '恐怖游戏',
    fileStem: '05-恐怖游戏',
    footerName: '恐怖游戏篇',
    note: '',
  },
  {
    key: 'galgame',
    name: 'galgame',
    fileStem: '06-galgame',
    footerName: 'galgame 篇',
    note: '注：十三机兵防卫圈时长记为约数 30~ 小时，按 30 小时计入合计。',
  },
  {
    key: 'action',
    name: '动作游戏',
    fileStem: '07-动作游戏',
    footerName: '动作游戏篇',
    note: '',
  },
  {
    key: 'metroidvania',
    name: '类银河恶魔城',
    fileStem: '08-类银河恶魔城',
    footerName: '类银河恶魔城篇',
    note: '',
  },
  {
    key: 'puzzle',
    name: '解谜游戏',
    fileStem: '09-解谜游戏',
    footerName: '解谜游戏篇',
    note: '',
  },
  {
    key: 'other',
    name: '其他类型',
    fileStem: '10-其他类型',
    footerName: '其他类型篇',
    note: '',
  },
  {
    key: 'color',
    name: 'COLOR GAME',
    fileStem: '11-COLOR-GAME',
    footerName: 'COLOR GAME 篇',
    note: '注：本类按测评记录统计 21 款 · 194.3 小时；本类封面均已做模糊处理。',
  },
]

export function groupTemplateByKey(key: string): GroupTemplate | undefined {
  return GROUP_TEMPLATES.find((template) => template.key === key)
}

/** 导出/分组用的稳定 key：分组 id 形如 `group-online`；用户新建分组没有 key。 */
export function groupKeyOf(group: Pick<TypeSummaryGroup, 'id'>): string {
  return group.id.startsWith('group-') ? group.id.slice('group-'.length) : ''
}

const TOKEN_LABELS: Record<string, string> = {
  action: '动作',
  bulletHell: '弹幕',
  butter: '黄油',
  card: '卡牌',
  casual: '休闲',
  galgame: 'Galgame',
  hakoniwa: '箱庭',
  horror: '恐怖',
  jrpg: 'JRPG',
  management: '经营',
  meta: 'Meta',
  metroidvania: '类银',
  multiplayer: '联机',
  openWorld: '开放世界',
  platformer: '平台跳跃',
  puzzle: '解谜',
  roguelike: '肉鸽',
  rpg: 'RPG',
  shooter: '射击',
  sideScroller: '横版',
  slg: 'SLG',
  sokoban: '推箱子',
  soulslike: '魂系',
  towerDefense: '塔防',
  turnBased: '回合制',
  visualNovel: '视觉小说',
}

/** 展示标签的优先顺序：玩法类型在前，题材类（Galgame / 黄油）放最后。 */
const TAG_PRIORITY = [
  'card',
  'roguelike',
  'multiplayer',
  'soulslike',
  'horror',
  'puzzle',
  'metroidvania',
  'platformer',
  'jrpg',
  'action',
  'shooter',
  'sideScroller',
  'bulletHell',
  'openWorld',
  'management',
  'slg',
  'sokoban',
  'towerDefense',
  'turnBased',
  'casual',
  'hakoniwa',
  'meta',
  'rpg',
  'visualNovel',
  'galgame',
  'butter',
]

/** 把测评记录里的英文 type token 转成卡片上的中文标签（最多 3 个）。 */
export function typeLabels(typeIds: readonly string[]): string[] {
  const present = new Set(typeIds.map((token) => token.trim()).filter(Boolean))
  const labels: string[] = []
  const push = (token: string) => {
    const label = TOKEN_LABELS[token] ?? token
    if (!labels.includes(label)) labels.push(label)
  }
  for (const token of TAG_PRIORITY) {
    if (present.has(token)) push(token)
  }
  for (const token of present) push(token)
  return labels.slice(0, 3)
}

/** 根据测评记录的 type 决定卡片归属的类型分组。 */
export function groupKeyForReview(typeIds: readonly string[]): string {
  const types = new Set(typeIds)
  if (types.has('butter')) return 'color'
  if (types.has('galgame') || types.has('visualNovel')) return 'galgame'
  if (types.has('multiplayer')) return 'online'
  if (types.has('soulslike')) return 'souls'
  if (types.has('card') || types.has('roguelike')) return 'roguelike-card'
  if (types.has('jrpg')) return 'jrpg'
  if (types.has('horror')) return 'horror'
  if (types.has('metroidvania')) return 'metroidvania'
  if (types.has('puzzle') || types.has('sokoban')) return 'puzzle'
  if (
    types.has('action') ||
    types.has('shooter') ||
    types.has('sideScroller') ||
    types.has('bulletHell')
  ) {
    return 'action'
  }
  return 'other'
}

export interface ExperienceParts {
  /** 亮点正文（Q：之前的文字）。 */
  blurb: string
  /** 短板（Q：之后的文字）；没有时为「」。 */
  short: string
}

/** 把游戏测评里的「体验」拆成亮点正文与 Q：短板。 */
export function splitExperience(experience: string): ExperienceParts {
  const text = experience.replace(/\r\n/g, '\n').trim()
  if (!text) return { blurb: '', short: '' }
  const match = /(?:^|\n)\s*Q[：:]\s*/.exec(text)
  if (!match || match.index === undefined) return { blurb: text, short: '' }
  const blurb = text.slice(0, match.index).trim()
  const short = text.slice(match.index + match[0].length).trim()
  return { blurb: blurb || short, short: blurb && short ? short : '' }
}

/** 少数游戏在 JSON 里记的是总时长，而类型总结按 2026 年时长统计。 */
const DURATION_OVERRIDES: Record<string, string> = {
  // 游戏王 Master Duel：JSON 时长 1140.7 是累计总时长；2026 年时长按 1140.7 − 1138 计。
  '1449850': '2.7',
}

export function hoursFromDuration(appId: string, duration: string): string {
  const override = DURATION_OVERRIDES[appId.trim()]
  if (override) return override
  return duration
    .replace(/(?:h|小时)/gi, '')
    .replace(/[^\d.]/g, '')
    .replace(/(\..*)\./g, '$1')
}

export function reviewDisplayTitle(review: Pick<StoredGameReview, 'appName' | 'appNameOverride'>): string {
  return (review.appNameOverride ?? '').trim() || (review.appName ?? '').trim() || '未知游戏'
}

function isRecommendation(value: string): boolean {
  return (RECOMMENDATION_OPTIONS as readonly string[]).includes(value)
}

interface ReviewCardSource {
  appId: string
  title: string
  type: readonly string[]
  experience: string
  duration: string
  rating: number
  recommendation: string
  coverBlurred: boolean
}

function createCardFromSource(source: ReviewCardSource, images: ImageAsset[]): TypeSummaryCard {
  const parts = splitExperience(source.experience)
  const rec = source.recommendation.trim()
  const rating = Number.isFinite(source.rating) ? Math.round(source.rating) : 0
  const card: TypeSummaryCard = {
    id: `card-${source.appId || `manual-${Date.now().toString(36)}`}`,
    appId: source.appId,
    title: source.title,
    breaks: [],
    tags: typeLabels(source.type),
    hours: hoursFromDuration(source.appId, source.duration),
    rec: isRecommendation(rec) ? rec : '',
    rating: Math.min(5, Math.max(0, rating)),
    blurb: parts.blurb || parts.short,
    blur: source.coverBlurred,
    cover: {},
  }
  const file = autoMatchCoverFile(card, images)
  if (file) card.cover.file = file
  return card
}

interface ReviewEntry {
  appId: string
  source: ReviewCardSource
}

function collectEntries(
  reviews: Record<string, StoredGameReview> | null | undefined,
  customGames: readonly StoredCustomGame[] | null | undefined,
): ReviewEntry[] {
  const entries: ReviewEntry[] = []
  for (const [appId, review] of Object.entries(reviews ?? {})) {
    entries.push({
      appId,
      source: {
        appId,
        title: reviewDisplayTitle(review),
        type: review.type ?? [],
        experience: review.experience ?? '',
        duration: review.duration ?? '',
        rating: review.rating ?? 0,
        recommendation: review.recommendation ?? '',
        coverBlurred: review.coverBlurred === true,
      },
    })
  }
  for (const custom of customGames ?? []) {
    entries.push({
      appId: custom.appId,
      source: {
        appId: custom.appId,
        title: (custom.appName ?? '').trim() || '未知游戏',
        type: custom.review.type ?? [],
        experience: custom.review.experience ?? '',
        duration: custom.review.duration ?? '',
        rating: custom.review.rating ?? 0,
        recommendation: custom.review.recommendation ?? '',
        coverBlurred: custom.review.coverBlurred === true,
      },
    })
  }
  return entries
}

/** 保留旧卡片上用户手动调整过的标题、断行、封面与模糊开关。 */
function carryOverManualFields(card: TypeSummaryCard, previous: TypeSummaryCard | undefined): void {
  if (!previous) return
  if (previous.title.trim()) card.title = previous.title
  card.breaks = [...previous.breaks]
  card.cover = { ...previous.cover }
  if (previous.blur) card.blur = true
}

export interface GenerateProjectInput {
  reviews: Record<string, StoredGameReview> | null | undefined
  customGames?: readonly StoredCustomGame[] | null
  images: ImageAsset[]
  previous?: TypeSummaryProject | null
  year?: string
  imageFolder?: string
}

/**
 * 从游戏测评记录（+ 图片文件夹）重新生成整个类型总结项目。
 * - 已有分组保留名称 / 导出文件名 / 页脚 / 注脚，以及用户手动新增的卡片（无测评记录的卡片）。
 * - 已有卡片的标题、手动断行、封面、模糊开关会保留，其余文本以测评记录为准。
 */
export function generateProject(input: GenerateProjectInput): TypeSummaryProject {
  const { reviews, customGames, images, previous } = input
  const entries = collectEntries(reviews, customGames)
  const reviewAppIds = new Set(entries.map((entry) => entry.appId))

  const prevCardsByAppId = new Map<string, TypeSummaryCard>()
  const prevByKey = new Map<string, TypeSummaryGroup>()
  const prevCustomGroups: TypeSummaryGroup[] = []
  if (previous) {
    const templateKeys = new Set(GROUP_TEMPLATES.map((template) => template.key))
    for (const group of previous.groups) {
      const key = groupKeyOf(group)
      if (key && templateKeys.has(key)) prevByKey.set(key, group)
      else prevCustomGroups.push(group)
      for (const card of group.cards) {
        if (card.appId) prevCardsByAppId.set(card.appId, card)
      }
    }
  }

  const generatedByKey = new Map<string, TypeSummaryCard[]>()
  for (const entry of entries) {
    const key = groupKeyForReview(entry.source.type)
    const card = createCardFromSource(entry.source, images)
    carryOverManualFields(card, prevCardsByAppId.get(entry.appId))
    if (key === 'color') card.blur = true
    const bucket = generatedByKey.get(key) ?? []
    bucket.push(card)
    generatedByKey.set(key, bucket)
  }

  const groups: TypeSummaryGroup[] = []
  for (const template of GROUP_TEMPLATES) {
    const generated = sortCardsByHours(generatedByKey.get(template.key) ?? [])
    const previousGroup = prevByKey.get(template.key)
    const manual = (previousGroup?.cards ?? []).filter(
      (card) => !card.appId || !reviewAppIds.has(card.appId),
    )
    if (generated.length === 0 && manual.length === 0 && !previousGroup) continue
    groups.push({
      id: `group-${template.key}`,
      name: previousGroup?.name ?? template.name,
      fileStem: previousGroup?.fileStem ?? template.fileStem,
      footerName: previousGroup?.footerName ?? template.footerName,
      note: previousGroup?.note ?? template.note,
      cards: [...generated, ...manual],
    })
  }
  groups.push(...prevCustomGroups)

  return {
    version: 1,
    year: input.year?.trim() || previous?.year || DEFAULT_YEAR,
    imageFolder: input.imageFolder?.trim() || previous?.imageFolder || DEFAULT_IMAGE_FOLDER,
    groups,
  }
}

export interface MergeReviewsResult {
  /** 已按测评记录更新文本/数值的卡片数。 */
  updated: number
  /** 项目里找不到对应卡片、尚未加入的测评记录。 */
  unmatched: Array<{ appId: string; title: string }>
}

/**
 * 把测评记录合并到现有项目：只更新已有卡片（按 AppID 匹配），不改卡片归属与顺序。
 * 找不到卡片的新测评返回在 unmatched 里，由界面提示用户是否加入项目。
 */
export function mergeReviews(
  project: TypeSummaryProject,
  source: {
    reviews: Record<string, StoredGameReview> | null | undefined
    customGames?: readonly StoredCustomGame[] | null
  },
  images: ImageAsset[],
): MergeReviewsResult {
  const entries = collectEntries(source.reviews, source.customGames)
  const cardByAppId = new Map<string, TypeSummaryCard>()
  for (const group of project.groups) {
    for (const card of group.cards) {
      if (card.appId && !cardByAppId.has(card.appId)) cardByAppId.set(card.appId, card)
    }
  }

  const unmatched: MergeReviewsResult['unmatched'] = []
  let updated = 0
  for (const entry of entries) {
    const card = cardByAppId.get(entry.appId)
    if (!card) {
      unmatched.push({ appId: entry.appId, title: entry.source.title })
      continue
    }
    applySourceToCard(card, entry.source, images, true)
    updated += 1
  }
  return { updated, unmatched }
}

function applySourceToCard(
  card: TypeSummaryCard,
  source: ReviewCardSource,
  images: ImageAsset[],
  overwriteTitle: boolean,
): void {
  card.hours = hoursFromDuration(source.appId, source.duration)
  const rec = source.recommendation.trim()
  card.rec = isRecommendation(rec) ? rec : ''
  card.rating = Math.min(5, Math.max(0, Number.isFinite(source.rating) ? Math.round(source.rating) : 0))
  const tags = typeLabels(source.type)
  if (tags.length > 0) card.tags = tags
  const parts = splitExperience(source.experience)
  const blurb = parts.blurb || parts.short
  if (blurb) card.blurb = blurb
  if (source.coverBlurred) card.blur = true
  if (overwriteTitle && source.title && source.title !== '未知游戏') {
    card.title = source.title
  }
  if (!card.cover.file && !card.cover.localPath) {
    const file = autoMatchCoverFile(card, images)
    if (file) card.cover.file = file
  }
}

export interface AppendUnmatchedResult {
  added: number
  createdGroups: number
}

/**
 * 把「合并时未匹配」的测评记录追加为项目里的新卡片，并按类型自动放入对应分组
 * （没有对应分组时按模板顺序新建分组）。
 */
export function appendUnmatchedReviews(
  project: TypeSummaryProject,
  appIds: readonly string[],
  source: {
    reviews: Record<string, StoredGameReview> | null | undefined
    customGames?: readonly StoredCustomGame[] | null
  },
  images: ImageAsset[],
): AppendUnmatchedResult {
  const wanted = new Set(appIds)
  const entries = collectEntries(source.reviews, source.customGames).filter((entry) =>
    wanted.has(entry.appId),
  )
  let added = 0
  let createdGroups = 0
  for (const entry of entries) {
    const existing = project.groups.find((group) =>
      group.cards.some((card) => card.appId === entry.appId),
    )
    if (existing) continue

    const key = groupKeyForReview(entry.source.type)
    let group = project.groups.find((item) => groupKeyOf(item) === key)
    if (!group) {
      const template = groupTemplateByKey(key) ?? GROUP_TEMPLATES[GROUP_TEMPLATES.length - 1]
      group = {
        id: `group-${key}`,
        name: template.name,
        fileStem: template.fileStem,
        footerName: template.footerName,
        note: template.note,
        cards: [],
      }
      const templateIndex = GROUP_TEMPLATES.findIndex((item) => item.key === key)
      const insertAt = project.groups.findIndex((item) => {
        const index = GROUP_TEMPLATES.findIndex((t) => t.key === groupKeyOf(item))
        return index === -1 || index > templateIndex
      })
      if (insertAt === -1) project.groups.push(group)
      else project.groups.splice(insertAt, 0, group)
      createdGroups += 1
    }

    const card = createCardFromSource(entry.source, images)
    if (key === 'color') card.blur = true
    group.cards = sortCardsByHours([...group.cards, card])
    added += 1
  }
  return { added, createdGroups }
}

/** 为项目里还没有封面的卡片按 AppID 自动补封面，返回补上的数量。 */
export function autoMatchCovers(project: TypeSummaryProject, images: ImageAsset[]): number {
  let matched = 0
  for (const group of project.groups) {
    for (const card of group.cards) {
      if (card.cover.file || card.cover.localPath) continue
      const file = autoMatchCoverFile(card, images)
      if (file) {
        card.cover.file = file
        matched += 1
      }
    }
  }
  return matched
}

export function createEmptyProject(year = DEFAULT_YEAR): TypeSummaryProject {
  return {
    version: 1,
    year,
    imageFolder: DEFAULT_IMAGE_FOLDER,
    groups: [
      {
        id: `group-${GROUP_TEMPLATES[0].key}`,
        name: GROUP_TEMPLATES[0].name,
        fileStem: GROUP_TEMPLATES[0].fileStem,
        footerName: GROUP_TEMPLATES[0].footerName,
        note: GROUP_TEMPLATES[0].note,
        cards: [],
      },
    ],
  }
}
