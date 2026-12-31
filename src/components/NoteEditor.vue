<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch, nextTick } from 'vue'
import MarkdownIt from 'markdown-it'
import TaskLists from 'markdown-it-task-lists'
import '@/styles/preview.css'
import type { Note } from '@/types'

const md = new MarkdownIt({ html: true, linkify: true, typographer: true, breaks: false, xhtmlOut: false })
  .use(TaskLists, { enabled: true, label: true, labelAfter: false })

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

md.renderer.rules.heading_open = function (tokens, idx, options, env: any, self) {
  const nextToken = tokens[idx + 1]
  if (nextToken?.type === 'inline') {
    const counts = env.headingCounts || (env.headingCounts = new Map<string, number>())
    const base = nextToken.content.toLowerCase().replace(/[^\w\u4e00-\u9fa5]+/g, '-') || 'heading'
    const count = (counts.get(base) || 0) + 1
    counts.set(base, count)
    tokens[idx].attrSet('data-heading', count === 1 ? base : `${base}-${count}`)
  }
  return self.renderToken(tokens, idx, options)
}

interface Props { note: Note; content: string }
const props = defineProps<Props>()
interface Emits {
  'update:content': [value: string]
  save: [content: string, isAutoSave?: boolean]
  cancel: []
}
const emit = defineEmits<Emits>()

const editor = ref<HTMLTextAreaElement | null>(null)
const highlightRef = ref<HTMLElement | null>(null)
const previewRef = ref<HTMLElement | null>(null)
const mainContainerRef = ref<HTMLElement | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)
const isUploading = ref(false)
const localContent = ref(props.content || '')

type ViewMode = 'split' | 'source' | 'preview'
const VIEW_KEY = 'note-editor-view'
const viewMode = ref<ViewMode>((localStorage.getItem(VIEW_KEY) as ViewMode) || 'split')
const mobileTab = ref<'edit' | 'preview'>('edit')
const setViewMode = (mode: ViewMode) => {
  viewMode.value = mode
  localStorage.setItem(VIEW_KEY, mode)
  if (mode === 'preview') mobileTab.value = 'preview'
  if (mode === 'source') mobileTab.value = 'edit'
  nextTick(() => { syncHighlightScroll(); addPreviewCopyButtons() })
}

const previewHtml = computed(() =>
  md.render(localContent.value, { headingCounts: new Map<string, number>() }))

// ---------- 保存状态 ----------
type SaveState = 'saved' | 'dirty' | 'saving'
const saveState = ref<SaveState>('saved')
const lastSavedAt = ref<Date | null>(null)
const AUTO_SAVE_DELAY_MS = 2000
let autoSaveTimer: ReturnType<typeof setTimeout> | null = null

const saveStateText = computed(() => {
  if (saveState.value === 'dirty') return '编辑中…'
  if (saveState.value === 'saving') return '保存中…'
  if (lastSavedAt.value) {
    const t = lastSavedAt.value
    return `已保存 ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`
  }
  return '已保存'
})

const scheduleAutoSave = () => {
  saveState.value = 'dirty'
  if (autoSaveTimer) clearTimeout(autoSaveTimer)
  autoSaveTimer = setTimeout(() => {
    autoSaveTimer = null
    saveState.value = 'saving'
    emit('save', localContent.value, true)
    // Home 的保存是异步的且无回调，这里乐观标记；失败时 Home 会弹窗提示
    setTimeout(() => {
      if (saveState.value === 'saving') {
        saveState.value = 'saved'
        lastSavedAt.value = new Date()
      }
    }, 500)
  }, AUTO_SAVE_DELAY_MS)
}

const setContent = (value: string, cursorStart?: number, cursorEnd?: number) => {
  localContent.value = value
  emit('update:content', value)
  scheduleAutoSave()
  if (cursorStart !== undefined) {
    nextTick(() => {
      const ta = editor.value
      if (!ta) return
      ta.focus()
      ta.setSelectionRange(cursorStart, cursorEnd ?? cursorStart)
      updateCursor()
    })
  }
}

watch(() => props.content, (value) => {
  if (value !== localContent.value) localContent.value = value || ''
})

