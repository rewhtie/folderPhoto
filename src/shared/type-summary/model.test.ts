import { describe, expect, it } from 'vitest'
import {
  createEmptyCard,
  createEmptyGroup,
  DEFAULT_IMAGE_FOLDER,
  DEFAULT_YEAR,
  loadStoredProject,
  normalizeProject,
  parseProjectFile,
  saveStoredProject,
  serializeProject,
  TYPE_SUMMARY_PROJECT_STORAGE_KEY,
  TypeSummaryProjectError,
  type ProjectStorage,
} from './model'

function memoryStorage(initial: Record<string, string> = {}): ProjectStorage & {
  data: Record<string, string>
} {
  const data: Record<string, string> = { ...initial }
  return {
    data,
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => {
      data[key] = value
    },
  }
}

const minimalProject = {
  version: 1,
  year: '2026',
  imageFolder: 'D:\\碎片',
  groups: [
    {
      id: 'group-online',
      name: '联机游戏',
      fileStem: '01-联机游戏',
      footerName: '联机游戏篇',
      note: '注',
      cards: [
        {
          id: 'card-1',
          appId: '2622380',
          title: '艾尔登法环 黑夜君临',
          breaks: [],
          tags: ['多人', '魂系'],
          hours: '144.3',
          rec: 'S+',
          rating: 3,
          blurb: '唯一联机魂游',
          blur: false,
          cover: { file: '联机/2622380.jpg' },
        },
      ],
    },
  ],
}

describe('normalizeProject', () => {
  it('合法项目原样通过', () => {
    const project = normalizeProject(minimalProject)
    expect(project.version).toBe(1)
    expect(project.groups[0].cards[0]).toMatchObject({
      id: 'card-1',
      appId: '2622380',
      title: '艾尔登法环 黑夜君临',
      hours: '144.3',
      rec: 'S+',
      rating: 3,
      cover: { file: '联机/2622380.jpg' },
    })
  })

  it('补齐缺省字段并清洗值', () => {
    const project = normalizeProject({
      version: 1,
      groups: [
        {
          id: 'g1',
          cards: [
            {
              title: '  测试游戏  ',
              hours: 12,
              rating: 8,
              rec: 'Z',
              tags: [' 卡牌 ', '卡牌', ''],
              breaks: [' 测试 ', ''],
              blur: 'yes',
            },
            { title: '', rating: -3 },
          ],
        },
      ],
    })
    expect(project.year).toBe(DEFAULT_YEAR)
    expect(project.imageFolder).toBe(DEFAULT_IMAGE_FOLDER)
    const group = project.groups[0]
    expect(group.name).toBe('未命名类型')
    expect(group.fileStem).toBe('未命名类型')
    expect(group.footerName).toBe('未命名类型篇')
    expect(group.note).toBe('')
    const [first, second] = group.cards
    expect(first).toMatchObject({
      title: '测试游戏',
      hours: '12',
      rating: 5,
      rec: '',
      tags: ['卡牌'],
      breaks: ['测试'],
      blur: false,
      cover: {},
    })
    expect(first.id).toBeTruthy()
    expect(second.title).toBe('未命名游戏')
    expect(second.rating).toBe(0)
  })

  it('非法结构抛出 TypeSummaryProjectError', () => {
    expect(() => normalizeProject(null)).toThrow(TypeSummaryProjectError)
    expect(() => normalizeProject('x')).toThrow(TypeSummaryProjectError)
    expect(() => normalizeProject({ ...minimalProject, version: 2 })).toThrow(
      TypeSummaryProjectError,
    )
    expect(() => normalizeProject({ version: 1 })).toThrow(TypeSummaryProjectError)
    expect(() => normalizeProject({ version: 1, groups: [] })).toThrow(TypeSummaryProjectError)
    expect(() =>
      normalizeProject({ version: 1, groups: [{ cards: [] }, 'bad'] }),
    ).toThrow(TypeSummaryProjectError)
  })

  it('重复的 id 会被替换成唯一值', () => {
    const project = normalizeProject({
      version: 1,
      groups: [
        { id: 'dup', name: 'A', cards: [{ id: 'c', title: 'x' }, { id: 'c', title: 'y' }] },
        { id: 'dup', name: 'B', cards: [{ id: 'c', title: 'z' }] },
      ],
    })
    const groupIds = project.groups.map((group) => group.id)
    const cardIds = project.groups.flatMap((group) => group.cards.map((card) => card.id))
    expect(new Set(groupIds).size).toBe(2)
    expect(new Set(cardIds).size).toBe(3)
  })
})

describe('项目文件读写', () => {
  it('序列化后可以原样解析回来', () => {
    const project = normalizeProject(minimalProject)
    const parsed = parseProjectFile(serializeProject(project))
    expect(parsed).toEqual(project)
  })

  it('非法 JSON 抛出 TypeSummaryProjectError', () => {
    expect(() => parseProjectFile('{oops')).toThrow(TypeSummaryProjectError)
    expect(() => parseProjectFile('[]')).toThrow(TypeSummaryProjectError)
  })
})

describe('localStorage 存取', () => {
  it('保存后能读回', () => {
    const storage = memoryStorage()
    const project = normalizeProject(minimalProject)
    saveStoredProject(storage, project)
    expect(storage.data[TYPE_SUMMARY_PROJECT_STORAGE_KEY]).toContain('艾尔登法环')
    expect(loadStoredProject(storage)).toEqual(project)
  })

  it('没有存档或存档损坏时返回 null', () => {
    expect(loadStoredProject(memoryStorage())).toBeNull()
    const broken = memoryStorage({ [TYPE_SUMMARY_PROJECT_STORAGE_KEY]: '{bad' })
    expect(loadStoredProject(broken)).toBeNull()
  })

  it('存储写入抛错时静默忽略', () => {
    const failing: ProjectStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota')
      },
    }
    const project = normalizeProject(minimalProject)
    expect(() => saveStoredProject(failing, project)).not.toThrow()
    expect(loadStoredProject(failing)).toBeNull()
  })
})

describe('空卡片 / 空分组', () => {
  it('提供默认值且不共享引用', () => {
    const first = createEmptyCard()
    const second = createEmptyCard()
    expect(first).toMatchObject({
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
    })
    expect(first.id).not.toBe(second.id)
    expect(first.tags).not.toBe(second.tags)

    const group = createEmptyGroup({ name: '动作游戏' })
    expect(group).toMatchObject({
      name: '动作游戏',
      fileStem: '动作游戏',
      footerName: '动作游戏篇',
      note: '',
      cards: [],
    })
  })
})
