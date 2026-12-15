import type { ImageAsset } from '../common/contracts/image-library.js'

// Steam appcache 里同一款游戏会派生多张资源：竖版封面、宽幅图、背景、徽标、
// 语言变体、_2x、_blur 等。封面列只适合竖版封面，用文件名前缀打分挑最合适的那张。
const COVER_ASSET_SCORES: ReadonlyArray<readonly [string, number]> = [
  ['library_600x900_2x', 100],
  ['library_600x900', 90],
  ['library_capsule', 70],
  ['library_header', 40],
  ['header', 30],
  ['library_hero', 20],
]

/** 0 表示不能当封面（徽标、模糊背景）。 */
export function coverScore(fileName: string): number {
  const name = fileName.toLocaleLowerCase()
  if (name.includes('_blur') || name.startsWith('logo')) return 0

  for (const [prefix, score] of COVER_ASSET_SCORES) {
    if (!name.startsWith(prefix)) continue
    // 同类资源有中文变体时优先用中文，和 Steam 客户端里看到的一致。
    return name.includes('_schinese') ? score + 1 : score
  }

  return 0
}

/** 每个 AppID 挑出最清晰的封面资源，扫描结果里没有可用封面时不会出现该 AppID。 */
export function bestCoverByAppId(images: readonly ImageAsset[]): Map<string, ImageAsset> {
  const covers = new Map<string, ImageAsset>()

  for (const image of images) {
    if (!image.appId || !image.fileUrl) continue

    const score = coverScore(image.name)
    if (score === 0) continue

    const current = covers.get(image.appId)
    if (current && score <= coverScore(current.name)) continue

    covers.set(image.appId, image)
  }

  return covers
}

/** 本地缓存被 Steam 清理（例如 library_capsule 变体）时用它兜底，封面不会空白。 */
export function steamLibraryCoverUrl(appId: string): string {
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/library_600x900.jpg`
}
