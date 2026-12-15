/**
 * 把类型总结图的单个 sheet 节点渲染成 PNG（html-to-image），
 * 供编辑器导出全部/导出当前使用；与 GameReviewSummary 的导出方式保持一致。
 */
import { toPng } from 'html-to-image'
import { fitSheet } from './fit'

const IMAGE_WAIT_TIMEOUT_MS = 12000
const SHEET_BACKGROUND = '#E9E8E4'

/** 等待节点内所有 <img> 加载完成；单张图片挂起时最多等 12 秒。 */
export function waitForImages(root: HTMLElement): Promise<void> {
  const images = Array.from(root.querySelectorAll<HTMLImageElement>('img'))
  const waits = images.map(
    (image) =>
      new Promise<void>((resolve) => {
        if (image.complete && image.naturalWidth > 0) {
          resolve()
          return
        }
        let settled = false
        const finish = (): void => {
          if (settled) return
          settled = true
          window.clearTimeout(timer)
          image.removeEventListener('load', finish)
          image.removeEventListener('error', finish)
          resolve()
        }
        const timer = window.setTimeout(finish, IMAGE_WAIT_TIMEOUT_MS)
        image.addEventListener('load', finish)
        image.addEventListener('error', finish)
      }),
  )
  return Promise.all(waits).then(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      }),
  )
}

/**
 * 渲染一个 sheet 为 PNG Blob。
 * 先等待图片、执行自动缩字，再按节点实际高度以 pixelRatio 倍导出；
 * `data-export-ignore="true"` 的元素不会进入图片（当前 sheet 内暂无这类元素）。
 */
export async function renderSheetToPng(node: HTMLElement, pixelRatio = 2): Promise<Blob> {
  fitSheet(node)
  await waitForImages(node)
  fitSheet(node)
  const dataUrl = await toPng(node, {
    pixelRatio,
    cacheBust: true,
    // html-to-image 内部按 URL 缓存已抓取的图片，默认会去掉 query 当缓存键；
    // 本项目的封面地址形如 `.../img?path=...`、`.../file?path=...`，
    // 不带 includeQueryParams 时所有图片会共用第一张的缓存（导出图封面串图）。
    includeQueryParams: true,
    backgroundColor: SHEET_BACKGROUND,
    width: node.offsetWidth,
    height: node.scrollHeight,
    style: { overflow: 'visible' },
    filter: (element) =>
      !(element instanceof HTMLElement && element.dataset.exportIgnore === 'true'),
  })
  const response = await fetch(dataUrl)
  return response.blob()
}
