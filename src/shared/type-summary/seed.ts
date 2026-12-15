import rawProject from './seed-project.json'
import { normalizeProject, type TypeSummaryProject } from './model'

/**
 * 内置种子项目：2026 年度 11 个类型、84 张卡片的初始内容
 * （由 workspace 里的 11 张类型总结图数据整理而来，可在编辑器里自由修改）。
 */
export function createSeedProject(): TypeSummaryProject {
  return normalizeProject(rawProject)
}
