import { describe, expect, it } from 'vitest'
import type { ImageAsset } from '../common/contracts/image-library'
import { bestCoverByAppId, coverScore, steamLibraryCoverUrl } from './cover'

function image(overrides: Partial<ImageAsset>): ImageAsset {
  return {
    name: 'library_600x900.jpg',
    absolutePath: 'C:\\images\\library_600x900.jpg',
    fileUrl: 'local-image://file/library_600x900.jpg',
    extension: '.jpg',
    sizeBytes: 1024,
    relativePath: 'library_600x900.jpg',
    groupName: 'library_600x900',
    appId: '10',
    appName: '示例游戏',
    ...overrides,
  }
}

describe('coverScore', () => {
  it('竖版封面比宽幅图和背景图更适合当封面', () => {
    expect(coverScore('library_600x900_2x.jpg')).toBeGreaterThan(
      coverScore('library_600x900.jpg'),
    )
    expect(coverScore('library_600x900.jpg')).toBeGreaterThan(coverScore('library_capsule.jpg'))
    expect(coverScore('library_capsule.jpg')).toBeGreaterThan(coverScore('library_header.jpg'))
    expect(coverScore('library_header.jpg')).toBeGreaterThan(coverScore('header.jpg'))
    expect(coverScore('header.jpg')).toBeGreaterThan(coverScore('library_hero.jpg'))
  })

  it('徽标和模糊背景不能当封面', () => {
    expect(coverScore('logo.png')).toBe(0)
    expect(coverScore('logo_schinese.png')).toBe(0)
    expect(coverScore('library_hero_blur.jpg')).toBe(0)
    expect(coverScore('library_hero_blur_schinese.jpg')).toBe(0)
  })

  it('同类型资源优先中文变体', () => {
    expect(coverScore('library_600x900_schinese.jpg')).toBeGreaterThan(
      coverScore('library_600x900.jpg'),
    )
  })
})

describe('bestCoverByAppId', () => {
  it('每个 AppID 只保留分数最高的封面，并跳过没有落地地址的图片', () => {
    const covers = bestCoverByAppId([
      image({ name: 'header.jpg', fileUrl: 'local-image://file/header.jpg' }),
      image({ name: 'library_600x900_schinese.jpg', fileUrl: 'local-image://file/best.jpg' }),
      image({
        name: 'library_600x900_2x.jpg',
        fileUrl: '',
        absolutePath: 'C:\\images\\library_600x900_2x.jpg',
      }),
      image({ name: 'logo.png', fileUrl: 'local-image://file/logo.png' }),
      image({ appId: '20', name: 'library_capsule.jpg', fileUrl: 'local-image://file/capsule.jpg' }),
    ])

    expect(covers.get('10')?.fileUrl).toBe('local-image://file/best.jpg')
    expect(covers.get('20')?.fileUrl).toBe('local-image://file/capsule.jpg')
    expect(covers.size).toBe(2)
  })
})

describe('steamLibraryCoverUrl', () => {
  it('指向 Steam CDN 的竖版封面', () => {
    expect(steamLibraryCoverUrl('730')).toBe(
      'https://cdn.cloudflare.steamstatic.com/steam/apps/730/library_600x900.jpg',
    )
  })
})
