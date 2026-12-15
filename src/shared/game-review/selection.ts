import type { ImageAsset } from '../common/contracts/image-library.js'
import type { GameReviewItem } from './model.js'
import { bestCoverByAppId } from './cover.js'

export function selectedGamesForReview(
  images: ImageAsset[],
  selectedPaths: ReadonlySet<string>,
): GameReviewItem[] {
  // 封面和"选中了哪张图"解耦：只在选中的 AppID 里找游戏，
  // 封面统一取该游戏当前最清晰的竖版资源，避免 header/徽标/模糊图被当成封面。
  const covers = bestCoverByAppId(images)
  const games = new Map<string, GameReviewItem>()

  for (const image of images) {
    if (!image.appId || !selectedPaths.has(image.absolutePath)) continue

    const existing = games.get(image.appId)
    if (existing) {
      if (existing.appName === existing.appId && image.appName) {
        existing.appName = image.appName
      }
      continue
    }

    games.set(image.appId, {
      appId: image.appId,
      appName: image.appName || image.appId,
      coverUrl: covers.get(image.appId)?.fileUrl ?? image.fileUrl,
    })
  }

  return [...games.values()]
}
