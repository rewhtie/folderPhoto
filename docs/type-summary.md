# 类型总结图（Type Summary）

`类型总结图` 页签用于把游戏测评数据排版成一组「2026 年度 · 按类型总结」长图（1080 宽，导出 2 倍分辨率 2160 宽），并支持在应用里直接编辑文本与封面。

长图的视觉（浅灰纸纹底、红框主推大卡、蓝灰框小卡、红/蓝徽章、宋体简介、两行页脚等）复刻自 2026 年度静态生成模板；模板原件与 11 张成品图在 `C:\Users\admin\Documents\deepseek-harness\default-workspace\type-summary\`，应用里的实现在 `src/components/type-summary-sheet.css` 与 `TypeSummarySheet.vue`。

## 界面

- **左侧 · 类型列表**：11 个类型（联机游戏、类魂游戏、肉鸽 / 卡牌游戏、JRPG、恐怖游戏、galgame、动作游戏、类银河恶魔城、解谜游戏、其他类型、COLOR GAME），显示款数与时长；可新建类型。
- **中间 · 实时预览**：与导出完全同一套组件。点击预览里的卡片可选中并在右侧编辑；缩放自动适应窗口，也可手动 − / + / 适应。
- **右侧 · 编辑面板**：
  - 类型设置：类型名、页脚类型名、导出文件名（不含 `.png`）、页脚注脚；添加卡片、删除类型（两段确认）。
  - 卡片列表：上移 / 下移 / 复制 / 删除；列表顺序即同分时的展示顺序。
  - 编辑卡片：标题（书名号不用写）、标题断行（每行一段，留空自动拆分中英文）、时长（小时）、推荐度、评分、AppID、标签（每行一个）、简介、封面模糊开关、封面（从文件夹选… / 本地图片… / 按 AppID 匹配 / 清除，也可直接填写文件夹相对路径或本地绝对路径）。

## 顶部工具栏

- **图片文件夹**：填写或选择素材目录（如 `...\26年游戏总结图片\碎片`），点击「读取图片」。扫描使用新增的 `scan_image_folder` 命令（不同于图片浏览器的 Steam 前缀过滤）：递归读取 `jpg/jpeg/png/webp/gif/bmp`，按子文件夹归组，文件名是纯数字时作为 `appId`。
- **测评 JSON**：「导入文件…」读取测评记录备份（`steam-pc-game-reviews` 格式，也兼容旧版本）；「读取本机记录」直接读取应用里保存的测评/自定义游戏；载入后显示「已载入 N 条」。
  - 「按测评重建」：按测评记录重新生成全部类型与卡片（保留已有分组设置、手动卡片、手动断行与封面；两段确认）。
  - 「合并更新」：只更新项目里已有卡片（按 AppID 匹配）的时长、推荐度、评分、标签、简介、模糊，不删除手动卡片；未匹配的测评记录以「加入未匹配的 N 条」按钮追加为卡片（按标签类型自动归组，没有对应分组时新建）。
- **项目**：「保存项目…」导出项目 JSON（`steam-type-summary-2026.json`，可用「导入项目…」再打开）；「重置为内置」恢复种子数据；「新建空项目」从零开始。每次编辑都会自动保存到 localStorage（`steam-image-browser-type-summary-project`）。
- **导出**：填写或选择导出目录（也会记住上次选择）。「导出当前 PNG」导出当前类型，「导出全部 PNG」逐张导出全部类型；文件名为「导出文件名 + `.png`」，命名规则沿用导出工具（去非法字符、Windows 设备名加 `_`、自动补 `.png`）。

## 数据与规则

- **数据模型**（`src/shared/type-summary/model.ts`）：`TypeSummaryProject { version: 1, year, imageFolder, groups[] }` → `TypeSummaryGroup { id, name, fileStem, footerName, note, cards[] }` → `TypeSummaryCard { id, appId, title, breaks[], tags[], hours, rec, rating, blurb, blur, cover: { file?, localPath? } }`。`cover.file` 是图片文件夹内相对路径（如 `联机/2622380.jpg`），`cover.localPath` 是文件夹之外的本地绝对路径（如素材根目录的 `880940.jpg`、海报素材里的 COLOR GAME 封面）。
- **排序**：预览与导出都按 `hours` 降序稳定排序（同分保持列表顺序）；首卡作为主推大卡，只有 2 张卡片时两张并排作为双主推（`.fgrid` + `.feature.f2`），其余进入两列小卡网格。
- **统计**：页头副行 `共 N 款 · X 小时 · 均分 Y` 与页脚 `共 N 款 · 合计 X 小时` 都从卡片实时计算；`rating = 0` 视为未评分（不计入均分），`rec` 为空显示「未评」。
- **标题**：`breaks` 非空且去掉空白后拼起来等于标题时按手动断行渲染（`.tbr`，每行按是否含中文决定无衬线/宋体字体）；否则按首个中文字符把标题拆成英文段与中文段；纯中文使用 `.cn.only`。因此手动断行时每行末尾的符号（如 `·`）需要带上，否则会退回自动拆分。
- **测评记录与文档的差异**：`game-reviews-2026-12-14.json` 导出于文档最后修改之前，与种子数据有 4 处不同——怪兽远征 40.0（文档 41.6）、大步走 S（文档 S+）、叛逆神魂 3 分（文档 4 分）、精灵忍者逃走中 3D 4 分（文档 3 分）；游戏王 Master Duel 在 JSON 里是总时长 1140.7，重建时按 1140.7 − 1138 记为 2.7。种子以文档为准（1662.2 小时），「按测评重建」以载入的记录为准（这份记录下为 1660.6 小时）。
- **自动缩字**（`src/shared/type-summary/fit.ts`）：封面与卡片高度固定（小卡 276、封面 180×270；双主推 278、封面 180；普通主推封面 240，高度随内容）；若简介溢出，先缩小简介字号/行高/字距（小卡 20→14.5、双主推 17→13.5、主推 24→15），仍放不下再缩标题（最小 0.7）。预览与导出前都会执行，导出前还会再等图片加载完成后执行一次。
- **模糊**：`card.blur = true` 的封面加 `ts-blur`（`filter: blur(9px)` + `scale(1.18)`），在预览与导出 PNG 中生效；COLOR GAME 的 21 张卡片默认开启。
- **导出缓存**：html-to-image 内部按 URL 缓存已抓取的图片，默认会去掉 query 当缓存键；封面若走带 query 的地址（例如校验时 mock 的 `/img?path=...`、`/file?path=...`），`export.ts` 里的 `includeQueryParams: true` 必须保留，否则所有封面会命中同一张缓存、导出图封面串图。生产环境的 `local-image://` 地址不带 query，不受影响。
- **字体**：沿用静态模板的字体栈 —— 无衬线 `Bahnschrift` + 中文回退 `Microsoft YaHei`；宋体 `SimSun`（模板里声明的 Source Han Serif 在常见 Windows 上并不存在，实际回退到宋体）。不额外打包字体文件。