// ---------- 状态栏 ----------
const cursorLine = ref(1)
const cursorCol = ref(1)
const updateCursor = () => {
  const ta = editor.value
  if (!ta) return
  const upto = ta.value.slice(0, ta.selectionStart)
  const lines = upto.split('\n')
  cursorLine.value = lines.length
  cursorCol.value = lines[lines.length - 1].length + 1
}
const stats = computed(() => ({
  chars: localContent.value.replace(/\s/g, '').length,
  lines: localContent.value ? localContent.value.split('\n').length : 0
}))

// ---------- 源码轻量高亮（overlay，只变色不变字重，保证对齐） ----------
const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const highlightLine = (line: string, inCode: boolean): string => {
  if (inCode) return `<span class="hl-codeblock">${escapeHtml(line)}</span>`
  let html = escapeHtml(line)
  if (/^#{1,6}\s/.test(line)) return `<span class="hl-heading">${html}</span>`
  if (/^\s*&gt;\s?/.test(html)) html = html.replace(/^(\s*&gt;\s?)/, '<span class="hl-marker">$1</span>')
  html = html.replace(/^(\s*)([-*+]|\d+[.)])(\s+\[[ xX]\])?(\s)/,
    '$1<span class="hl-marker">$2$3</span>$4')
  html = html.replace(/`([^`]+)`/g, '<span class="hl-code">`$1`</span>')
  html = html.replace(/\*\*([^*]+)\*\*/g, '<span class="hl-strong">**$1**</span>')
  html = html.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<span class="hl-em">*$2*</span>')
  html = html.replace(/~~([^~]+)~~/g, '<span class="hl-strike">~~$1~~</span>')
  html = html.replace(/(!?\[[^\]]*\]\([^)]*\))/g, '<span class="hl-link">$1</span>')
  return html
}

const highlightedHtml = computed(() => {
  let inCode = false
  const out = localContent.value.split('\n').map((line) => {
    if (/^\s*```/.test(line)) {
      const wasIn = inCode
      inCode = !inCode
      return `<span class="hl-codeblock">${escapeHtml(line)}</span>${wasIn ? '' : ''}`
    }
    return highlightLine(line, inCode)
  }).join('\n')
  return out + '\n'
})

const syncHighlightScroll = () => {
  const ta = editor.value
  const hl = highlightRef.value
  if (ta && hl) {
    hl.scrollTop = ta.scrollTop
    hl.scrollLeft = ta.scrollLeft
  }
}

// ---------- 分栏同步滚动 ----------
let syncing = false
const syncScroll = (from: 'source' | 'preview') => {
  if (syncing || viewMode.value !== 'split') return
  const ta = editor.value
  const pv = previewRef.value
  if (!ta || !pv) return
  syncing = true
  const src = from === 'source' ? ta : pv
  const dst = from === 'source' ? pv : ta
  const srcMax = src.scrollHeight - src.clientHeight
  const dstMax = dst.scrollHeight - dst.clientHeight
  if (srcMax > 0 && dstMax > 0) dst.scrollTop = (src.scrollTop / srcMax) * dstMax
  requestAnimationFrame(() => { syncing = false })
}

const onSourceScroll = () => { syncHighlightScroll(); syncScroll('source') }
const onPreviewScroll = () => syncScroll('preview')

// ---------- 预览代码复制 ----------
const addPreviewCopyButtons = () => {
  const root = previewRef.value
  if (!root) return
  root.querySelectorAll('pre').forEach((pre) => {
    if (pre.querySelector('.copy-button')) return
    const code = pre.querySelector('code')
    if (!code) return
    const btn = document.createElement('button')
    btn.className = 'copy-button'
    btn.type = 'button'
    btn.textContent = '复制'
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(code.textContent || '')
        btn.textContent = '已复制'
        btn.classList.add('copied')
        setTimeout(() => { btn.textContent = '复制'; btn.classList.remove('copied') }, 1600)
      } catch { /* 忽略 */ }
    })
    ;(pre as HTMLElement).style.position = 'relative'
    pre.appendChild(btn)
  })
}
watch(previewHtml, () => nextTick(addPreviewCopyButtons))

