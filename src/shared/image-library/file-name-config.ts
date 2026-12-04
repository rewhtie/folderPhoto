// 统一管理扫描的文件名关键词和对应 Tab 显示标签
// keys 是完整文件名（精确匹配），values 是 Tab 显示名
// 按显示顺序排列
export const FILE_NAME_CONFIG: Record<string, string> = {
  'library_hero.jpg': '背景',
  'library_hero_schinese.jpg': '背景',
  'library_hero_blur.jpg': '背景-模糊',
  'library_hero_blur_schinese.jpg': '背景-模糊',
  'library_header.jpg': '宽幅封面图片',
  'header_schinese.jpg': '宽幅封面图片-中文',
  'library_header_schinese.jpg': '宽幅封面图片-中文',
  'header.jpg': '宽幅封面图片',
  'logo.png': '徽标',
  'logo_schinese.png': '徽标',
  'library_capsule.jpg': '封面图片',
  'library_capsule_schinese.jpg': '封面图片-中文',
  'library_600x900_schinese.jpg': '封面图片-中文',
  'library_600x900.jpg': '封面图片',
}

// Steam 会为同一资源派生语言、_blur、_2x、alt assets 等变体。
// 精确表命中时优先用它；未命中时按前缀归类，避免新变体显示成原始文件名。
interface AssetLabelRule {
  prefix: string
  label: string
  localizedLabel?: string
}

const ASSET_LABEL_RULES: readonly AssetLabelRule[] = [
  { prefix: 'library_hero_blur', label: '背景-模糊' },
  { prefix: 'library_hero', label: '背景' },
  { prefix: 'library_header', label: '宽幅封面图片', localizedLabel: '宽幅封面图片-中文' },
  { prefix: 'header', label: '宽幅封面图片', localizedLabel: '宽幅封面图片-中文' },
  { prefix: 'library_capsule', label: '封面图片', localizedLabel: '封面图片-中文' },
  { prefix: 'library_600x900', label: '封面图片', localizedLabel: '封面图片-中文' },
  { prefix: 'logo', label: '徽标' },
]

/** 扫描结果的 Tab 顺序，新增的前缀规则也会追加在后面 */
export const IMAGE_GROUP_LABELS: readonly string[] = [
  ...new Set([
    ...Object.values(FILE_NAME_CONFIG),
    ...ASSET_LABEL_RULES.map((rule) => rule.label),
  ]),
]

export function imageGroupLabel(fileName: string): string {
  const name = fileName.toLocaleLowerCase()
  const exact = FILE_NAME_CONFIG[name]
  if (exact) return exact

  for (const rule of ASSET_LABEL_RULES) {
    if (!name.startsWith(rule.prefix)) continue
    return name.includes('_schinese') ? (rule.localizedLabel ?? rule.label) : rule.label
  }

  return fileName
}
