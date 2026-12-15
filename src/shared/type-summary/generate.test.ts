import { describe, expect, it } from 'vitest'
import type { ImageAsset } from '../common/contracts/image-library'
import type { StoredGameReview } from '../game-review/model'
import {
  appendUnmatchedReviews,
  autoMatchCovers,
  generateProject,
  groupKeyForReview,
  groupKeyOf,
  hoursFromDuration,
  mergeReviews,
  splitExperience,
  typeLabels,
} from './generate'
import type { TypeSummaryCard, TypeSummaryProject } from './model'

function image(relativePath: string, appId = ''): ImageAsset {
  const name = relativePath.split('/').pop() ?? relativePath
  return {
    name,
    absolutePath: `C:\\碎片\\${relativePath.replace(/\//g, '\\')}`,
    fileUrl: '',
    extension: '.jpg',
    sizeBytes: 1,
    relativePath,
    groupName: relativePath.split('/')[0] ?? '',
    appId,
    appName: '',
  }
}

function review(partial: Partial<StoredGameReview> = {}): StoredGameReview {
  return {
    appName: 'Game',
    type: [],
    experience: '',
    duration: '10',
    rating: 0,
    recommendation: '',
    coverBlurred: false,
    ...partial,
  }
}

function card(partial: Partial<TypeSummaryCard>): TypeSummaryCard {
  return {
    id: 'card-x',
    appId: '',
    title: '',
    breaks: [],
    tags: [],
    hours: '0',
    rec: '',
    rating: 0,
    blurb: '',
    blur: false,
    cover: {},
    ...partial,
  }
}

describe('splitExperience', () => {
  it('按 Q：拆出亮点与短板', () => {
    expect(splitExperience('唯一联机魂游。\nQ：节奏快、萌新不友好')).toEqual({
      blurb: '唯一联机魂游。',
      short: '节奏快、萌新不友好',
    })
    expect(splitExperience('亮点一\n亮点二\nQ: 短板')).toEqual({
      blurb: '亮点一\n亮点二',
      short: '短板',
    })
  })

  it('只有亮点时 short 为空；只有 Q：时整段当亮点', () => {
    expect(splitExperience('只有亮点')).toEqual({ blurb: '只有亮点', short: '' })
    expect(splitExperience('Q：只有短板')).toEqual({ blurb: '只有短板', short: '' })
    expect(splitExperience('  ')).toEqual({ blurb: '', short: '' })
  })
})

describe('typeLabels / groupKeyForReview', () => {
  it('标签按玩法优先顺序取前 3 个', () => {
    expect(typeLabels(['card', 'multiplayer', 'roguelike'])).toEqual(['卡牌', '肉鸽', '联机'])
    expect(typeLabels(['butter', 'card'])).toEqual(['卡牌', '黄油'])
    expect(typeLabels(['casual', 'multiplayer', 'roguelike', 'puzzle'])).toEqual([
      '肉鸽',
      '联机',
      '解谜',
    ])
    expect(typeLabels(['unknown-token'])).toEqual(['unknown-token'])
  })

  it('按测评类型决定归属分组', () => {
    expect(groupKeyForReview(['butter', 'card'])).toBe('color')
    expect(groupKeyForReview(['galgame', 'visualNovel'])).toBe('galgame')
    expect(groupKeyForReview(['multiplayer', 'soulslike'])).toBe('online')
    expect(groupKeyForReview(['soulslike'])).toBe('souls')
    expect(groupKeyForReview(['card'])).toBe('roguelike-card')
    expect(groupKeyForReview(['roguelike'])).toBe('roguelike-card')
    expect(groupKeyForReview(['metroidvania'])).toBe('metroidvania')
    expect(groupKeyForReview(['action'])).toBe('action')
    expect(groupKeyForReview([])).toBe('other')
  })
})

describe('hoursFromDuration', () => {
  it('清洗时长文本', () => {
    expect(hoursFromDuration('2622380', '144.3')).toBe('144.3')
    expect(hoursFromDuration('1293820', '30~')).toBe('30')
    expect(hoursFromDuration('1293820', '15 小时')).toBe('15')
  })

  it('游戏王 Master Duel 按 2026 年差值记 2.7 小时', () => {
    expect(hoursFromDuration('1449850', '1140.7')).toBe('2.7')
  })
})