// ---------- 编辑操作 ----------
const selection = () => {
  const ta = editor.value
  if (!ta) return null
  return { ta, start: ta.selectionStart, end: ta.selectionEnd, value: ta.value }
}

const wrapSelection = (before: string, after: string, placeholder: string) => {
  const s = selection(); if (!s) return
  const selected = s.value.slice(s.start, s.end)
  const content = selected || placeholder
  const next = s.value.slice(0, s.start) + before + content + after + s.value.slice(s.end)
  setContent(next, s.start + before.length, s.start + before.length + content.length)
}

const lineRange = (value: string, start: number, end: number) => {
  const lineStart = value.lastIndexOf('\n', start - 1) + 1
  const idx = value.indexOf('\n', end)
  const lineEnd = idx === -1 ? value.length : idx
  return { lineStart, lineEnd }
}

const prefixLines = (makePrefix: (line: string, i: number) => string, placeholder: string) => {
  const s = selection(); if (!s) return
  const { lineStart, lineEnd } = lineRange(s.value, s.start, s.end)
  const block = s.value.slice(lineStart, lineEnd) || placeholder
  const replacement = block.split('\n').map(makePrefix).join('\n')
  const next = s.value.slice(0, lineStart) + replacement + s.value.slice(lineEnd)
  setContent(next, lineStart, lineStart + replacement.length)
}

const toggleHeading = () => {
  const s = selection(); if (!s) return
  const { lineStart, lineEnd } = lineRange(s.value, s.start, s.start)
  const line = s.value.slice(lineStart, lineEnd)
  const stripped = line.replace(/^#{1,6}\s+/, '')
  const replacement = /^##\s/.test(line) ? stripped : `## ${stripped || '标题'}`
  const next = s.value.slice(0, lineStart) + replacement + s.value.slice(lineEnd)
  setContent(next, lineStart + replacement.length)
}

const insertBlock = (before: string, after: string, placeholder: string) => {
  const s = selection(); if (!s) return
  const selected = s.value.slice(s.start, s.end)
  const content = selected || placeholder
  const lead = s.start > 0 && s.value[s.start - 1] !== '\n' ? '\n' : ''
  const text = lead + before + content + after
  const next = s.value.slice(0, s.start) + text + s.value.slice(s.end)
  const cursor = s.start + lead.length + before.length
  setContent(next, cursor, cursor + content.length)
}

const insertDivider = () => {
  const s = selection(); if (!s) return
  const text = '\n\n---\n\n'
  setContent(s.value.slice(0, s.start) + text + s.value.slice(s.end), s.start + text.length)
}

const formatActions = [
  { id: 'heading', label: '标题', icon: 'H', title: '标题', run: toggleHeading },
  { id: 'bold', label: '加粗', icon: 'B', title: '加粗 Ctrl/⌘+B', run: () => wrapSelection('**', '**', '加粗文字') },
  { id: 'italic', label: '斜体', icon: 'I', title: '斜体 Ctrl/⌘+I', run: () => wrapSelection('*', '*', '斜体文字') },
  { id: 'strike', label: '删除线', icon: 'S', title: '删除线', run: () => wrapSelection('~~', '~~', '删除文字') },
  { id: 'inline-code', label: '行内代码', icon: '</>', title: '行内代码', run: () => wrapSelection('`', '`', 'code') },
  { id: 'code-block', label: '代码块', icon: '{}', title: '代码块 Ctrl/⌘+K', run: () => insertBlock('```\n', '\n```', '在此输入代码') },
  { id: 'quote', label: '引用', icon: '❝', title: '引用', run: () => prefixLines((l) => `> ${l}`, '引用内容') },
  { id: 'unordered-list', label: '无序列表', icon: '•', title: '无序列表', run: () => prefixLines((l) => `- ${l}`, '列表项') },
  { id: 'ordered-list', label: '有序列表', icon: '1.', title: '有序列表', run: () => prefixLines((l, i) => `${i + 1}. ${l}`, '列表项') },
  { id: 'task-list', label: '任务列表', icon: '☑', title: '任务列表', run: () => prefixLines((l) => `- [ ] ${l}`, '待办事项') },
  { id: 'link', label: '链接', icon: '↗', title: '链接 Ctrl/⌘+L', run: () => wrapSelection('[', '](https://)', '链接文字') },
  { id: 'image', label: '图片', icon: '▣', title: '插入图片', run: () => fileInput.value?.click() },
  { id: 'divider', label: '分隔线', icon: '—', title: '分隔线', run: insertDivider }
]

// ---------- 键盘智能 ----------
const PAIRS: Record<string, string> = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'", '`': '`' }

const handleEnter = (e: KeyboardEvent): boolean => {
  const s = selection(); if (!s || s.start !== s.end) return false
  const { lineStart } = lineRange(s.value, s.start, s.start)
  const lineBefore = s.value.slice(lineStart, s.start)
  const task = lineBefore.match(/^(\s*)[-*+]\s+\[[ xX]\]\s?(.*)$/)
  const bullet = lineBefore.match(/^(\s*)([-*+])\s+(.*)$/)
  const ordered = lineBefore.match(/^(\s*)(\d+)([.)])\s+(.*)$/)
  const quote = lineBefore.match(/^(\s*>\s?)(.*)$/)
  let prefix: string | null = null
  let emptyContent = false
  if (task) { prefix = `${task[1]}- [ ] `; emptyContent = !task[2].trim() }
  else if (ordered) { prefix = `${ordered[1]}${Number(ordered[2]) + 1}${ordered[3]} `; emptyContent = !ordered[4].trim() }
  else if (bullet) { prefix = `${bullet[1]}${bullet[2]} `; emptyContent = !bullet[3].trim() }
  else if (quote) { prefix = quote[1]; emptyContent = !quote[2].trim() }
  if (prefix === null) return false
  e.preventDefault()
  if (emptyContent) {
    // 空列表项回车：去掉前缀，退出列表
    const next = s.value.slice(0, lineStart) + s.value.slice(s.start)
    setContent(next, lineStart)
  } else {
    const text = '\n' + prefix
    setContent(s.value.slice(0, s.start) + text + s.value.slice(s.end), s.start + text.length)
  }
  return true
}

