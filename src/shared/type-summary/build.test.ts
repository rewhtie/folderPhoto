import { describe, expect, it } from 'vitest'
import type { ImageAsset } from '../common/contracts/image-library'
import {
  autoMatchCoverFile,
  cardBadge,
  findImageByPath,
  footerLeft,
  footerRight,
  groupStats,
  groupSubLine,
  indexImagesByPath,
  isUnrated,
  normalizeRelativePath,
  recLabel,
  sortCardsByHours,
  splitTitle,
  titleLayout,
} from './build'
import { createEmptyCard, type TypeSummaryCard } from './model'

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

function card(partial: Partial<TypeSummaryCard>): TypeSummaryCard {
  return createEmptyCard(partial)
}

describe('splitTitle', () => {
  it('纯中文 / 纯英文标题整段作为一个中文段', () => {
    expect(splitTitle('艾尔登法环 黑夜君临')).toEqual({ en: '', cn: '艾尔登法环 黑夜君临' })
    expect(splitTitle('PEAK')).toEqual({ en: '', cn: 'PEAK' })
    expect(splitTitle('The Artisan of Glimmith')).toEqual({
      en: '',
      cn: 'The Artisan of Glimmith',
    })
  })

  it('英文前缀 + 中文名拆成 en / cn 两段，并去掉连接符', () => {
    expect(splitTitle('Sword of the Sea - 海之剑')).toEqual({ en: 'Sword of the Sea', cn: '海之剑' })
    expect(splitTitle('Denshattack! 电车冲刺')).toEqual({ en: 'Denshattack!', cn: '电车冲刺' })
  })

  it('中文开头的混合标题不拆（交由手动断行处理）', () => {
    expect(splitTitle('闰跃之年 Leap Year')).toEqual({ en: '', cn: '闰跃之年 Leap Year' })
  })
})

describe('titleLayout', () => {
  it('纯中文标题用 cn only', () => {
    expect(titleLayout(card({ title: '银松镇' }))).toEqual({
      kind: 'inline',
      segments: [{ text: '银松镇', cls: 'cn only' }],
    })
  })

  it('手动断行生效，并按每行是否含中文决定 en / cn', () => {
    expect(
      titleLayout(
        card({ title: '闰跃之年 Leap Year', breaks: ['闰跃之年', 'Leap Year'] }),
      ),
    ).toEqual({
      kind: 'breaks',
      lines: [
        { text: '闰跃之年', cls: 'cn' },
        { text: 'Leap Year', cls: 'en' },
      ],
    })
    expect(
      titleLayout(card({ title: '你和她和她的恋爱。', breaks: ['你和她和她的', '恋爱。'] })),
    ).toEqual({
      kind: 'breaks',
      lines: [
        { text: '你和她和她的', cls: 'cn' },
        { text: '恋爱。', cls: 'cn' },
      ],
    })
  })

  it('手动断行与标题对不上（或只有一行）时回退到自动拆分', () => {
    expect(titleLayout(card({ title: 'PEAK', breaks: ['PE', 'AX'] }))).toEqual({
      kind: 'inline',
      segments: [{ text: 'PEAK', cls: 'cn only' }],
    })
    expect(titleLayout(card({ title: 'PEAK', breaks: ['PEAK'] }))).toEqual({
      kind: 'inline',
      segments: [{ text: 'PEAK', cls: 'cn only' }],
    })
  })
})

describe('推荐度与角标', () => {
  it('cardBadge 自动补 h', () => {
    expect(cardBadge(card({ hours: '144.3' }))).toBe('144.3h')
    expect(cardBadge(card({ hours: '45' }))).toBe('45h')
    expect(cardBadge(card({ hours: '30~' }))).toBe('30~h')
    expect(cardBadge(card({ hours: '' }))).toBe('0h')
    expect(cardBadge(card({ hours: '5h' }))).toBe('5h')
  })

  it('未评显示「未评」，大卡带「推荐度」前缀', () => {
    expect(isUnrated(card({ rec: '' }))).toBe(true)
    expect(isUnrated(card({ rec: 'S+' }))).toBe(false)
    expect(recLabel(card({ rec: 'S+' }), true)).toBe('推荐度 S+')
    expect(recLabel(card({ rec: 'S+' }))).toBe('S+')
    expect(recLabel(card({ rec: '' }), true)).toBe('未评')
    expect(recLabel(card({ rec: '' }))).toBe('未评')
  })
})

