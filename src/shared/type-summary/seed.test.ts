import { describe, expect, it } from 'vitest'
import { groupStats } from './build'
import { groupKeyOf } from './generate'
import { createSeedProject } from './seed'

describe('内置种子项目', () => {
  const project = createSeedProject()

  it('包含 11 个类型分组、84 张卡片，顺序与设计一致', () => {
    expect(project.groups.map((group) => group.fileStem)).toEqual([
      '01-联机游戏',
      '02-类魂游戏',
      '03-肉鸽卡牌游戏',
      '04-JRPG',
      '05-恐怖游戏',
      '06-galgame',
      '07-动作游戏',
      '08-类银河恶魔城',
      '09-解谜游戏',
      '10-其他类型',
      '11-COLOR-GAME',
    ])
    expect(project.groups.map((group) => group.cards.length)).toEqual([
      21, 1, 13, 1, 2, 2, 3, 7, 11, 2, 21,
    ])
    expect(project.groups.reduce((sum, group) => sum + group.cards.length, 0)).toBe(84)
  })

  it('时长合计 1662.2 小时，COLOR 21 款 194.3 小时', () => {
    const total = project.groups.reduce((sum, group) => sum + groupStats(group).hours, 0)
    expect(total.toFixed(1)).toBe('1662.2')
    const color = project.groups.find((group) => groupKeyOf(group) === 'color')!
    expect(groupStats(color)).toMatchObject({ count: 21, hours: 194.3, avg: 3.8 })
  })

  it('卡片 id 唯一、标题非空、封面都有来源', () => {
    const ids = project.groups.flatMap((group) => group.cards.map((card) => card.id))
    expect(new Set(ids).size).toBe(ids.length)
    for (const group of project.groups) {
      for (const card of group.cards) {
        expect(card.title.length).toBeGreaterThan(0)
        expect(card.hours).toMatch(/^\d+(\.\d+)?$/)
        expect(card.cover.file || card.cover.localPath).toBeTruthy()
      }
    }
  })

  it('COLOR GAME 封面全部模糊，其余分组不强制模糊', () => {
    for (const group of project.groups) {
      const isColor = groupKeyOf(group) === 'color'
      for (const card of group.cards) {
        if (isColor) expect(card.blur).toBe(true)
      }
    }
  })

  it('手动断行覆盖了长标题', () => {
    const cards = project.groups.flatMap((group) => group.cards)
    const byTitle = new Map(cards.map((card) => [card.title, card]))
    expect(byTitle.get('机战佣兵™VI 境界天火™')?.breaks).toEqual(['机战佣兵™VI', '境界天火™'])
    expect(byTitle.get('你和她和她的恋爱。')?.breaks).toEqual(['你和她和她的', '恋爱。'])
    expect(byTitle.get('闰跃之年 Leap Year')?.breaks).toEqual(['闰跃之年', 'Leap Year'])
  })
})