const handleTab = (e: KeyboardEvent) => {
  const s = selection(); if (!s) return
  e.preventDefault()
  const { lineStart, lineEnd } = lineRange(s.value, s.start, s.end)
  const block = s.value.slice(lineStart, lineEnd)
  if (!e.shiftKey && s.start === s.end) {
    setContent(s.value.slice(0, s.start) + '  ' + s.value.slice(s.end), s.start + 2)
    return
  }
  const lines = block.split('\n')
  const changed = e.shiftKey
    ? lines.map((l) => l.replace(/^(\t| {1,2})/, ''))
    : lines.map((l) => '  ' + l)
  const replacement = changed.join('\n')
  const next = s.value.slice(0, lineStart) + replacement + s.value.slice(lineEnd)
  setContent(next, lineStart, lineStart + replacement.length)
}

const handleKeyDown = (e: KeyboardEvent) => {
  const mod = e.ctrlKey || e.metaKey
  if (mod) {
    const key = e.key.toLowerCase()
    if (key === 's') { e.preventDefault(); flushSave(); return }
    if (key === 'b') { e.preventDefault(); wrapSelection('**', '**', '加粗文字'); return }
    if (key === 'i') { e.preventDefault(); wrapSelection('*', '*', '斜体文字'); return }
    if (key === 'k') { e.preventDefault(); insertBlock('```\n', '\n```', '在此输入代码'); return }
    if (key === 'l') { e.preventDefault(); wrapSelection('[', '](https://)', '链接文字'); return }
    return
  }
  if (e.key === 'Enter' && !e.shiftKey) { handleEnter(e); return }
  if (e.key === 'Tab') { handleTab(e); return }

  const s = selection(); if (!s) return
  // 自动配对
  if (PAIRS[e.key]) {
    const close = PAIRS[e.key]
    const selected = s.value.slice(s.start, s.end)
    // 引号类在词后输入不配对（如 don't）
    const prevChar = s.start > 0 ? s.value[s.start - 1] : ''
    // 输入代码围栏 ``` 时不配对
    if (e.key === '`' && s.value.slice(Math.max(0, s.start - 2), s.start) === '``') return
    if ((e.key === '"' || e.key === "'") && /[\w]/.test(prevChar) && !selected) return
    e.preventDefault()
    if (selected) {
      setContent(
        s.value.slice(0, s.start) + e.key + selected + close + s.value.slice(s.end),
        s.start + 1, s.start + 1 + selected.length)
    } else {
      setContent(s.value.slice(0, s.start) + e.key + close + s.value.slice(s.end), s.start + 1)
    }
    return
  }
  // 输入右括号时跳过已存在的右括号
  if ([')', ']', '}'].includes(e.key) && s.start === s.end && s.value[s.start] === e.key) {
    e.preventDefault()
    s.ta.setSelectionRange(s.start + 1, s.start + 1)
    updateCursor()
    return
  }
  // 退格删空配对
  if (e.key === 'Backspace' && s.start === s.end && s.start > 0) {
    const prev = s.value[s.start - 1]
    if (PAIRS[prev] && s.value[s.start] === PAIRS[prev]) {
      e.preventDefault()
      setContent(s.value.slice(0, s.start - 1) + s.value.slice(s.start + 1), s.start - 1)
    }
  }
}

