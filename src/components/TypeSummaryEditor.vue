<script setup lang="ts">
/**
 * 类型总结图编辑器：
 * - 左侧类型列表；中间 1080 宽成品预览（与导出同一套 TypeSummarySheet）；右侧类型与卡片编辑。
 * - 数据来源：内置种子（由 26 年 11 张成品生成）+ 图片文件夹读取（碎片）+ 测评 JSON（导入文件 / 本机已存记录）。
 * - 文本（类型名、标题、断行、标签、时长、推荐度、评分、简介、注脚）与封面都可编辑。
 * - 项目自动保存到 localStorage，也可导出/导入项目 JSON；成品可导出全部/当前类型 PNG。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import TypeSummarySheet from './TypeSummarySheet.vue'
import type { ImageAsset } from '../shared/common/contracts/image-library'
import type { SummaryImageFile } from '../platform/desktop-api'
import { parseGameReviewImport, type ParsedGameReviewImport } from '../shared/game-review/backup'
import type { StoredCustomGame, StoredGameReview } from '../shared/game-review/model'
import { loadGameReviews, loadStoredCustomGames } from '../shared/game-review/storage'
import {
  RECOMMENDATION_OPTIONS,
  createEmptyCard,
  createEmptyGroup,
  createId,
  loadStoredProject,
  parseProjectFile,
  saveStoredProject,
  serializeProject,
  type TypeSummaryCard,
  type TypeSummaryGroup,
  type TypeSummaryProject,
} from '../shared/type-summary/model'
import {
  autoMatchCoverFile,
  groupStats,
  indexImagesByPath,
  normalizeRelativePath,
} from '../shared/type-summary/build'
import {
  appendUnmatchedReviews,
  autoMatchCovers,
  createEmptyProject,
  generateProject,
  mergeReviews,
} from '../shared/type-summary/generate'
import { createSeedProject } from '../shared/type-summary/seed'
import { renderSheetToPng } from '../shared/type-summary/export'
import './type-summary-editor.css'

const EXPORT_DIR_STORAGE_KEY = 'steam-image-browser-type-summary-export-dir'
const PREVIEW_SHEET_WIDTH = 1080

interface LoadedReviews {
  reviews: Record<string, StoredGameReview>
  customGames: StoredCustomGame[]
}

/* ---------- 项目状态 ---------- */
const project = ref<TypeSummaryProject>(
  loadStoredProject(window.localStorage) ?? createSeedProject(),
)
const selectedGroupId = ref(project.value.groups[0]?.id ?? '')
const selectedCardId = ref(project.value.groups[0]?.cards[0]?.id ?? '')

const currentGroup = computed<TypeSummaryGroup | null>(
  () =>
    project.value.groups.find((group) => group.id === selectedGroupId.value) ??
    project.value.groups[0] ??
    null,
)
const currentGroupStats = computed(() =>
  currentGroup.value ? groupStats(currentGroup.value) : null,
)
const selectedCard = computed<TypeSummaryCard | null>(
  () => currentGroup.value?.cards.find((card) => card.id === selectedCardId.value) ?? null,
)
const totalCards = computed(() =>
  project.value.groups.reduce((sum, group) => sum + group.cards.length, 0),
)
const totalHours = computed(() =>
  project.value.groups.reduce((sum, group) => sum + groupStats(group).hours, 0).toFixed(1),
)
const groupFileStem = computed({
  get: () => currentGroup.value?.fileStem ?? '',
  set: (value: string) => {
    if (currentGroup.value) currentGroup.value.fileStem = value
  },
})

function selectGroup(groupId: string): void {
  selectedGroupId.value = groupId
  const group = project.value.groups.find((item) => item.id === groupId)
  selectedCardId.value = group?.cards[0]?.id ?? ''
}

function selectCard(cardId: string): void {
  selectedCardId.value = cardId
}

function replaceProject(next: TypeSummaryProject): void {
  project.value = next
  const group = next.groups[0]
  selectedGroupId.value = group?.id ?? ''
  selectedCardId.value = group?.cards[0]?.id ?? ''
  pendingUnmatched.value = []
  void authorizeLocalCovers()
}

/* ---------- 提示与二次确认 ---------- */
const toast = ref('')
let toastTimer: number | null = null
function showToast(message: string): void {
  toast.value = message
  if (toastTimer !== null) window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    toast.value = ''
  }, 4200)
}

const armed = ref('')
let armedTimer: number | null = null
/** 危险操作两段式确认：第一次点击只「上膛」，3.2 秒内再点一次才执行。 */
function confirmThen(key: string, action: () => void): void {
  if (armed.value === key) {
    armed.value = ''
    if (armedTimer !== null) window.clearTimeout(armedTimer)
    action()
    return
  }
  armed.value = key
  if (armedTimer !== null) window.clearTimeout(armedTimer)
  armedTimer = window.setTimeout(() => {
    armed.value = ''
  }, 3200)
  showToast('再点一次确认')
}

/* ---------- 图片文件夹 ---------- */
const images = ref<ImageAsset[]>([])
const imagesByPath = computed(() => indexImagesByPath(images.value))
const localUrls = ref<Record<string, string>>({})
const loadingImages = ref(false)

