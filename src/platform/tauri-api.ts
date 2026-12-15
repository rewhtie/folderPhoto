import { convertFileSrc, invoke } from '@tauri-apps/api/core'
import { open, save } from '@tauri-apps/plugin-dialog'
import { writeFile } from '@tauri-apps/plugin-fs'
import type { Collections } from '../shared/collections/model'
import type { ScanImagesResult } from '../shared/common/contracts/image-library'
import type { OwnedGamesResult } from '../shared/common/contracts/owned-games'
import type { TierList } from '../shared/tier-list/model'
import type {
  AchievementResult,
  CacheIconsResult,
  DesktopApi,
  ExportResult,
  PickedLocalImageFile,
  SaveSummaryImagesResult,
  SteamCollection,
  SteamSettings,
} from './desktop-api'

function localImageUrl(path: string): string {
  return convertFileSrc(path, 'steam-image')
}

function localPathFromImageUrl(url: string): string | null {
  try {
    const parsed = new URL(url)
    const isCustomProtocol = parsed.protocol === 'steam-image:'
    const isProtocolHost =
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      parsed.hostname === 'steam-image.localhost'
    if (!isCustomProtocol && !isProtocolHost) return null

    let path = decodeURIComponent(parsed.pathname)
    if (/^\/[a-zA-Z]:[\\/]/.test(path)) path = path.slice(1)

    // Rust 侧 canonicalize() 返回的是 \\?\C:\... 扩展前缀，原样回传会找不到文件；
    // 先还原 UNC 路径，再剥掉扩展前缀和正斜杠写法。
    path = path
      .replace(/^\\\\\?\\UNC\\/i, '\\\\')
      .replace(/^\\\\\?\\/, '')
      .replace(/^\/\/\?\//, '')

    return path || null
  } catch {
    return null
  }
}

function selectedPaths(value: string | string[] | null): string[] {
  if (value === null) return []
  return Array.isArray(value) ? value : [value]
}

function scanWithLocalUrls(result: ScanImagesResult): ScanImagesResult {
  return {
    images: result.images.map((image) => ({
      ...image,
      fileUrl: localImageUrl(image.absolutePath),
    })),
  }
}

export function createTauriDesktopApi(): DesktopApi {
  return {
    async scanImages(directoryPath, options) {
      const result = await invoke<ScanImagesResult>('scan_images', {
        directoryPath,
        options: options ?? {},
      })
      return scanWithLocalUrls(result)
    },

    async loadGameImages(appId) {
      const result = await invoke<ScanImagesResult>('load_game_images', { appId })
      return scanWithLocalUrls(result)
    },

    loadSteamCollections(librarycacheDir) {
      return invoke<SteamCollection[]>('load_steam_collections', { librarycacheDir })
    },

    async selectDirectory() {
      const selected = await open({ directory: true, multiple: false })
      return typeof selected === 'string' ? selected : null
    },

    loadCollections() {
      return invoke<Collections>('load_collections')
    },

    saveCollections(collections) {
      return invoke('save_collections', { collections })
    },

    chooseExportDirectory() {
      return invoke<string | null>('choose_export_directory')
    },

    exportImages(targetDirectory, images) {
      return invoke<ExportResult>('export_images', { targetDirectory, images })
    },

    async saveCollage(buffer, suggestedName) {
      const extension = suggestedName.toLowerCase().endsWith('.jpg')
        || suggestedName.toLowerCase().endsWith('.jpeg')
        ? ['jpg', 'jpeg']
        : ['png']
      const path = await save({
        defaultPath: suggestedName,
        filters: [{ name: extension[0].toUpperCase(), extensions: extension }],
      })
      if (!path) return null
      await writeFile(path, new Uint8Array(buffer))
      return path
    },

    async pickLocalImages(options) {
      const selected = await open({
        directory: false,
        multiple: options?.multiple ?? true,
        filters: [{
          name: '图片',
          extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'],
        }],
      })
      const paths = selectedPaths(selected)
      if (paths.length === 0) return null
      const authorized = await invoke<string[]>('authorize_local_images', { paths })
      return authorized.map(localImageUrl)
    },

    async restoreLocalImageUrls(urls) {
      const restored: Record<string, string> = {}
      await Promise.all(
        [...new Set(urls)].map(async (url) => {
          const path = localPathFromImageUrl(url)
          if (!path) return
          try {
            const [authorized] = await invoke<string[]>('authorize_local_images', { paths: [path] })
            if (authorized) {
              restored[url] = `${localImageUrl(authorized)}?restored=${Date.now()}`
            }
          } catch {
            // 文件已移动或删除时保留原记录，不影响其他封面恢复。
          }
        }),
      )
      return restored
    },

    async scanImageFolder(directoryPath) {
      const result = await invoke<ScanImagesResult>('scan_image_folder', { directoryPath })
      return scanWithLocalUrls(result)
    },

    async pickLocalImageFiles(options) {
      const selected = await open({
        directory: false,
        multiple: options?.multiple ?? true,
        filters: [{
          name: '图片',
          extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'],
        }],
      })
      const paths = selectedPaths(selected)
      if (paths.length === 0) return null
      try {
        const authorized = await invoke<string[]>('authorize_local_images', { paths })
        return paths.map<PickedLocalImageFile>((path, index) => {
          const canonical = authorized[index] ?? path
          return {
            path,
            url: localImageUrl(canonical),
            name: path.split(/[\\/]/).pop() ?? 'image',
          }
        })
      } catch {
        // 混入已删除路径时整批授权会失败，交给上层提示重新选择。
        return null
      }
    },

    async authorizeLocalImagePaths(paths) {
      const unique = [...new Set(paths.map((path) => path.trim()).filter(Boolean))]
      const urls: Record<string, string> = {}
      if (unique.length === 0) return urls
      try {
        const authorized = await invoke<string[]>('authorize_local_images', { paths: unique })
        unique.forEach((path, index) => {
          urls[path] = localImageUrl(authorized[index] ?? path)
        })
        return urls
      } catch {
        // 多半是某个封面路径已失效：逐个重试，保住仍然存在的封面。
        await Promise.all(
          unique.map(async (path) => {
            try {
              const [authorized] = await invoke<string[]>('authorize_local_images', { paths: [path] })
              if (authorized) urls[path] = localImageUrl(authorized)
            } catch {
              // 忽略失效路径。
            }
          }),
        )
        return urls
      }
    },

    saveSummaryImages(targetDirectory, files) {
      return invoke<SaveSummaryImagesResult>('save_summary_images', { targetDirectory, files })
    },

    async saveTextFile(suggestedName, content) {
      const isMarkdown = suggestedName.toLowerCase().endsWith('.md')
      const extensions = isMarkdown ? ['md'] : ['json']
      const path = await save({
        defaultPath: suggestedName,
        filters: [{ name: isMarkdown ? 'Markdown' : 'JSON', extensions }],
      })
      if (!path) return null
      await writeFile(path, new TextEncoder().encode(content))
      return path
    },

    loadSettings() {
      return invoke<SteamSettings>('load_settings')
    },

    saveSettings(settings) {
      return invoke<void>('save_settings', { settings })
    },

    fetchApiAchievements(appId) {
      return invoke<AchievementResult & { error?: string }>('fetch_api_achievements', { appId })
    },

    cacheAchievementIcons(appId, gameName, icons) {
      return invoke<CacheIconsResult>('cache_achievement_icons', { appId, gameName, icons })
    },

    openAchievementCacheDir(appId, gameName) {
      return invoke<void>('open_achievement_cache_dir', { appId, gameName })
    },

    fetchOwnedGames(force) {
      return invoke<OwnedGamesResult>('fetch_owned_games', { force: force ?? false })
    },

    loadTierList() {
      return invoke<TierList>('load_tier_list')
    },

    saveTierList(list) {
      return invoke<void>('save_tier_list', { list })
    },
  }
}