const onInput = (e: Event) => {
  const value = (e.target as HTMLTextAreaElement).value
  localContent.value = value
  emit('update:content', value)
  scheduleAutoSave()
  updateCursor()
}

// ---------- 图片上传（粘贴/拖拽/工具栏） ----------
const uploadImage = async (file: File) => {
  const s = selection()
  const insertAt = s ? s.start : localContent.value.length
  const id = Math.random().toString(36).slice(2, 10)
  const placeholder = `\n![上传中…](uploading-${id})\n`
  const withPlaceholder = localContent.value.slice(0, insertAt) + placeholder +
    localContent.value.slice(s ? s.end : insertAt)
  setContent(withPlaceholder, insertAt + placeholder.length)
  isUploading.value = true
  try {
    const formData = new FormData()
    formData.append('file', file)
    const response = await fetch('/api/upload-image', { method: 'POST', body: formData })
    const result = await response.json()
    const replacement = result.success && result.imageUrl
      ? `\n![图片](${result.imageUrl})\n`
      : `\n![上传失败](upload-failed-${id})\n`
    setContent(localContent.value.replace(placeholder, replacement))
  } catch {
    setContent(localContent.value.replace(placeholder, `\n![上传失败](upload-failed-${id})\n`))
  } finally {
    isUploading.value = false
  }
}

const handlePaste = (e: ClipboardEvent) => {
  const files = Array.from(e.clipboardData?.files || []).filter((f) => f.type.startsWith('image/'))
  if (!files.length) return // 纯文本/HTML 走默认粘贴，不干扰
  e.preventDefault()
  files.forEach((f) => uploadImage(f))
}

const handleDrop = (e: DragEvent) => {
  const files = Array.from(e.dataTransfer?.files || []).filter((f) => f.type.startsWith('image/'))
  if (!files.length) return
  e.preventDefault()
  files.forEach((f) => uploadImage(f))
}

const handleFilePick = (e: Event) => {
  const files = Array.from((e.target as HTMLInputElement).files || [])
  files.forEach((f) => uploadImage(f))
  ;(e.target as HTMLInputElement).value = ''
}

// ---------- 保存 ----------
const flushSave = () => {
  if (autoSaveTimer) { clearTimeout(autoSaveTimer); autoSaveTimer = null }
  saveState.value = 'saving'
  emit('save', localContent.value, true)
  setTimeout(() => {
    if (saveState.value === 'saving') {
      saveState.value = 'saved'
      lastSavedAt.value = new Date()
    }
  }, 500)
}

const handleSave = () => {
  if (autoSaveTimer) { clearTimeout(autoSaveTimer); autoSaveTimer = null }
  emit('save', localContent.value, false)
}