function collectLocalPaths(value: TypeSummaryProject): string[] {
  const paths = new Set<string>()
  for (const group of value.groups) {
    for (const card of group.cards) {
      const path = card.cover.localPath?.trim()
      if (path) paths.add(path)
    }
  }
  return [...paths]
}

async function authorizeLocalCovers(): Promise<void> {
  const paths = collectLocalPaths(project.value)
  if (paths.length === 0) {
    localUrls.value = {}
    return
  }
  if (typeof window.imageLibrary?.authorizeLocalImagePaths !== 'function') return
  try {
    localUrls.value = await window.imageLibrary.authorizeLocalImagePaths(paths)
  } catch {
    // 授权失败不影响其它编辑；失效封面会显示占位。
  }
}

async function refreshImages(folderArg?: string): Promise<void> {
  const folder = (folderArg ?? project.value.imageFolder).trim()
  if (!folder) {
    showToast('请先填写图片文件夹路径')
    return
  }
  if (typeof window.imageLibrary?.scanImageFolder !== 'function') {
    showToast('当前环境不支持读取图片文件夹（需要在 Tauri 应用中运行）')
    return
  }
  loadingImages.value = true
  try {
    const result = await window.imageLibrary.scanImageFolder(folder)
    images.value = result.images
    await authorizeLocalCovers()
    showToast(
      result.images.length > 0
        ? `已读取 ${result.images.length} 张图片`
        : '这个文件夹里没有找到图片',
    )
  } catch (error) {
    images.value = []
    showToast(`读取图片文件夹失败：${error instanceof Error ? error.message : '未知错误'}`)
  } finally {
    loadingImages.value = false
  }
}

async function chooseImageFolder(): Promise<void> {
  if (typeof window.imageLibrary?.selectDirectory !== 'function') {
    showToast('当前环境不支持选择文件夹')
    return
  }
  try {
    const selected = await window.imageLibrary.selectDirectory()
    if (!selected) return
    project.value.imageFolder = selected
    await refreshImages(selected)
  } catch (error) {
    showToast(`选择文件夹失败：${error instanceof Error ? error.message : '未知错误'}`)
  }
}

/* ---------- 封面 ---------- */
const pickerOpen = ref(false)

function coverUrlFor(card: TypeSummaryCard): string {
  const file = card.cover.file?.trim()
  if (file) {
    const image = imagesByPath.value.get(normalizeRelativePath(file))
    if (image?.fileUrl) return image.fileUrl
  }
  const localPath = card.cover.localPath?.trim()
  if (localPath) {
    const url = localUrls.value[localPath]
    if (url) return url
  }
  return ''
}

const selectedCoverUrl = computed(() =>
  selectedCard.value ? coverUrlFor(selectedCard.value) : '',
)
const selectedCoverLabel = computed(() => {
  const card = selectedCard.value
  if (!card) return ''
  if (card.cover.file) return `文件夹：${card.cover.file}`
  if (card.cover.localPath) return `本地：${card.cover.localPath}`
  return '未设置封面'
})

function setCoverFile(event: Event): void {
  const card = selectedCard.value
  if (!card) return
  const value = (event.target as HTMLInputElement).value.trim()
  if (value) {
    card.cover.file = value
    delete card.cover.localPath
  } else {
    delete card.cover.file
  }
}

function setCoverLocalPath(event: Event): void {
  const card = selectedCard.value
  if (!card) return
  const value = (event.target as HTMLInputElement).value.trim()
  if (value) {
    card.cover.localPath = value
    delete card.cover.file
  } else {
    delete card.cover.localPath
  }
}

function clearCover(): void {
  const card = selectedCard.value
  if (!card) return
  card.cover = {}
  showToast('已清除封面')
}

function autoCover(): void {
  const card = selectedCard.value
  if (!card) return
  const file = autoMatchCoverFile(card, images.value)
  if (file) {
    card.cover = { file }
    showToast(`已匹配封面：${file}`)
  } else {
    showToast('按 AppID 未匹配到封面，可手动从文件夹或本地选择')
  }
}

function pickCoverFromFolder(): void {
  if (!selectedCard.value) return
  pickerOpen.value = true
}

function chooseFolderCover(image: ImageAsset): void {
  const card = selectedCard.value
  if (!card) return
  card.cover = { file: image.relativePath }
  pickerOpen.value = false
  showToast(`已设置封面：${image.relativePath}`)
}

async function pickCoverFromLocal(): Promise<void> {
  const card = selectedCard.value
  if (!card) return
  if (typeof window.imageLibrary?.pickLocalImageFiles !== 'function') {
    showToast('当前环境不支持选择本地图片')
    return
  }
  try {
    const picked = await window.imageLibrary.pickLocalImageFiles({ multiple: false })
    const file = picked?.[0]
    if (!file) return
    card.cover = { localPath: file.path }
    localUrls.value = { ...localUrls.value, [file.path]: file.url }
    showToast(`已设置本地封面：${file.name}`)
  } catch (error) {
    showToast(`选择本地图片失败：${error instanceof Error ? error.message : '未知错误'}`)
  }
}

