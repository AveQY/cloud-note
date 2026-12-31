<script setup lang="ts">
import { ref, computed, watch, nextTick } from 'vue'
import MarkdownIt from 'markdown-it'
import TaskLists from 'markdown-it-task-lists'
import NoteEditor from './NoteEditor.vue'
import '@/styles/preview.css'
import type { Note } from '@/types'

interface Props {
  note: Note | null
  isEditing?: boolean
  refreshKey?: number
}

const props = withDefaults(defineProps<Props>(), {
  isEditing: false,
  refreshKey: 0
})

interface Emits {
  save: [content: string, isAutoSave?: boolean]
  cancel: []
  contentLoaded: [content: string]
  edit: []
  'update:editingContent': [content: string]
}

const emit = defineEmits<Emits>()

const content = ref('')
const markdownContent = ref('')
const loading = ref(false)
const error = ref<string | null>(null)
const contentBodyRef = ref<HTMLElement | null>(null)
const mainContainerRef = ref<HTMLElement | null>(null)
const editorRef = ref<InstanceType<typeof NoteEditor> | null>(null)
const lightboxSrc = ref<string | null>(null)

const docStats = computed(() => {
  const text = markdownContent.value.replace(/[#>*`\-\[\]()!|]/g, '').trim()
  const chars = text.replace(/\s/g, '').length
  const minutes = Math.max(1, Math.round(chars / 400))
  return { chars, minutes }
})
const md = new MarkdownIt({
  html: true,
  linkify: true,
  typographer: true,
  breaks: false,
  xhtmlOut: false
})
  .use(TaskLists, {
    enabled: true,
    label: true,
    labelAfter: false
  })

// Add a stable unique data-heading attribute so duplicate titles remain distinguishable
const headingId = (text: string) => text.toLowerCase().replace(/[^\w\u4e00-\u9fa5]+/g, '-') || 'heading'

interface MarkdownRenderEnv {
  headingSlugCounts?: Map<string, number>
}

const uniqueHeadingId = (text: string, env: MarkdownRenderEnv) => {
  const baseId = headingId(text)
  const counts = env.headingSlugCounts || (env.headingSlugCounts = new Map<string, number>())
  const occurrence = (counts.get(baseId) || 0) + 1
  counts.set(baseId, occurrence)
  return occurrence === 1 ? baseId : `${baseId}-${occurrence}`
}

const defaultHeadingRender = md.renderer.rules.heading_open || function (tokens, idx, options, env, self) {
  return self.renderToken(tokens, idx, options)
}

md.renderer.rules.heading_open = function (tokens, idx, options, env: MarkdownRenderEnv, self) {
  const token = tokens[idx]
  const nextToken = tokens[idx + 1]
  if (nextToken && nextToken.type === 'inline') {
    token.attrSet('data-heading', uniqueHeadingId(nextToken.content, env))
  }
  return defaultHeadingRender(tokens, idx, options, env, self)
}

md.renderer.rules.image = function (tokens, idx, options, env, self) {
  const token = tokens[idx]
  const src = token.attrGet('src')
  const alt = token.attrGet('alt') || ''
  
  if (src) {
    const cleanSrc = src.trim().replace(/^`|`$/g, '').replace(/^["']|["']$/g, '').trim()
    return `<img src="${cleanSrc}" alt="${alt}">`
  }
  
  return self.renderToken(tokens, idx, options)
}

const loadNoteContent = async () => {
  if (!props.note) {
    content.value = ''
    markdownContent.value = ''
    return
  }

  loading.value = true
  error.value = null

  try {
    const response = await fetch(props.note.path)
    if (!response.ok) {
      throw new Error('加载笔记失败')
    }
    const markdown = await response.text()
    markdownContent.value = markdown
    const rendered = md.render(markdown, { headingSlugCounts: new Map<string, number>() })
    content.value = rendered
    
    emit('contentLoaded', markdown)
  } catch (e) {
    error.value = '加载笔记内容失败'
    console.error('加载笔记内容失败:', e)
  } finally {
    loading.value = false
  }
}

const addCopyButtons = () => {
  if (!contentBodyRef.value) return
  
  const preElements = contentBodyRef.value.querySelectorAll('pre')
  
  preElements.forEach((pre, index) => {
    if (pre.querySelector('.copy-button')) return
    
    const codeElement = pre.querySelector('code')
    if (!codeElement) return
    
    const copyButton = document.createElement('button')
    copyButton.className = 'copy-button'
    copyButton.innerHTML = `<img src="/img/copy.svg" alt="复制" class="copy-icon">`
    copyButton.title = '复制代码'
    
    copyButton.addEventListener('click', async () => {
      const code = codeElement.textContent || ''
      try {
        await navigator.clipboard.writeText(code)
        copyButton.classList.add('copied')
        copyButton.innerHTML = `<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M20 6L9 17L4 12" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        <span>已复制</span>`
        setTimeout(() => {
          copyButton.classList.remove('copied')
          copyButton.innerHTML = `<img src="/img/copy.svg" alt="复制" class="copy-icon">`
        }, 2000)
      } catch (err) {
        console.error('复制失败:', err)
      }
    })
    
    pre.style.position = 'relative'
    pre.appendChild(copyButton)
  })
}


// 现代阅读增强：标题锚点、表格横向滚动容器（复制按钮见 addCopyButtons，图片放大见模板点击委托）
const enhanceRendered = () => {
  if (!contentBodyRef.value) return
  contentBodyRef.value.querySelectorAll('h1, h2, h3, h4').forEach((heading) => {
    const el = heading as HTMLElement
    if (el.querySelector('.heading-anchor')) return
    const id = el.getAttribute('data-heading')
    if (!id) return
    const btn = document.createElement('button')
    btn.className = 'heading-anchor'
    btn.type = 'button'
    btn.textContent = '#'
    btn.title = '复制本节链接'
    btn.addEventListener('click', async (e) => {
      e.stopPropagation()
      const url = `${location.origin}${location.pathname}#${id}`
      try { await navigator.clipboard.writeText(url) } catch { /* 忽略 */ }
      history.replaceState(null, '', `#${id}`)
    })
    el.appendChild(btn)
  })
  contentBodyRef.value.querySelectorAll('table').forEach((table) => {
    if (table.parentElement?.classList.contains('table-wrap')) return
    const wrap = document.createElement('div')
    wrap.className = 'table-wrap'
    table.parentNode?.insertBefore(wrap, table)
    wrap.appendChild(table)
  })
}

const handleContentClick = (e: MouseEvent) => {
  const target = e.target as HTMLElement
  if (target.tagName === 'IMG') {
    const src = (target as HTMLImageElement).src
    if (src) lightboxSrc.value = src
  }
}

watch(content, () => {
  nextTick(() => {
    addCopyButtons()
    enhanceRendered()
  })
})

watch(() => props.note, loadNoteContent, { immediate: true })
watch(() => props.refreshKey, loadNoteContent)

watch(
  () => [props.isEditing, markdownContent.value] as const,
  async () => {
    if (props.isEditing && !markdownContent.value && props.note) {
      await loadNoteContent()
    }
    if (props.isEditing) {
      emit('update:editingContent', markdownContent.value)
    }
  },
  { immediate: true }
)

const scrollToHeading = (id: string) => {
  if (props.isEditing) {
    return editorRef.value?.scrollToHeading?.(id) ?? false
  }

  const element = mainContainerRef.value?.querySelector(`[data-heading="${id}"]`)
  if (element) {
    element.scrollIntoView({ behavior: 'smooth', block: 'start' })
    return true
  }
  return false
}
defineExpose({
  mainContainerRef,
  editorRef,
  scrollToHeading
})
</script>

<template>
  <div class="note-content" ref="mainContainerRef">
    <div v-if="loading" class="note-content__loading">
      <svg class="note-content__loading-icon" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
        <circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        <path d="M12 6V12L16 14" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
      <p>加载中...</p>
    </div>
    <div v-else-if="error" class="note-content__error">
      <svg class="note-content__error-icon" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
        <circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="2"/>
        <path d="M12 8V12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        <path d="M12 16V16.01" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      </svg>
      <p>{{ error }}</p>
    </div>
    <div v-else-if="!note" class="note-content__placeholder">
      <svg class="note-content__placeholder-icon" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M14 2H6C5.46957 2 4.96086 2.21071 4.58579 2.58579C4.21071 2.96086 4 3.46957 4 4V20C4 20.5304 4.21071 21.0391 4.58579 21.4142C4.96086 21.7893 5.46957 22 6 22H18C18.5304 22 19.0391 21.7893 19.4142 21.4142C19.7893 21.0391 20 20.5304 20 20V8L14 2Z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M14 2V8H20" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
      <p class="note-content__placeholder-title">选择一个笔记开始阅读</p>
      <p class="note-content__placeholder-hint"><kbd>⌘K</kbd> 搜索笔记</p>
    </div>
    <NoteEditor
      ref="editorRef"
      v-else-if="isEditing && note"
      :key="`editor-${note.path}`"
      :note="note"
      :content="markdownContent"
      @update:content="(v) => { markdownContent = v; emit('update:editingContent', v) }"
      @save="(content, isAutoSave) => emit('save', content, isAutoSave)"
      @cancel="emit('cancel')"
    />
    <div v-else class="note-content__wrapper">
      <div class="note-content__body preview-content" ref="contentBodyRef" v-html="content" @click="handleContentClick"></div>
      <footer v-if="note" class="note-content__footer">
        <span>共 {{ docStats.chars }} 字</span>
        <span class="note-content__footer-dot">·</span>
        <span>阅读约 {{ docStats.minutes }} 分钟</span>
      </footer>
    </div>
    <div v-if="lightboxSrc" class="note-lightbox" role="dialog" aria-label="图片预览" @click="lightboxSrc = null">
      <img :src="lightboxSrc" alt="放大预览" />
    </div>
  </div>
</template>

<style scoped>
.note-content {
  height: 100%;
  overflow-y: auto;
  padding: 0;
}

.note-content__loading,
.note-content__error,
.note-content__placeholder {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 100%;
  padding: 24px;
  text-align: center;
  color: var(--text-secondary);
}
.note-content__placeholder-title { margin: 0; font-size: 15px; font-weight: 550; color: #6f6f6a; }
.note-content__placeholder-hint { margin: 10px 0 0; font-size: 12.5px; color: #a3a39d; }
.note-content__placeholder-hint kbd {
  padding: 1px 6px; border: 1px solid #e5e5e0; border-bottom-width: 2px; border-radius: 5px;
  background: #f7f7f5; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px;
}

.note-content__loading-icon,
.note-content__error-icon,
.note-content__placeholder-icon {
  width: 44px;
  height: 44px;
  margin-bottom: 14px;
  opacity: 0.45;
}

.note-content__loading-icon {
  animation: rotate 1s linear infinite;
  color: var(--primary-color);
}

@keyframes rotate {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}

.note-content__error-icon {
  color: #d92d20;
}

.note-content__placeholder-icon {
  color: var(--primary-color);
}

.note-content__loading p,
.note-content__error p,
.note-content__placeholder p {
  font-size: 15px;
  margin: 0;
}

.note-content__wrapper {
  padding-top: 28px;
}

.note-content__footer {
  max-width: 760px;
  margin: 0 auto;
  padding: 20px 28px 40px;
  border-top: 1px solid #eeeeea;
  display: flex;
  gap: 8px;
  font-size: 13px;
  color: #a3a39d;
  font-variant-numeric: tabular-nums;
}

.note-content__footer-dot {
  color: #d9d9d3;
}

@media (max-width: 768px) {
  .note-content__wrapper {
    padding-top: 16px;
  }
  .note-content__footer {
    padding: 16px 18px 32px;
  }
}
</style>
