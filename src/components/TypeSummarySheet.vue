<script setup lang="ts">
/**
 * 类型总结图成品渲染组件（1080 宽长图），既用于编辑预览，也用于导出 PNG。
 * 样式见 type-summary-sheet.css；自动缩字见 shared/type-summary/fit.ts。
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import type { ImageAsset } from '../shared/common/contracts/image-library'
import type { TypeSummaryCard, TypeSummaryGroup } from '../shared/type-summary/model'
import {
  cardBadge,
  findImageByPath,
  footerLeft,
  footerRight,
  groupSubLine,
  hoursNumber,
  isUnrated,
  recLabel,
  titleRender,
  type TitleRender,
} from '../shared/type-summary/build'
import { fitSheet } from '../shared/type-summary/fit'
import './type-summary-sheet.css'

const props = withDefaults(
  defineProps<{
    group: TypeSummaryGroup
    year: string
    images: ImageAsset[]
    /** 本地图片路径 → 已授权的 file URL（封面不在图片文件夹里时使用）。 */
    localUrls: Record<string, string>
    selectable?: boolean
    selectedId?: string
    autoFit?: boolean
  }>(),
  { selectable: false, selectedId: '', autoFit: true },
)

const emit = defineEmits<{ selectCard: [cardId: string] }>()

interface RenderedCard {
  card: TypeSummaryCard
  title: TitleRender
  cover: string
  badge: string
  rec: string
  unrated: boolean
}

const root = ref<HTMLElement | null>(null)

const sortedCards = computed(() =>
  [...props.group.cards].sort((a, b) => hoursNumber(b.hours) - hoursNumber(a.hours)),
)

function coverUrl(card: TypeSummaryCard): string {
  const file = card.cover.file
  if (file) {
    const image = findImageByPath(props.images, file)
    if (image?.fileUrl) return image.fileUrl
  }
  const localPath = card.cover.localPath
  if (localPath) {
    const url = props.localUrls[localPath]
    if (url) return url
    const image = props.images.find((item) => item.absolutePath === localPath)
    if (image?.fileUrl) return image.fileUrl
  }
  return ''
}

function renderCard(card: TypeSummaryCard, big: boolean): RenderedCard {
  return {
    card,
    title: titleRender(card),
    cover: coverUrl(card),
    badge: cardBadge(card),
    rec: recLabel(card, big),
    unrated: isUnrated(card),
  }
}

const isDouble = computed(() => sortedCards.value.length === 2)
const featureCards = computed<RenderedCard[]>(() => {
  const cards = sortedCards.value
  if (cards.length === 0) return []
  if (isDouble.value) return cards.map((card) => renderCard(card, true))
  return [renderCard(cards[0], true)]
})
const gridCards = computed<RenderedCard[]>(() => {
  if (isDouble.value) return []
  return sortedCards.value.slice(1).map((card) => renderCard(card, false))
})
const subLine = computed(() => groupSubLine(props.group))
const ftLeft = computed(() => footerLeft(props.group, props.year))
const ftRight = computed(() => footerRight(props.group))

function select(card: TypeSummaryCard): void {
  if (props.selectable) emit('selectCard', card.id)
}

function scheduleFit(): void {
  if (!props.autoFit) return
  void nextTick(() => {
    if (root.value) fitSheet(root.value)
  })
}

onMounted(scheduleFit)
watch(
  [() => props.group, () => props.images, () => props.localUrls, () => props.year, () => props.autoFit],
  scheduleFit,
  { deep: true },
)

defineExpose({
  fit: () => (root.value ? fitSheet(root.value) : null),
})
</script>

<template>
  <article
    ref="root"
    class="ts-sheet"
    :class="{ 'is-selectable': selectable }"
    :data-group-id="group.id"
  >
    <header class="hd">
      <div class="hd-l">
        <div class="hd-type">{{ group.name }}</div>
        <div class="hd-sub">{{ subLine }}</div>
      </div>
      <div class="hd-year">{{ year }} 年</div>
    </header>

    <div :class="isDouble ? 'fgrid' : 'ts-feature-wrap'">
      <article
        v-for="item in featureCards"
        :key="item.card.id"
        class="feature"
        :class="{
          f2: isDouble,
          'ts-selected': selectable && selectedId === item.card.id,
        }"
        @click="select(item.card)"
      >
        <div class="f-cover">
          <img
            v-if="item.cover"
            :class="{ 'ts-blur': item.card.blur }"
            :src="item.cover"
            alt=""
            draggable="false"
          />
          <div v-else class="ts-cover-empty">暂无封面</div>
        </div>
        <div class="f-body">
          <div class="f-top">
            <span class="f-badge">时长 {{ item.badge }}</span>
            <span class="f-rec" :class="{ none: item.unrated }">{{ item.rec }}</span>
          </div>
          <h2 class="f-title">
            <span v-if="item.title.tbr" class="tbr">
              <template v-for="(part, index) in item.title.parts" :key="index">
                <span :class="part.cls">{{ part.text }}</span>
                <br v-if="part.br" />
              </template>
            </span>
            <template v-else>
              <span
                v-for="(part, index) in item.title.parts"
                :key="index"
                :class="part.cls"
              >{{ part.text }}</span>
            </template>
          </h2>
          <div class="f-bottom">
            <div v-if="item.card.tags.length" class="f-tags">
              <span v-for="tag in item.card.tags" :key="tag">{{ tag }}</span>
            </div>
            <p class="f-blurb">{{ item.card.blurb }}</p>
          </div>
        </div>
      </article>
    </div>

    <div v-if="gridCards.length" class="grid">
      <article
        v-for="item in gridCards"
        :key="item.card.id"
        class="card"
        :class="{ 'ts-selected': selectable && selectedId === item.card.id }"
        @click="select(item.card)"
      >
        <div class="c-cover">
          <img
            v-if="item.cover"
            :class="{ 'ts-blur': item.card.blur }"
            :src="item.cover"
            alt=""
            draggable="false"
          />
          <div v-else class="ts-cover-empty">暂无封面</div>
          <span class="c-badge">{{ item.badge }}</span>
          <span class="c-rec" :class="{ none: item.unrated }">{{ item.rec }}</span>
        </div>
        <div class="c-body">
          <h3 class="c-title">
            <span v-if="item.title.tbr" class="tbr">
              <template v-for="(part, index) in item.title.parts" :key="index">
                <span :class="part.cls">{{ part.text }}</span>
                <br v-if="part.br" />
              </template>
            </span>
            <template v-else>
              <span
                v-for="(part, index) in item.title.parts"
                :key="index"
                :class="part.cls"
              >{{ part.text }}</span>
            </template>
          </h3>
          <div v-if="item.card.tags.length" class="c-tags">
            <span v-for="tag in item.card.tags" :key="tag">{{ tag }}</span>
          </div>
          <p class="c-blurb">{{ item.card.blurb }}</p>
        </div>
      </article>
    </div>

    <footer class="ft">
      <div class="ft-l">{{ ftLeft }}</div>
      <div class="ft-r">{{ ftRight }}</div>
    </footer>
    <div v-if="group.note.trim()" class="ft-note">{{ group.note }}</div>
    <div class="grain" aria-hidden="true"></div>
  </article>
</template>