/* ---------- 卡片与类型编辑 ---------- */
function setBreaks(event: Event): void {
  const card = selectedCard.value
  if (!card) return
  card.breaks = (event.target as HTMLTextAreaElement).value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

function setTags(event: Event): void {
  const card = selectedCard.value
  if (!card) return
  card.tags = (event.target as HTMLTextAreaElement).value
    .split('\n')
    .map((tag) => tag.trim())
    .filter(Boolean)
}

function addCard(): void {
  const group = currentGroup.value
  if (!group) return
  const card = createEmptyCard({ title: '新游戏' })
  group.cards.push(card)
  selectedCardId.value = card.id
  showToast('已添加卡片，请在右侧编辑文本与封面')
}

function duplicateCard(index: number): void {
  const group = currentGroup.value
  if (!group) return
  const source = group.cards[index]
  if (!source) return
  const copy = createEmptyCard({ ...source, id: createId('card'), title: `${source.title} 副本` })
  group.cards.splice(index + 1, 0, copy)
  selectedCardId.value = copy.id
  showToast('已复制卡片')
}

function removeCard(index: number): void {
  const group = currentGroup.value
  if (!group) return
  const [removed] = group.cards.splice(index, 1)
  if (!removed) return
  if (selectedCardId.value === removed.id) {
    selectedCardId.value =
      group.cards[Math.min(index, group.cards.length - 1)]?.id ?? ''
  }
  showToast(`已删除卡片：${removed.title || '未命名游戏'}`)
}

function moveCard(index: number, delta: number): void {
  const group = currentGroup.value
  if (!group) return
  const target = index + delta
  if (target < 0 || target >= group.cards.length) return
  const [card] = group.cards.splice(index, 1)
  if (!card) return
  group.cards.splice(target, 0, card)
  selectedCardId.value = card.id
}

function addGroup(): void {
  const name = `新类型 ${project.value.groups.length + 1}`
  const group = createEmptyGroup({ name, fileStem: name, footerName: `${name}篇` })
  project.value.groups.push(group)
  selectGroup(group.id)
  showToast('已新建类型，请在右侧改名称并添加卡片')
}

function deleteCurrentGroup(): void {
  const group = currentGroup.value
  if (!group) return
  if (project.value.groups.length <= 1) {
    showToast('至少保留一个类型')
    return
  }
  confirmThen(`delete-group-${group.id}`, () => {
    project.value.groups = project.value.groups.filter((item) => item.id !== group.id)
    const next = project.value.groups[0]
    selectedGroupId.value = next?.id ?? ''
    selectedCardId.value = next?.cards[0]?.id ?? ''
    showToast(`已删除类型：${group.name}`)
  })
}

function autoMatchAllCovers(): void {
  if (images.value.length === 0) {
    showToast('请先读取图片文件夹')
    return
  }
  const count = autoMatchCovers(project.value, images.value)
  showToast(
    count > 0
      ? `已自动匹配 ${count} 张封面`
      : '没有可自动匹配的封面（需要卡片 AppID 与图片文件名一致，且卡片当前没有封面）',
  )
}

/* ---------- 测评 JSON（导入文件 / 本机记录） ---------- */
const reviewSource = ref<LoadedReviews | null>(null)
const reviewSourceLabel = ref('')
const pendingUnmatched = ref<Array<{ appId: string; title: string }>>([])
const reviewJsonInput = ref<HTMLInputElement | null>(null)
const projectInput = ref<HTMLInputElement | null>(null)

const reviewLoadedCount = computed(() => {
  const source = reviewSource.value
  if (!source) return 0
  return Object.keys(source.reviews).length + source.customGames.length
})

function toReviewSource(parsed: ParsedGameReviewImport): LoadedReviews {
  return { reviews: parsed.reviews, customGames: parsed.customGames ?? [] }
}

function applyParsedReviews(parsed: ParsedGameReviewImport, label: string): boolean {
  const source = toReviewSource(parsed)
  if (Object.keys(source.reviews).length === 0 && source.customGames.length === 0) {
    showToast('这份测评记录里没有游戏数据')
    return false
  }
  reviewSource.value = source
  reviewSourceLabel.value = label
  pendingUnmatched.value = []
  showToast(`已载入测评记录：${Object.keys(source.reviews).length + source.customGames.length} 款（${label}）`)
  return true
}

/** 从 JSON 文本载入测评记录（导入文件与自动化测试共用）。 */
function importReviewJsonText(text: string, label = '测评 JSON'): boolean {
  try {
    return applyParsedReviews(parseGameReviewImport(JSON.parse(text)), label)
  } catch (error) {
    showToast(`导入测评 JSON 失败：${error instanceof Error ? error.message : '格式无效'}`)
    return false
  }
}

async function onReviewJsonChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    importReviewJsonText(await file.text(), file.name)
  } catch (error) {
    showToast(`读取测评 JSON 失败：${error instanceof Error ? error.message : '未知错误'}`)
  }
}

function loadStoredReviews(): void {
  try {
    const reviews = loadGameReviews(window.localStorage)
    const customGames = loadStoredCustomGames(window.localStorage)
    if (Object.keys(reviews).length === 0 && customGames.length === 0) {
      showToast('本机还没有游戏测评记录（先在「游戏测评」页保存或导入测评 JSON）')
      return
    }
    applyParsedReviews({ reviews, customGames, order: null }, '本机测评记录')
  } catch (error) {
    showToast(`读取本机测评记录失败：${error instanceof Error ? error.message : '未知错误'}`)
  }
}