describe('generateProject', () => {
  const images = [
    image('联机/2622380.jpg', '2622380'),
    image('color/2997980.jpg', '2997980'),
    image('galgame/1293820.jpg', '1293820'),
    image('galgame/79b796e240e8fe4baf0061fc155bd741.jpg', ''),
  ]

  const previous: TypeSummaryProject = {
    version: 1,
    year: '2026',
    imageFolder: 'D:\\碎片',
    groups: [
      {
        id: 'group-online',
        name: '联机（改名）',
        fileStem: '01-联机游戏',
        footerName: '联机篇',
        note: '旧注脚',
        cards: [
          card({
            id: 'card-2622380',
            appId: '2622380',
            title: '旧标题',
            breaks: ['旧', '标题'],
            tags: ['旧标签'],
            hours: '1',
            rec: 'C',
            rating: 1,
            blurb: '旧简介',
            cover: { file: '联机/2622380.jpg' },
          }),
          card({ id: 'card-manual', appId: '999', title: '手动卡', hours: '5' }),
        ],
      },
      {
        id: 'group-galgame',
        name: 'galgame',
        fileStem: '06-galgame',
        footerName: 'galgame 篇',
        note: '',
        cards: [
          card({
            id: 'card-hash-79b7',
            appId: '',
            title: '十三机兵防卫圈',
            hours: '30',
            cover: { file: 'galgame/79b796e240e8fe4baf0061fc155bd741.jpg' },
          }),
        ],
      },
    ],
  }

  const reviews: Record<string, StoredGameReview> = {
    '2622380': review({
      appName: '艾尔登法环 黑夜君临',
      type: ['multiplayer', 'soulslike'],
      experience: '唯一联机魂游。\nQ：节奏快',
      duration: '144.3',
      rating: 3,
      recommendation: 'S+',
    }),
    '2997980': review({
      appName: '乡间拾趣夏日谈',
      type: ['butter', 'casual'],
      experience: '种田很治愈',
      duration: '12.3',
      rating: 5,
      recommendation: 'S+',
    }),
    '1293820': review({
      appName: '你和她和她的恋爱。',
      type: ['galgame', 'visualNovel'],
      experience: '剧情不错',
      duration: '15',
      rating: 4,
      recommendation: 'B',
    }),
  }

  const project = generateProject({ reviews, images, previous })

  it('只生成有内容的模板分组，顺序按模板；保留旧分组名称与注脚', () => {
    expect(project.groups.map(groupKeyOf)).toEqual(['online', 'galgame', 'color'])
    const online = project.groups[0]
    expect(online.name).toBe('联机（改名）')
    expect(online.note).toBe('旧注脚')
    expect(online.footerName).toBe('联机篇')
    expect(project.year).toBe('2026')
    expect(project.imageFolder).toBe('D:\\碎片')
  })

  it('已有卡片保留标题 / 断行 / 封面，文本与数值来自测评记录', () => {
    const online = project.groups[0]
    const target = online.cards.find((item) => item.appId === '2622380')!
    expect(target.title).toBe('旧标题')
    expect(target.breaks).toEqual(['旧', '标题'])
    expect(target.cover).toEqual({ file: '联机/2622380.jpg' })
    expect(target.hours).toBe('144.3')
    expect(target.rec).toBe('S+')
    expect(target.rating).toBe(3)
    expect(target.tags).toEqual(['联机', '魂系'])
    expect(target.blurb).toBe('唯一联机魂游。')
  })

  it('手动卡片（测评记录之外）保留在原分组末尾', () => {
    const online = project.groups[0]
    expect(online.cards.map((item) => item.title)).toEqual(['旧标题', '手动卡'])
    const galgame = project.groups.find((group) => groupKeyOf(group) === 'galgame')!
    expect(galgame.cards.map((item) => item.title)).toEqual(['你和她和她的恋爱。', '十三机兵防卫圈'])
  })

  it('COLOR GAME 自动模糊、自动匹配封面、生成卡片按时长降序', () => {
    const color = project.groups.find((group) => groupKeyOf(group) === 'color')!
    expect(color.cards).toHaveLength(1)
    const item = color.cards[0]
    expect(item.blur).toBe(true)
    expect(item.cover.file).toBe('color/2997980.jpg')
    expect(item.tags).toEqual(['休闲', '黄油'])
    expect(item.hours).toBe('12.3')
  })
})