const scrollToHeading = (id: string) => {
  const pv = previewRef.value
  if (pv && viewMode.value !== 'source') {
    const target = pv.querySelector(`[data-heading="${id}"]`)
    if (target) {
      ;(target as HTMLElement).scrollIntoView({ behavior: 'smooth', block: 'start' })
      return true
    }
  }
  const ta = editor.value
  if (!ta) return false
  const lines = ta.value.split(/\r?\n/)
  const counts = new Map<string, number>()
  let offset = 0
  for (const line of lines) {
    const match = line.match(/^(#{1,6})\s+(.+)$/)
    if (match) {
      const base = match[2].trim().toLowerCase().replace(/[^\w\u4e00-\u9fa5]+/g, '-') || 'heading'
      const count = (counts.get(base) || 0) + 1
      counts.set(base, count)
      if ((count === 1 ? base : `${base}-${count}`) === id) {
        ta.focus({ preventScroll: true })
        ta.setSelectionRange(offset, offset)
        const ratio = localContent.value.length ? offset / localContent.value.length : 0
        ta.scrollTop = Math.max(0, (ta.scrollHeight - ta.clientHeight) * ratio)
        updateCursor()
        return true
      }
    }
    offset += line.length + 1
  }
  return false
}

onMounted(() => {
  addPreviewCopyButtons()
  if (window.innerWidth > 768) editor.value?.focus()
  updateCursor()
})

onUnmounted(() => {
  if (autoSaveTimer) clearTimeout(autoSaveTimer)
})

defineExpose({ mainContainerRef, scrollToHeading })
</script>

<template>
  <div class="note-editor" ref="mainContainerRef">
    <div class="note-editor__header">
      <div class="note-editor__header-left">
        <button class="note-editor__back" type="button" @click="emit('cancel')">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M19 12H5M12 19l-7-7 7-7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
          <span>退出编辑</span>
        </button>
        <span class="note-editor__save-state" :class="`is-${saveState}`">
          <span class="note-editor__save-dot"></span>{{ saveStateText }}
          <span v-if="isUploading" class="note-editor__uploading">· 图片上传中…</span>
        </span>
      </div>

      <div class="note-editor__segmented" role="tablist" aria-label="编辑视图">
        <button type="button" :class="{ active: viewMode === 'source' }" @click="setViewMode('source')">源码</button>
        <button type="button" :class="{ active: viewMode === 'split' }" @click="setViewMode('split')">分栏</button>
        <button type="button" :class="{ active: viewMode === 'preview' }" @click="setViewMode('preview')">预览</button>
      </div>
      <div class="note-editor__mobile-tabs" role="tablist" aria-label="编辑视图">
        <button type="button" :class="{ active: mobileTab === 'edit' }" @click="mobileTab = 'edit'">编辑</button>
        <button type="button" :class="{ active: mobileTab === 'preview' }" @click="mobileTab = 'preview'; nextTick(addPreviewCopyButtons)">预览</button>
      </div>

      <button class="note-editor__save" type="button" @click="handleSave">保存</button>
    </div>

    <div class="note-editor__toolbar" role="toolbar" aria-label="Markdown 格式工具栏">
      <button
        v-for="action in formatActions"
        :key="action.id"
        type="button"
        class="note-editor__tool"
        :class="`note-editor__tool--${action.id}`"
        :title="action.title"
        :aria-label="action.label"
        @mousedown.prevent
        @click="action.run"
      >
        <span class="note-editor__tool-icon">{{ action.icon }}</span>
        <span class="note-editor__tool-label">{{ action.label }}</span>
      </button>
      <span class="note-editor__toolbar-hint">⌘B 加粗 · ⌘I 斜体 · ⌘K 代码块 · ⌘S 保存</span>
      <input ref="fileInput" type="file" accept="image/*" hidden @change="handleFilePick" />
    </div>

    <div
      class="note-editor__body"
      :class="[`is-${viewMode}`, `mobile-${mobileTab}`]"
      @drop="handleDrop"
      @dragover.prevent
    >
      <section class="note-editor__pane note-editor__pane--source" aria-label="Markdown 源码">
        <div class="note-editor__source-wrap">
          <pre ref="highlightRef" class="note-editor__highlight" aria-hidden="true"><code v-html="highlightedHtml"></code></pre>
          <textarea
            ref="editor"
            class="note-editor__textarea"
            :value="localContent"
            placeholder="开始编写你的笔记…支持 Markdown、粘贴/拖拽图片与常用快捷键"
            spellcheck="false"
            @input="onInput"
            @keydown="handleKeyDown"
            @keyup="updateCursor"
            @click="updateCursor"
            @scroll="onSourceScroll"
            @paste="handlePaste"
          />
        </div>
      </section>
      <section
        ref="previewRef"
        class="note-editor__pane note-editor__pane--preview"
        aria-label="实时预览"
        @scroll="onPreviewScroll"
      >
        <div class="preview-content note-editor__preview-body" v-html="previewHtml"></div>
      </section>
    </div>

    <footer class="note-editor__statusbar">
      <span>{{ stats.chars.toLocaleString() }} 字</span>
      <span>{{ stats.lines }} 行</span>
      <span>行 {{ cursorLine }}, 列 {{ cursorCol }}</span>
      <span class="note-editor__statusbar-right">{{ saveStateText }}</span>
    </footer>
  </div>
</template>

<style scoped>
.note-editor { height: 100%; display: flex; flex-direction: column; background: #fff; }

.note-editor__header {
  flex-shrink: 0; min-height: 54px; padding: 10px 16px;
  border-bottom: 1px solid #eeeeea; background: rgba(255,255,255,.9);
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
}
.note-editor__header-left { display: flex; align-items: center; gap: 12px; min-width: 0; }
.note-editor__back {
  display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px;
  background: #f0f0ee; border: none; border-radius: 999px;
  color: #3d3d3a; font-size: 14px; font-weight: 500; cursor: pointer;
}
.note-editor__back:hover { background: #ececea; }
.note-editor__back svg { width: 16px; height: 16px; }
.note-editor__save-state {
  display: inline-flex; align-items: center; gap: 6px;
  font-size: 13px; color: #8a8a84; white-space: nowrap;
}
.note-editor__save-dot { width: 7px; height: 7px; border-radius: 50%; background: #c9c9c2; }
.note-editor__save-state.is-dirty .note-editor__save-dot { background: #e0a100; }
.note-editor__save-state.is-saving .note-editor__save-dot { background: #111; }
.note-editor__save-state.is-saved .note-editor__save-dot { background: #3da358; }

.note-editor__segmented, .note-editor__mobile-tabs {
  display: inline-flex; padding: 3px; gap: 2px;
  background: #f0f0ee; border-radius: 999px; flex-shrink: 0;
}
.note-editor__segmented button, .note-editor__mobile-tabs button {
  border: none; background: transparent; padding: 6px 14px; border-radius: 999px;
  font-size: 13px; font-weight: 500; color: #6f6f6a; cursor: pointer;
}
.note-editor__segmented button.active, .note-editor__mobile-tabs button.active {
  background: #fff; color: #111; box-shadow: 0 1px 3px rgba(0,0,0,.08);
}
.note-editor__mobile-tabs { display: none; }

.note-editor__save {
  padding: 9px 20px; background: #111; color: #fff; border: none;
  border-radius: 999px; font-size: 14px; font-weight: 600; cursor: pointer; flex-shrink: 0;
}
.note-editor__save:hover { background: #2b2b28; }

.note-editor__toolbar {
  flex-shrink: 0; display: flex; align-items: center; gap: 4px;
  padding: 6px 12px; border-bottom: 1px solid #f0f0ec;
  background: rgba(255,255,255,.92); overflow-x: auto; scrollbar-width: none;
}
.note-editor__toolbar::-webkit-scrollbar { display: none; }
.note-editor__tool {
  height: 32px; padding: 0 10px; border: none; border-radius: 999px;
  background: transparent; color: #55554f; display: inline-flex;
  align-items: center; gap: 5px; white-space: nowrap; cursor: pointer;
}
.note-editor__tool:hover { background: #f0f0ee; color: #111; }
.note-editor__tool-icon { font-size: 13px; font-weight: 700; min-width: 16px; text-align: center; }
.note-editor__tool--italic .note-editor__tool-icon { font-style: italic; }
.note-editor__tool--strike .note-editor__tool-icon { text-decoration: line-through; }
.note-editor__tool-label { font-size: 12px; font-weight: 500; }
.note-editor__toolbar-hint { margin-left: auto; color: #b5b5ae; font-size: 11px; white-space: nowrap; padding-left: 12px; }

.note-editor__body { flex: 1; display: flex; min-height: 0; }
.note-editor__pane { flex: 1 1 50%; min-width: 0; min-height: 0; }
.note-editor__body.is-source .note-editor__pane--preview { display: none; }
.note-editor__body.is-preview .note-editor__pane--source { display: none; }
.note-editor__pane--preview {
  overflow-y: auto; border-left: 1px solid #eeeeea; background: #fff;
}
.note-editor__body.is-preview .note-editor__pane--preview { border-left: none; }
.note-editor__preview-body { padding: 28px 28px 64px; }

.note-editor__source-wrap { position: relative; height: 100%; background: #fcfcfa; }
.note-editor__highlight, .note-editor__textarea {
  position: absolute; inset: 0; margin: 0;
  padding: 24px 28px 64px;
  font-family: var(--font-mono); font-size: 14.5px; line-height: 1.75;
  white-space: pre-wrap; word-break: break-word; overflow-wrap: anywhere;
  tab-size: 2;
}
.note-editor__highlight {
  overflow: hidden; pointer-events: none; color: #3d3d3a;
  scrollbar-gutter: stable;
}
.note-editor__highlight code { font: inherit; }
.note-editor__textarea {
  width: 100%; height: 100%; border: none; outline: none; resize: none;
  background: transparent; color: transparent; caret-color: #111;
  overflow-y: auto; scrollbar-gutter: stable;
}
.note-editor__textarea::selection { background: rgba(17,17,17,.14); }
.note-editor__textarea::placeholder { color: #b5b5ae; }

:deep(.hl-heading) { color: #111; }
:deep(.hl-marker) { color: #a3a39d; }
:deep(.hl-strong) { color: #111; }
:deep(.hl-em) { color: #55554f; }
:deep(.hl-strike) { color: #a3a39d; }
:deep(.hl-code) { color: #8a5a00; background: rgba(224,161,0,.10); border-radius: 3px; }
:deep(.hl-codeblock) { color: #6f6f6a; }
:deep(.hl-link) { color: #2563eb; }

.note-editor__statusbar {
  flex-shrink: 0; display: flex; align-items: center; gap: 16px;
  padding: 6px 16px; border-top: 1px solid #f0f0ec;
  font-size: 12px; color: #8a8a84; background: #fcfcfa;
}
.note-editor__statusbar-right { margin-left: auto; }

@media (max-width: 1180px) {
  .note-editor__tool-label, .note-editor__toolbar-hint { display: none; }
  .note-editor__tool { width: 34px; padding: 0; justify-content: center; }
}

@media (max-width: 768px) {
  .note-editor__header { padding: 8px 10px; gap: 8px; }
  .note-editor__back { padding: 8px 10px; }
  .note-editor__back span { display: none; }
  .note-editor__save-state { font-size: 12px; }
  .note-editor__segmented { display: none; }
  .note-editor__mobile-tabs { display: inline-flex; }
  .note-editor__body { flex-direction: column; }
  .note-editor__pane { flex: 1 1 auto; }
  .note-editor__body.mobile-edit .note-editor__pane--preview { display: none; }
  .note-editor__body.mobile-preview .note-editor__pane--source { display: none; }
  .note-editor__body.mobile-preview .note-editor__pane--preview { display: block; border-left: none; }
  .note-editor__body.mobile-edit .note-editor__pane--source { display: block; }
  .note-editor__body.mobile-preview .note-editor__pane--source { display: none; }
  .note-editor__highlight, .note-editor__textarea { padding: 16px 16px 48px; font-size: 15px; }
  .note-editor__preview-body { padding: 20px 18px 48px; }
}
</style>