describe('分组统计', () => {
  const group = {
    cards: [
      card({ hours: '10.1', rating: 5, title: 'A' }),
      card({ hours: '20.2', rating: 0, title: 'B' }),
      card({ hours: '0', rating: 3, title: 'C' }),
    ],
  }

  it('累加时长、按已评分卡片算均分', () => {
    expect(groupStats(group)).toEqual({
      count: 3,
      hours: 30.3,
      hoursLabel: '30.3',
      avg: 4,
      avgLabel: '4.0',
      rated: 2,
      unrated: 1,
    })
  })

  it('副行与页脚文案', () => {
    expect(groupSubLine(group)).toBe('共 3 款　·　30.3 小时　·　均分 4.0')
    expect(footerRight(group)).toBe('共 3 款　·　合计 30.3 小时')
    expect(footerLeft({ name: '联机游戏', footerName: '联机游戏篇' }, '2026')).toBe(
      '2026 年度游戏总结　·　联机游戏篇',
    )
    expect(footerLeft({ name: '动作游戏', footerName: '' }, '2026')).toBe(
      '2026 年度游戏总结　·　动作游戏篇',
    )
  })

  it('全未评 / 空分组不显示均分', () => {
    const unrated = { cards: [card({ hours: '2', rating: 0 })] }
    expect(groupStats(unrated).avg).toBeNull()
    expect(groupSubLine(unrated)).toBe('共 1 款　·　2.0 小时')

    const empty = { cards: [] }
    expect(groupStats(empty)).toMatchObject({ count: 0, hoursLabel: '0.0', avg: null })
    expect(groupSubLine(empty)).toBe('共 0 款　·　0.0 小时')
  })

  it('小数累加不出现浮点尾数', () => {
    const tricky = { cards: [card({ hours: '0.1' }), card({ hours: '0.2' })] }
    expect(groupStats(tricky).hoursLabel).toBe('0.3')
  })
})

describe('排序与封面匹配', () => {
  it('按时长降序，同分按标题', () => {
    const sorted = sortCardsByHours([
      card({ title: 'B', hours: '10' }),
      card({ title: 'A', hours: '10' }),
      card({ title: 'C', hours: '20' }),
      card({ title: 'D', hours: '5' }),
    ])
    expect(sorted.map((item) => item.title)).toEqual(['C', 'A', 'B', 'D'])
  })

  it('按 AppID 自动匹配封面；无 AppID / 无匹配返回 null', () => {
    const images = [image('联机/2622380.jpg', '2622380'), image('肉鸽、卡牌/2868840.jpg', '2868840')]
    expect(autoMatchCoverFile({ appId: '2622380' }, images)).toBe('联机/2622380.jpg')
    expect(autoMatchCoverFile({ appId: '0000000' }, images)).toBeNull()
    expect(autoMatchCoverFile({ appId: '' }, images)).toBeNull()
  })

  it('路径规范化后查表（反斜杠、大小写）', () => {
    expect(normalizeRelativePath(' 联机\\2622380.JPG ')).toBe('联机/2622380.jpg')
    const images = [image('联机/2622380.jpg', '2622380')]
    const index = indexImagesByPath(images)
    expect(index.get('联机/2622380.jpg')?.appId).toBe('2622380')
    expect(findImageByPath(images, '联机\\2622380.JPG')?.appId).toBe('2622380')
    expect(findImageByPath(images, undefined)).toBeNull()
    expect(findImageByPath(images, '联机/不存在.jpg')).toBeNull()
  })
})