describe('mergeReviews', () => {
  const images = [image('联机/2622380.jpg', '2622380')]
  const base: TypeSummaryProject = {
    version: 1,
    year: '2026',
    imageFolder: 'D:\\碎片',
    groups: [
      {
        id: 'group-online',
        name: '联机游戏',
        fileStem: '01-联机游戏',
        footerName: '联机游戏篇',
        note: '',
        cards: [card({ id: 'card-2622380', appId: '2622380', title: '旧标题', hours: '1' })],
      },
    ],
  }

  it('更新已有卡片，未匹配的测评记录返回在 unmatched', () => {
    const project: TypeSummaryProject = JSON.parse(JSON.stringify(base))
    const result = mergeReviews(
      project,
      {
        reviews: {
          '2622380': review({
            appName: '新名字',
            type: ['multiplayer'],
            experience: '新亮点\nQ：新短板',
            duration: '144.3',
            rating: 5,
            recommendation: 'S',
          }),
          '555': review({ appName: '新游戏', type: ['puzzle'] }),
        },
        customGames: [],
      },
      images,
    )
    expect(result.updated).toBe(1)
    expect(result.unmatched).toEqual([{ appId: '555', title: '新游戏' }])
    const target = project.groups[0].cards[0]
    expect(target).toMatchObject({
      title: '新名字',
      hours: '144.3',
      rec: 'S',
      rating: 5,
      blurb: '新亮点',
      tags: ['联机'],
      cover: { file: '联机/2622380.jpg' },
    })
  })

  it('customGames 也会被合并', () => {
    const project: TypeSummaryProject = JSON.parse(JSON.stringify(base))
    const result = mergeReviews(
      project,
      {
        reviews: {},
        customGames: [
          {
            appId: 'custom-1',
            appName: '自定义游戏',
            review: {
              type: ['card'],
              experience: '自定义体验',
              duration: '3.5',
              rating: 4,
              recommendation: 'A',
              coverBlurred: false,
            },
          },
        ],
      },
      images,
    )
    expect(result.updated).toBe(0)
    expect(result.unmatched).toEqual([{ appId: 'custom-1', title: '自定义游戏' }])
  })
})

describe('appendUnmatchedReviews', () => {
  const images = [image('解谜/1052990.jpg', '1052990')]
  const project: TypeSummaryProject = {
    version: 1,
    year: '2026',
    imageFolder: 'D:\\碎片',
    groups: [
      {
        id: 'group-online',
        name: '联机游戏',
        fileStem: '01-联机游戏',
        footerName: '联机游戏篇',
        note: '',
        cards: [],
      },
      {
        id: 'group-color',
        name: 'COLOR GAME',
        fileStem: '11-COLOR-GAME',
        footerName: 'COLOR GAME 篇',
        note: '',
        cards: [],
      },
    ],
  }

  it('按类型插入新卡片，并补建缺失的模板分组（保持模板顺序）', () => {
    const target: TypeSummaryProject = JSON.parse(JSON.stringify(project))
    const result = appendUnmatchedReviews(
      target,
      ['1052990'],
      {
        reviews: {
          '1052990': review({
            appName: '怪兽远征',
            type: ['puzzle'],
            experience: '地图解谜',
            duration: '41.6',
            rating: 5,
            recommendation: 'A+',
          }),
        },
      },
      images,
    )
    expect(result).toEqual({ added: 1, createdGroups: 1 })
    expect(target.groups.map(groupKeyOf)).toEqual(['online', 'puzzle', 'color'])
    const puzzle = target.groups[1]
    expect(puzzle.name).toBe('解谜游戏')
    expect(puzzle.cards[0]).toMatchObject({
      appId: '1052990',
      title: '怪兽远征',
      hours: '41.6',
      rec: 'A+',
      cover: { file: '解谜/1052990.jpg' },
    })
  })

  it('已有分组直接追加并按小时排序；重复 appId 不重复添加', () => {
    const target: TypeSummaryProject = JSON.parse(JSON.stringify(project))
    target.groups[0].cards = [card({ id: 'card-a', appId: 'a', hours: '100' })]
    const source = {
      reviews: {
        'b': review({ appName: 'B', type: ['multiplayer'], duration: '5' }),
        'a': review({ appName: 'A', type: ['multiplayer'], duration: '10' }),
      },
    }
    const result = appendUnmatchedReviews(target, ['a', 'b'], source, images)
    expect(result).toEqual({ added: 1, createdGroups: 0 })
    expect(target.groups[0].cards.map((item) => item.appId)).toEqual(['a', 'b'])
    expect(target.groups[0].cards[0].hours).toBe('100')
  })
})

describe('autoMatchCovers', () => {
  it('只补没有封面的卡片', () => {
    const project: TypeSummaryProject = {
      version: 1,
      year: '2026',
      imageFolder: 'D:\\碎片',
      groups: [
        {
          id: 'group-online',
          name: '联机游戏',
          fileStem: '01-联机游戏',
          footerName: '联机游戏篇',
          note: '',
          cards: [
            card({ id: 'a', appId: '2622380' }),
            card({ id: 'b', appId: '2622380', cover: { localPath: 'C:\\x.jpg' } }),
            card({ id: 'c', appId: '000' }),
          ],
        },
      ],
    }
    const matched = autoMatchCovers(project, [image('联机/2622380.jpg', '2622380')])
    expect(matched).toBe(1)
    expect(project.groups[0].cards[0].cover.file).toBe('联机/2622380.jpg')
    expect(project.groups[0].cards[1].cover).toEqual({ localPath: 'C:\\x.jpg' })
    expect(project.groups[0].cards[2].cover).toEqual({})
  })
})