function reviewSourcePayload(): {
  reviews: Record<string, StoredGameReview>
  customGames: StoredCustomGame[]
} | null {
  const source = reviewSource.value
  if (!source) return null
  return { reviews: source.reviews, customGames: source.customGames }
}

function regenerate(): void {
  const source = reviewSource.value
  if (!source) {
    showToast('请先导入测评 JSON 或读取本机测评记录')
    return
  }
  confirmThen('regenerate', () => {
    const previous = project.value
    const next = generateProject({
      reviews: source.reviews,
      customGames: source.customGames,
      images: images.value,
      previous,
      year: previous.year,
      imageFolder: previous.imageFolder,
    })
    project.value = next
    const keep = next.groups.find((group) => group.id === selectedGroupId.value) ?? next.groups[0]
    selectedGroupId.value = keep?.id ?? ''
    selectedCardId.value = keep?.cards[0]?.id ?? ''
    pendingUnmatched.value = []
    void authorizeLocalCovers()
    showToast(
      `已按测评记录重新生成：${next.groups.length} 个类型 / ${next.groups.reduce(
        (sum, group) => sum + group.cards.length,
        0,
      )} 款（已有分组设置、手动卡片、手动断行与封面已保留）`,
    )
  })
}

function mergeReviewsIntoProject(): void {
  const payload = reviewSourcePayload()
  if (!payload) {
    showToast('请先导入测评 JSON 或读取本机测评记录')
    return
  }
  const result = mergeReviews(project.value, payload, images.value)
  pendingUnmatched.value = result.unmatched
  showToast(
    result.unmatched.length > 0
      ? `已更新 ${result.updated} 款；还有 ${result.unmatched.length} 条测评未匹配，可点「加入未匹配」`
      : `已更新 ${result.updated} 款`,
  )
}

function appendUnmatched(): void {
  const payload = reviewSourcePayload()
  if (!payload || pendingUnmatched.value.length === 0) return
  const result = appendUnmatchedReviews(
    project.value,
    pendingUnmatched.value.map((item) => item.appId),
    payload,
    images.value,
  )
  pendingUnmatched.value = []
  void authorizeLocalCovers()
  showToast(
    `已加入 ${result.added} 款${result.createdGroups > 0 ? `，新建 ${result.createdGroups} 个类型` : ''}`,
  )
  if (!project.value.groups.some((group) => group.id === selectedGroupId.value)) {
    selectGroup(project.value.groups[0]?.id ?? '')
  }
}

/* ---------- 项目文件（导出 / 导入 / 重置） ---------- */
function saveProjectToFile(): void {
  if (typeof window.imageLibrary?.saveTextFile !== 'function') {
    showToast('当前环境不支持保存文件')
    return
  }
  void (async () => {
    try {
      const path = await window.imageLibrary.saveTextFile(
        `steam-type-summary-${project.value.year || 'project'}.json`,
        serializeProject(project.value),
      )
      if (path) showToast(`项目已保存：${path}`)
    } catch (error) {
      showToast(`保存项目失败：${error instanceof Error ? error.message : '未知错误'}`)
    }
  })()
}

async function onProjectFileChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    const next = parseProjectFile(await file.text())
    replaceProject(next)
    showToast(
      `已导入项目：${next.groups.length} 个类型 / ${next.groups.reduce(
        (sum, group) => sum + group.cards.length,
        0,
      )} 款`,
    )
  } catch (error) {
    showToast(`导入项目失败：${error instanceof Error ? error.message : '格式无效'}`)
  }
}

function resetToSeed(): void {
  confirmThen('reset', () => {
    replaceProject(createSeedProject())
    showToast('已重置为内置的 2026 类型总结数据')
  })
}

function newEmptyProject(): void {
  confirmThen('new-project', () => {
    replaceProject(createEmptyProject(project.value.year))
    showToast('已新建空项目')
  })
}

/* ---------- 导出 PNG ---------- */
const exportHost = ref<HTMLElement | null>(null)
const exporting = ref(false)
const exportProgress = ref('')
const exportDir = ref(loadExportDir())

function loadExportDir(): string {
  try {
    return window.localStorage.getItem(EXPORT_DIR_STORAGE_KEY) ?? ''
  } catch {
    return ''
  }
}

function saveExportDir(dir: string): void {
  try {
    window.localStorage.setItem(EXPORT_DIR_STORAGE_KEY, dir.trim())
  } catch {
    // 忽略存储失败。
  }
}

async function chooseExportDir(): Promise<void> {
  if (typeof window.imageLibrary?.chooseExportDirectory !== 'function') {
    showToast('当前环境不支持选择导出目录')
    return
  }
  try {
    const picked = await window.imageLibrary.chooseExportDirectory()
    if (!picked) return
    exportDir.value = picked
    saveExportDir(picked)
  } catch (error) {
    showToast(`选择导出目录失败：${error instanceof Error ? error.message : '未知错误'}`)
  }
}

