import type { Collections } from '../shared/collections/model.js'
import type {
  ScanImagesOptions,
  ScanImagesResult,
  SelectDirectoryResult,
} from '../shared/common/contracts/image-library.js'
import type { OwnedGamesResult } from '../shared/common/contracts/owned-games.js'
import type { TierList } from '../shared/tier-list/model.js'

export interface ExportResult {
  copied: number
  skipped: number
  failed: string[]
}

export interface ExportImage {
  path: string
  /** 导出文件名（不含扩展名），例如「哈迪斯_封面图片」 */
  name?: string
}

export interface PickedLocalImageFile {
  /** 用户选择的原始绝对路径。 */
  path: string
  /** 授权后可直接用于 <img src> 的 URL。 */
  url: string
  /** 文件名（含扩展名）。 */
  name: string
}

export interface SummaryImageFile {
  /** 输出文件名（不含扩展名，后端会补 .png）。 */
  name: string
  /** PNG 数据的 base64（可带 data: 前缀）。 */
  dataBase64: string
}

export interface SaveSummaryImagesResult {
  saved: number
  failed: string[]
}

export interface SteamCollection {
  name: string
  appIds: string[]
}

export interface SteamSettings {
  apiKey: string
  steamId: string
}

export interface Achievement {
  id: string
  name: string
  description: string
  iconUrl: string
  iconGrayUrl: string
  achieved: boolean
  unlockTime: number | null
}

export interface AchievementResult {
  source: 'local' | 'api'
  achievements: Achievement[]
}

export interface AchievementIcon {
  id: string
  iconUrl: string
  iconGrayUrl: string
}

export interface CacheIconsResult {
  cached: number
  skipped: number
  failed: number
  directory: string
}

export interface DesktopApi {
  scanImages(directoryPath: string, options?: ScanImagesOptions): Promise<ScanImagesResult>
  loadGameImages(appId: string): Promise<ScanImagesResult>
  loadSteamCollections(librarycacheDir: string): Promise<SteamCollection[]>
  selectDirectory(): Promise<SelectDirectoryResult>
  loadCollections(): Promise<Collections>
  saveCollections(collections: Collections): Promise<void>
  chooseExportDirectory(): Promise<string | null>
  exportImages(targetDirectory: string, images: ExportImage[]): Promise<ExportResult>
  saveCollage(buffer: ArrayBuffer, suggestedName: string): Promise<string | null>
  /** 扫描任意图片文件夹（不按 Steam librarycache 前缀过滤），用于类型总结图素材。 */
  scanImageFolder(directoryPath: string): Promise<ScanImagesResult>
  /** 选择本地图片并授权访问，返回原始路径与可用 URL。 */
  pickLocalImageFiles(options?: { multiple?: boolean }): Promise<PickedLocalImageFile[] | null>
  /** 把本地图片路径批量授权为可显示的 URL（用于持久化的封面路径）。 */
  authorizeLocalImagePaths(paths: string[]): Promise<Record<string, string>>
  /** 把 PNG 保存到指定目录；同名覆盖。 */
  saveSummaryImages(targetDirectory: string, files: SummaryImageFile[]): Promise<SaveSummaryImagesResult>
  /** 弹出保存对话框并写入文本文件（项目 JSON 等），返回保存路径或 null。 */
  saveTextFile(suggestedName: string, content: string): Promise<string | null>
  pickLocalImages(options?: { multiple?: boolean }): Promise<string[] | null>
  restoreLocalImageUrls(urls: string[]): Promise<Record<string, string>>
  loadSettings(): Promise<SteamSettings>
  saveSettings(settings: SteamSettings): Promise<void>
  fetchApiAchievements(appId: string): Promise<AchievementResult & { error?: string }>
  cacheAchievementIcons(
    appId: string,
    gameName: string,
    icons: AchievementIcon[],
  ): Promise<CacheIconsResult>
  openAchievementCacheDir(appId: string, gameName: string): Promise<void>
  fetchOwnedGames(force?: boolean): Promise<OwnedGamesResult>
  loadTierList(): Promise<TierList>
  saveTierList(list: TierList): Promise<void>
}