## 种子数据

`src/shared/type-summary/seed-project.json` 是内置的 2026 年度数据（11 个类型 / 84 款 / 1662.2 小时）：

- 来自 `碎片` 文件夹的 65 张封面 + `880940.jpg`（Pummel Party，补入联机 21 款）+ COLOR GAME 其余 18 张封面（本地路径指向 `poster/assets/covers/<appId>.jpg`）；十三机兵防卫圈使用 hash 命名的封面 `galgame/79b796e240e8fe4baf0061fc155bd741.jpg`，没有 AppID。
- 没有放入 `碎片` 的 galgame 3 款（`末世孤雄1\2\3\0`、`废村少女`、`家族计划！追忆`）不在图内。
- 注脚：联机（Pummel Party 补入说明）、肉鸽 / 卡牌（游戏王 Master Duel 按 1140.7 − 1138 计 2.7 小时）、galgame（十三机兵 30~ 按 30 计）、COLOR GAME（21 款 194.3 小时，封面已模糊）。
- 重新生成种子：可参考 `src/shared/type-summary/seed.test.ts` 的校验（11 类、84 款、1662.2 小时、总时长字段和 = 总计）。

## 代码位置

| 文件 | 说明 |
| --- | --- |
| `src/shared/type-summary/model.ts` | 数据模型、项目 JSON 校验/序列化、localStorage 读写 |
| `src/shared/type-summary/build.ts` | 标题拆分/断行、推荐度与时长文案、分组统计、封面匹配、排序 |
| `src/shared/type-summary/generate.ts` | 从测评记录生成/合并/追加卡片，类型归组规则、标签中文映射 |
| `src/shared/type-summary/fit.ts` | 固定封面高度下的自动缩字 |
| `src/shared/type-summary/export.ts` | 等待图片 + html-to-image 导出 PNG |
| `src/shared/type-summary/seed.ts` + `seed-project.json` | 内置种子项目 |
| `src/components/TypeSummarySheet.vue` + `type-summary-sheet.css` | 成品长图组件与样式（预览/导出共用） |
| `src/components/TypeSummaryEditor.vue` + `type-summary-editor.css` | 编辑器（三栏、工具栏、封面选择器、导出流程） |
| `src/assets/type-summary-noise.svg` | 纸纹颗粒层 |
| `src/platform/desktop-api.ts` / `tauri-api.ts` | 新增 `scanImageFolder`、`pickLocalImageFiles`、`authorizeLocalImagePaths`、`saveSummaryImages`、`saveTextFile` |
| `src-tauri/src/commands/type_summary.rs` | `scan_image_folder`、`save_summary_images`（含手写 base64 解码与安全文件名）及单测 |

## 相关提交

- `feat: 类型总结图与封面、导出命名完善`：新模块、平台接口扩展与 Rust 命令。
- 说明：`src/shared/game-review/storage.test.ts` 中「忽略损坏的记录并为无效字段使用默认值」当前与 `storage.ts` 保留 `coverUrl` 的实现不一致，属于测评记录封面持久化相关的既有遗留，与类型总结图无关。