async function ensureExportDir(): Promise<string | null> {
  if (exportDir.value.trim()) return exportDir.value.trim()
  if (typeof window.imageLibrary?.chooseExportDirectory !== 'function') return null
  const picked = await window.imageLibrary.chooseExportDirectory()
  if (!picked) return null
  exportDir.value = picked
  saveExportDir(picked)
  return picked
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result ?? '')
      const comma = result.indexOf(',')
      resolve(comma >= 0 ? result.slice(comma + 1) : result)
    }
    reader.onerror = () => reject(reader.error ?? new Error('读取 PNG 数据失败'))
    reader.readAsDataURL(blob)
  })
}

async function exportGroups(groups: TypeSummaryGroup[], targetOverride?: string): Promise<void> {
  if (exporting.value) return
  if (groups.length === 0) {
    showToast('没有可导出的类型')
    return
  }
  if (typeof window.imageLibrary?.saveSummaryImages !== 'function') {
    showToast('当前环境不支持导出图片（需要在 Tauri 应用中运行）')
    return
  }
  const target = targetOverride ?? (await ensureExportDir())
  if (!target) {
    showToast('需要先选择导出目录')
    return
  }
  exporting.value = true
  try {
    await nextTick()
    const files: SummaryImageFile[] = []
    for (let index = 0; index < groups.length; index += 1) {
      const group = groups[index]
      if (!group) continue
      exportProgress.value = `正在渲染 ${index + 1}/${groups.length}：${group.name}`
      await nextTick()
      const nodes = Array.from(
        exportHost.value?.querySelectorAll<HTMLElement>('.ts-sheet') ?? [],
      )
      const node = nodes.find((element) => element.dataset.groupId === group.id)
      if (!node) {
        showToast(`找不到「${group.name}」的渲染节点`)
        continue
      }
      const blob = await renderSheetToPng(node, 2)
      files.push({
        name: group.fileStem.trim() || group.name,
        dataBase64: await blobToBase64(blob),
      })
      await new Promise<void>((resolve) => window.setTimeout(resolve, 30))
    }
    if (files.length === 0) return
    exportProgress.value = `正在写入 PNG（${files.length} 张）…`
    const result = await window.imageLibrary.saveSummaryImages(target, files)
    if (result.failed.length > 0) {
      showToast(
        `已保存 ${result.saved} 张，失败 ${result.failed.length} 张：${result.failed.join('、')}`,
      )
    } else {
      showToast(`已导出 ${result.saved} 张 PNG 到：${target}`)
    }
  } catch (error) {
    console.error('导出类型总结图失败', error)
    showToast(`导出失败：${error instanceof Error ? error.message : '未知错误'}`)
  } finally {
    exporting.value = false
    exportProgress.value = ''
  }
}

function exportAll(): void {
  void exportGroups(project.value.groups)
}

function exportCurrent(): void {
  const group = currentGroup.value
  if (!group) return
  void exportGroups([group])
}

/* ---------- 预览缩放 ---------- */
const zoom = ref(0.55)
const zoomPinned = ref(false)
const viewport = ref<HTMLElement | null>(null)
const previewSheetWrap = ref<HTMLElement | null>(null)
const previewHeight = ref(0)
let viewportObserver: ResizeObserver | null = null
let sheetObserver: ResizeObserver | null = null

function fitZoom(): void {
  const width = viewport.value?.clientWidth ?? 0
  if (width <= 0) return
  zoom.value = Math.min(1, Math.max(0.3, Math.round(((width - 36) / PREVIEW_SHEET_WIDTH) * 100) / 100))
}

function adjustZoom(delta: number): void {
  zoomPinned.value = true
  zoom.value = Math.min(1.25, Math.max(0.25, Math.round((zoom.value + delta) * 100) / 100))
}

function resetZoom(): void {
  zoomPinned.value = false
  fitZoom()
}

const stageStyle = computed(() => ({
  width: `${Math.ceil(PREVIEW_SHEET_WIDTH * zoom.value)}px`,
  height: `${Math.ceil(previewHeight.value * zoom.value)}px`,
}))

function observePreview(): void {
  sheetObserver?.disconnect()
  const element = previewSheetWrap.value
  if (!element || typeof ResizeObserver === 'undefined') {
    previewHeight.value = element?.offsetHeight ?? 0
    return
  }
  sheetObserver = new ResizeObserver((entries) => {
    for (const entry of entries) previewHeight.value = entry.contentRect.height
  })
  sheetObserver.observe(element)
  previewHeight.value = element.offsetHeight
}

/* ---------- 生命周期与持久化 ---------- */
watch(
  project,
  (value) => {
    saveStoredProject(window.localStorage, value)
  },
  { deep: true },
)

watch(
  () => collectLocalPaths(project.value).join('\n'),
  () => {
    void authorizeLocalCovers()
  },
)

watch(currentGroup, () => {
  void nextTick(observePreview)
})

onMounted(async () => {
  fitZoom()
  if (viewport.value && typeof ResizeObserver !== 'undefined') {
    viewportObserver = new ResizeObserver(() => {
      if (!zoomPinned.value) fitZoom()
    })
    viewportObserver.observe(viewport.value)
  }
  observePreview()
  if (!currentGroup.value && project.value.groups.length > 0) {
    selectGroup(project.value.groups[0].id)
  }
  await authorizeLocalCovers()
  if (project.value.imageFolder.trim()) await refreshImages()
})

onBeforeUnmount(() => {
  viewportObserver?.disconnect()
  sheetObserver?.disconnect()
  if (toastTimer !== null) window.clearTimeout(toastTimer)
  if (armedTimer !== null) window.clearTimeout(armedTimer)
})

// 供自动化验证脚本调用（正常 UI 不需要）。
defineExpose({
  project,
  importReviewJsonText,
  regenerateProject: (): TypeSummaryProject => {
    const source = reviewSource.value
    if (!source) throw new Error('尚未载入测评记录')
    return generateProject({
      reviews: source.reviews,
      customGames: source.customGames,
      images: images.value,
      previous: project.value,
      year: project.value.year,
      imageFolder: project.value.imageFolder,
    })
  },
})
</script>

<template>
  <div class="ts-editor">
    <header class="ts-bar">
      <div class="ts-bar-title">
        <span class="ts-bar-logo">类型总结图</span>
        <span class="ts-bar-sub">{{ project.year }} 年度 · {{ totalCards }} 款 · {{ totalHours }} 小时</span>
      </div>

      <div class="ts-bar-group">
        <span class="ts-bar-label">图片文件夹</span>
        <input
          v-model="project.imageFolder"
          class="ts-input ts-input-path"
          spellcheck="false"
          placeholder="碎片文件夹路径"
          @keydown.enter="refreshImages()"
        />
        <button class="ts-btn" :disabled="loadingImages" @click="chooseImageFolder">选择…</button>
        <button class="ts-btn" :disabled="loadingImages" @click="refreshImages()">
          {{ loadingImages ? '读取中…' : '读取图片' }}
        </button>
      </div>

      <div class="ts-bar-group">
        <button class="ts-btn" title="按 AppID 给还没有封面的卡片匹配文件夹里的图片" @click="autoMatchAllCovers">
          自动匹配封面
        </button>
      </div>

      <div class="ts-bar-group">
        <span class="ts-bar-label">测评 JSON</span>
        <button class="ts-btn" @click="reviewJsonInput?.click()">导入文件…</button>
        <button class="ts-btn" @click="loadStoredReviews">读取本机记录</button>
        <button
          class="ts-btn"
          :class="{ 'ts-btn-armed': armed === 'regenerate' }"
          :disabled="!reviewSource"
          title="用测评记录重新生成全部类型与卡片（保留已有分组设置、手动卡片、手动断行与封面）"
          @click="regenerate"
        >
          {{ armed === 'regenerate' ? '确认重建' : '按测评重建' }}
        </button>
        <button class="ts-btn" :disabled="!reviewSource" @click="mergeReviewsIntoProject">合并更新</button>
        <button v-if="pendingUnmatched.length" class="ts-btn ts-btn-accent" @click="appendUnmatched">
          加入未匹配的 {{ pendingUnmatched.length }} 条
        </button>
        <span v-if="reviewSource" class="ts-bar-hint" :title="reviewSourceLabel">
          已载入 {{ reviewLoadedCount }} 条 · {{ reviewSourceLabel }}
        </span>
      </div>

      <div class="ts-bar-group">
        <button class="ts-btn" title="把当前项目导出为 JSON 文件" @click="saveProjectToFile">保存项目…</button>
        <button class="ts-btn" @click="projectInput?.click()">导入项目…</button>
        <button
          class="ts-btn"
          :class="{ 'ts-btn-armed': armed === 'reset' }"
          title="恢复为内置的 2026 类型总结数据（当前项目会被替换）"
          @click="resetToSeed"
        >
          {{ armed === 'reset' ? '确认重置' : '重置为内置' }}
        </button>
        <button
          class="ts-btn"
          :class="{ 'ts-btn-armed': armed === 'new-project' }"
          @click="newEmptyProject"
        >
          {{ armed === 'new-project' ? '确认新建' : '新建空项目' }}
        </button>
      </div>

      <div class="ts-bar-group ts-bar-export">
        <span class="ts-bar-label">导出目录</span>
        <input
          v-model="exportDir"
          class="ts-input ts-input-path"
          spellcheck="false"
          placeholder="留空则导出时选择…"
          @change="saveExportDir(exportDir)"
        />
        <button class="ts-btn" @click="chooseExportDir">选择…</button>
        <button class="ts-btn ts-btn-primary" :disabled="exporting" @click="exportCurrent">
          {{ exporting ? exportProgress || '导出中…' : '导出当前 PNG' }}
        </button>
        <button class="ts-btn ts-btn-primary" :disabled="exporting" @click="exportAll">导出全部 PNG</button>
      </div>
    </header>

    <div class="ts-main">
      <aside class="ts-side">
        <div class="ts-side-head">
          <span>类型（{{ project.groups.length }}）</span>
          <button class="ts-btn ts-btn-small" @click="addGroup">＋ 新建</button>
        </div>
        <div class="ts-side-list">
          <button
            v-for="group in project.groups"
            :key="group.id"
            class="ts-group-item"
            :class="{ active: group.id === selectedGroupId }"
            @click="selectGroup(group.id)"
          >
            <span class="ts-group-name">{{ group.name }}</span>
            <span class="ts-group-meta">
              {{ group.cards.length }} 款 · {{ groupStats(group).hoursLabel }}h
            </span>
          </button>
        </div>
        <div class="ts-side-hint">
          预览与导出按「时长」降序自动排序：首卡为主推大卡，2 款时自动并排双主推；时长相同按列表顺序。
        </div>
      </aside>

      <section class="ts-preview">
        <div class="ts-preview-head">
          <input
            v-model="groupFileStem"
            class="ts-input ts-input-file"
            spellcheck="false"
            title="导出文件名（不含 .png）"
          />
          <span class="ts-preview-meta">
            {{ currentGroup ? `${currentGroup.cards.length} 款 · ${currentGroupStats?.hoursLabel ?? '0.0'} 小时` : '' }}
          </span>
          <div class="ts-zoom">
            <button class="ts-btn ts-btn-small" title="缩小" @click="adjustZoom(-0.1)">－</button>
            <span class="ts-zoom-val">{{ Math.round(zoom * 100) }}%</span>
            <button class="ts-btn ts-btn-small" title="放大" @click="adjustZoom(0.1)">＋</button>
            <button class="ts-btn ts-btn-small" @click="resetZoom">适应</button>
          </div>
        </div>
        <div ref="viewport" class="ts-preview-viewport">
          <div v-if="currentGroup" class="ts-preview-stage" :style="stageStyle">
            <div ref="previewSheetWrap" class="ts-preview-sheet" :style="{ transform: `scale(${zoom})` }">
              <TypeSummarySheet
                :group="currentGroup"
                :year="project.year"
                :images="images"
                :local-urls="localUrls"
                selectable
                :selected-id="selectedCardId"
                @select-card="selectCard"
              />
            </div>
          </div>
          <div v-else class="ts-empty">还没有类型，点击左侧「新建」添加一个。</div>
        </div>
      </section>

      <aside class="ts-inspector">
        <template v-if="currentGroup">
          <section class="ts-insp-section">
            <h4>类型设置</h4>
            <label class="ts-field">
              <span>类型名</span>
              <input v-model="currentGroup.name" class="ts-input" />
            </label>
            <label class="ts-field">
              <span>页脚类型名</span>
              <input v-model="currentGroup.footerName" class="ts-input" placeholder="如：联机游戏篇" />
            </label>
            <label class="ts-field">
              <span>导出文件名（不含 .png）</span>
              <input v-model="currentGroup.fileStem" class="ts-input" />
            </label>
            <label class="ts-field">
              <span>页脚注脚</span>
              <textarea v-model="currentGroup.note" class="ts-input" rows="2" placeholder="留空则不显示" />
            </label>
            <div class="ts-row">
              <button class="ts-btn" @click="addCard">＋ 添加卡片</button>
              <button
                class="ts-btn ts-btn-danger"
                :class="{ 'ts-btn-armed': armed === `delete-group-${currentGroup.id}` }"
                :disabled="project.groups.length <= 1"
                @click="deleteCurrentGroup"
              >
                {{ armed === `delete-group-${currentGroup.id}` ? '再点确认删除' : '删除该类型' }}
              </button>
            </div>
          </section>

          <section class="ts-insp-section">
            <h4>卡片列表（{{ currentGroup.cards.length }}）</h4>
            <div class="ts-card-list">
              <div
                v-for="(card, index) in currentGroup.cards"
                :key="card.id"
                class="ts-card-row"
                :class="{ active: card.id === selectedCardId }"
              >
                <button class="ts-card-pick" @click="selectCard(card.id)">
                  <span class="ts-card-title">{{ card.title || '未命名游戏' }}</span>
                  <span class="ts-card-meta">
                    {{ card.hours || '0' }}h · {{ card.rec || '未评' }} ·
                    {{ card.rating > 0 ? `${card.rating}/5` : '未评分' }}
                  </span>
                </button>
                <div class="ts-card-ops">
                  <button class="ts-icon-btn" title="上移" :disabled="index === 0" @click="moveCard(index, -1)">↑</button>
                  <button
                    class="ts-icon-btn"
                    title="下移"
                    :disabled="index === currentGroup.cards.length - 1"
                    @click="moveCard(index, 1)"
                  >
                    ↓
                  </button>
                  <button class="ts-icon-btn" title="复制" @click="duplicateCard(index)">⧉</button>
                  <button class="ts-icon-btn ts-icon-danger" title="删除" @click="removeCard(index)">✕</button>
                </div>
              </div>
              <p v-if="currentGroup.cards.length === 0" class="ts-empty-inline">
                还没有卡片，点「添加卡片」，或载入测评 JSON 后「按测评重建」。
              </p>
            </div>
          </section>

          <section v-if="selectedCard" class="ts-insp-section">
            <h4>编辑卡片</h4>
            <label class="ts-field">
              <span>标题（书名号可不写）</span>
              <textarea v-model="selectedCard.title" class="ts-input" rows="2" />
            </label>
            <label class="ts-field">
              <span>标题断行（每行一段，拼起来需等于标题；留空自动拆分中英文）</span>
              <textarea
                :value="selectedCard.breaks.join('\n')"
                class="ts-input"
                rows="2"
                placeholder="如：机战佣兵™VI&#10;境界天火™"
                @input="setBreaks"
              />
            </label>
            <div class="ts-field-grid">
              <label class="ts-field">
                <span>时长（小时）</span>
                <input v-model="selectedCard.hours" class="ts-input" inputmode="decimal" />
              </label>
              <label class="ts-field">
                <span>推荐度</span>
                <select v-model="selectedCard.rec" class="ts-input">
                  <option value="">未评</option>
                  <option v-for="option in RECOMMENDATION_OPTIONS" :key="option" :value="option">
                    {{ option }}
                  </option>
                </select>
              </label>
              <label class="ts-field">
                <span>评分</span>
                <select v-model.number="selectedCard.rating" class="ts-input">
                  <option :value="0">未评分</option>
                  <option v-for="n in [1, 2, 3, 4, 5]" :key="n" :value="n">{{ n }} / 5</option>
                </select>
              </label>
              <label class="ts-field">
                <span>AppID</span>
                <input v-model="selectedCard.appId" class="ts-input" placeholder="可留空" />
              </label>
            </div>
            <label class="ts-field">
              <span>标签（每行一个，全部显示）</span>
              <textarea :value="selectedCard.tags.join('\n')" class="ts-input" rows="2" @input="setTags" />
            </label>
            <label class="ts-field">
              <span>简介（自动缩字适配固定高度）</span>
              <textarea v-model="selectedCard.blurb" class="ts-input" rows="4" />
            </label>
            <label class="ts-check">
              <input v-model="selectedCard.blur" type="checkbox" />
              <span>封面模糊处理（COLOR GAME 等）</span>
            </label>

            <div class="ts-cover-edit">
              <div class="ts-cover-thumb">
                <img
                  v-if="selectedCoverUrl"
                  :src="selectedCoverUrl"
                  :class="{ 'ts-blur-preview': selectedCard.blur }"
                  alt=""
                />
                <span v-else>无封面</span>
              </div>
              <div class="ts-cover-info">
                <div class="ts-cover-path" :title="selectedCoverLabel">{{ selectedCoverLabel }}</div>
                <div class="ts-cover-actions">
                  <button class="ts-btn ts-btn-small" @click="pickCoverFromFolder">从文件夹选…</button>
                  <button class="ts-btn ts-btn-small" @click="pickCoverFromLocal">本地图片…</button>
                  <button class="ts-btn ts-btn-small" @click="autoCover">按 AppID 匹配</button>
                  <button class="ts-btn ts-btn-small" @click="clearCover">清除</button>
                </div>
                <label class="ts-field ts-field-tight">
                  <span>文件夹相对路径</span>
                  <input
                    :value="selectedCard.cover.file ?? ''"
                    class="ts-input"
                    spellcheck="false"
                    placeholder="如 联机/2622380.jpg"
                    @input="setCoverFile"
                  />
                </label>
                <label class="ts-field ts-field-tight">
                  <span>本地图片路径</span>
                  <input
                    :value="selectedCard.cover.localPath ?? ''"
                    class="ts-input"
                    spellcheck="false"
                    placeholder="C:\...\xxx.jpg"
                    @input="setCoverLocalPath"
                  />
                </label>
              </div>
            </div>
          </section>
        </template>
        <div v-else class="ts-empty">请在左侧选择一个类型。</div>
      </aside>
    </div>

    <!-- 导出用离屏成品：与预览同一套组件、不缩放；导出时按 data-group-id 找到对应节点 -->
    <div ref="exportHost" class="ts-export-host" aria-hidden="true">
      <TypeSummarySheet
        v-for="group in project.groups"
        :key="`export-${group.id}`"
        :group="group"
        :year="project.year"
        :images="images"
        :local-urls="localUrls"
      />
    </div>

    <!-- 文件夹封面选择器 -->
    <div v-if="pickerOpen && selectedCard" class="ts-modal-backdrop" @click.self="pickerOpen = false">
      <div class="ts-modal" role="dialog" aria-modal="true" aria-label="从图片文件夹选择封面">
        <header class="ts-modal-head">
          <h3>选择封面 · {{ selectedCard.title || '未命名游戏' }}</h3>
          <button class="ts-icon-btn" title="关闭" @click="pickerOpen = false">✕</button>
        </header>
        <div v-if="images.length" class="ts-picker-grid">
          <button
            v-for="image in images"
            :key="image.relativePath"
            class="ts-picker-item"
            :class="{ active: selectedCard.cover.file === image.relativePath }"
            :title="image.relativePath"
            @click="chooseFolderCover(image)"
          >
            <img :src="image.fileUrl" :alt="image.name" loading="lazy" />
            <span>{{ image.relativePath }}</span>
          </button>
        </div>
        <p v-else class="ts-empty-inline ts-modal-empty">
          图片文件夹里还没有图片，请先在顶部读取图片文件夹（{{ project.imageFolder }}）。
        </p>
      </div>
    </div>

    <input
      ref="reviewJsonInput"
      type="file"
      accept=".json,application/json"
      hidden
      @change="onReviewJsonChange"
    />
    <input
      ref="projectInput"
      type="file"
      accept=".json,application/json"
      hidden
      @change="onProjectFileChange"
    />

    <div v-if="toast" class="ts-toast" role="status">{{ toast }}</div>
  </div>
</template>

<style scoped>
.ts-editor {
  display: flex;
  flex-direction: column;
  height: calc(100vh - 57px);
  min-height: 640px;
  background: var(--app-background, #101827);
  color: var(--text-primary, #e5e7eb);
  position: relative;
  overflow: hidden;
}
.ts-editor-hint {
  display: none;
}
</style>
