<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import NoteList from './NoteList.vue'
import NoteContent from './NoteContent.vue'
import NoteActions from './NoteActions.vue'
import InfoDialog from './InfoDialog.vue'
import DropdownMenu from './DropdownMenu.vue'
import ConfirmDialog from './ConfirmDialog.vue'
import type { Note } from '@/types'

const router = useRouter()
const route = useRoute()
const selectedNote = ref<Note | null>(null)
const searchKeyword = ref('')
const isEditing = ref(false)
const saving = ref(false)
const refreshKey = ref(0)
const noteListRef = ref<InstanceType<typeof NoteList> | null>(null)
const noteContentRef = ref<InstanceType<typeof NoteContent> | null>(null)
const currentNoteContent = ref('')
const editingContent = ref('')
const initialEditContent = ref('')
const pendingNote = ref<Note | null>(null)
const showUnsavedDialog = ref(false)
const showSidebar = ref(true)
const showAboutDialog = ref(false)
const aboutContent = ref('')
const activeHeadingId = ref('')
const showMobileToc = ref(false)
const foldersCollapsed = ref(false)
const noteActionsRef = ref<InstanceType<typeof NoteActions> | null>(null)
const categoryNames = ref<Record<string, string>>({})
const username = ref('')
const userPicture = ref('')
const loadCurrentUser = async () => {
  try {
    const res = await fetch('/api/me')
    if (res.ok) {
      const user = (await res.json()).user
      username.value = user?.name || user?.email || ''
      userPicture.value = user?.picture || ''
    }
  } catch {}
}

const breadcrumbCategory = computed(() => {
  const id = selectedNote.value?.categoryId
  return (id && categoryNames.value[id]) || '全部笔记'
})
const docStats = computed(() => {
  const text = (isEditing.value ? editingContent.value : currentNoteContent.value) || ''
  const chars = text.replace(/[#>*`\-\[\]()!|\s]/g, '').length
  return { chars, minutes: Math.max(1, Math.round(chars / 400)) }
})
const focusSearch = () => {
  showSidebar.value = true
  setTimeout(() => noteListRef.value?.focusSearch?.(), 60)
}
const railNotes = () => { showSidebar.value = true }
const railShare = () => { if (selectedNote.value && !isEditing.value) noteActionsRef.value?.handleShare?.() }
const loadCategoryNames = async () => {
  try {
    const res = await fetch('/api/categories')
    if (!res.ok) return
    const data = await res.json()
    const map: Record<string, string> = {}
    for (const c of data.categories || []) map[c.id] = c.name
    categoryNames.value = map
  } catch { /* 忽略 */ }
}

interface HeadingItem {
  id: string
  text: string
  level: number
}

const createUniqueHeadingId = (text: string, counts: Map<string, number>) => {
  const baseId = text.toLowerCase().replace(/[^\w\u4e00-\u9fa5]+/g, '-') || 'heading'
  const occurrence = (counts.get(baseId) || 0) + 1
  counts.set(baseId, occurrence)
  return occurrence === 1 ? baseId : `${baseId}-${occurrence}`
}

const headings = computed(() => {
  const content = isEditing.value ? editingContent.value : currentNoteContent.value
  if (!content) return []
  const lines = content.split(/[\r\n]+/)
  const result: HeadingItem[] = []
  const counts = new Map<string, number>()
  lines.forEach((line) => {
    const match = line.match(/^(#{1,6})\s+(.+)$/)
    if (match) {
      const level = match[1].length
      const text = match[2].trim()
      const id = createUniqueHeadingId(text, counts)
      result.push({ id, text, level })
    }
  })
  return result
})

const handleShowMobileToc = () => {
  if (selectedNote.value && !isEditing.value) {
    showMobileToc.value = true
  } else if (selectedNote.value && isEditing.value) {
    showSidebar.value = false
  }
}

const handleCloseMobileToc = () => {
  showMobileToc.value = false
}

const handleMobileTocSelect = (id: string) => {
  showMobileToc.value = false
  setTimeout(() => scrollToHeading(id), 0)
}

const scrollToHeading = (id: string) => {
  if (isEditing.value) {
    const container = noteContentRef.value?.mainContainerRef
    if (!container) return

    // 预览模式：直接在 DOM 中查找标题节点
    const target = container.querySelector(`[data-heading="${id}"]`)
    if (target) {
      ;(target as HTMLElement).scrollIntoView({ behavior: 'smooth', block: 'start' })
      activeHeadingId.value = id
      return
    }

    // 纯文本模式：在 textarea 中查找标题行并滚动
    const textarea = container.querySelector('textarea')
    if (textarea) {
      const content = editingContent.value
      const lines = content.split(/[\r\n]+/)
      const counts = new Map<string, number>()
      let offset = 0
      for (const line of lines) {
        const match = line.match(/^(#{1,6})\s+(.+)$/)
        if (match) {
          const baseId = match[2].trim().toLowerCase().replace(/[^\w\u4e00-\u9fa5]+/g, '-') || 'heading'
          const occurrence = (counts.get(baseId) || 0) + 1
          counts.set(baseId, occurrence)
          const headingId = occurrence === 1 ? baseId : `${baseId}-${occurrence}`
          if (headingId === id) {
            const ta = textarea as HTMLTextAreaElement
            ta.focus({ preventScroll: true })
            ta.setSelectionRange(offset, offset)
            const ratio = content.length ? offset / content.length : 0
            ta.scrollTop = Math.max(0, (ta.scrollHeight - ta.clientHeight) * ratio)
            activeHeadingId.value = id
            return
          }
        }
        offset += line.length + 1
      }
    }
    return
  }

  const container = noteContentRef.value?.mainContainerRef
  if (!container) return

  const element = container.querySelector(`[data-heading="${id}"]`)
  if (element) {
    element.scrollIntoView({ behavior: 'smooth', block: 'start' })
    return
  }
  // Fallback: rebuild the same unique IDs in document order
  const headingElements = Array.from(container.querySelectorAll('h1, h2, h3, h4, h5, h6'))
  const counts = new Map<string, number>()
  for (const el of headingElements) {
    const text = el.textContent?.trim() || ''
    const headingId = createUniqueHeadingId(text, counts)
    if (headingId === id) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' })
      break
    }
  }
}

const updateActiveHeading = () => {
  const container = noteContentRef.value?.mainContainerRef
  if (!container) return
  const headingElements = Array.from(container.querySelectorAll('[data-heading]'))
  const containerRect = container.getBoundingClientRect()
  const offset = 100
  let activeId = ''
  for (let i = headingElements.length - 1; i >= 0; i--) {
    const el = headingElements[i]
    const rect = el.getBoundingClientRect()
    if (rect.top <= containerRect.top + offset) {
      activeId = el.getAttribute('data-heading') || ''
      break
    }
  }
  activeHeadingId.value = activeId
}

let tocScrollHandler: (() => void) | null = null

watch(() => selectedNote.value, (note) => {
  showMobileToc.value = false
  if (note) {
    showMobileToc.value = false
    setTimeout(() => {
      const container = noteContentRef.value?.mainContainerRef
      if (container) {
        tocScrollHandler = () => requestAnimationFrame(updateActiveHeading)
        container.addEventListener('scroll', tocScrollHandler)
        setTimeout(updateActiveHeading, 100)
      }
    }, 100)
  } else {
    // Clean up listener when leaving a note
    if (tocScrollHandler) {
      const container = noteContentRef.value?.mainContainerRef
      if (container) {
        container.removeEventListener('scroll', tocScrollHandler)
      }
      tocScrollHandler = null
    }
    activeHeadingId.value = ''
  }
})

const isDirty = computed(() => isEditing.value && editingContent.value !== initialEditContent.value)

const handleSelectNote = (note: Note) => {
  if (isEditing.value && isDirty.value) {
    pendingNote.value = note
    showUnsavedDialog.value = true
    return
  }
  selectedNote.value = note
  isEditing.value = false
  showSidebar.value = false
  router.push({ name: 'NoteView', params: { noteId: note.id } })
}

const handleEditNote = (note: Note) => {
  selectedNote.value = note
  const source = currentNoteContent.value || editingContent.value
  editingContent.value = source
  initialEditContent.value = source
  isEditing.value = true
  showSidebar.value = false
}

const handleEdit = () => {
  const source = currentNoteContent.value || editingContent.value
  editingContent.value = source
  initialEditContent.value = source
  isEditing.value = true
}

const applyPendingNote = () => {
  if (pendingNote.value) {
    selectedNote.value = pendingNote.value
    pendingNote.value = null
  }
  isEditing.value = false
  showUnsavedDialog.value = false
  showSidebar.value = false
}

const handleUnsavedSave = async () => {
  await handleSave(editingContent.value)
  applyPendingNote()
}

const handleUnsavedDiscard = () => {
  applyPendingNote()
}

const handleUnsavedCancel = () => {
  showUnsavedDialog.value = false
  pendingNote.value = null
}

const handleBackToList = () => {
  // On mobile, use browser history to go back
  if (window.innerWidth <= 768) {
    router.back()
  } else {
    // On desktop, just reset the state
    showSidebar.value = true
    selectedNote.value = null
    isEditing.value = false
  }
}

// Watch for route changes to load note from URL parameter
watch(() => route.params.noteId, async (noteId) => {
  if (noteId && !selectedNote.value) {
    const decodedId = decodeURIComponent(String(noteId))
    const fallbackFilename = decodedId.endsWith('.md') ? decodedId : `${decodedId}.md`
    selectedNote.value = {
      id: decodedId,
      title: fallbackFilename.replace(/\.md$/i, ''),
      filename: fallbackFilename,
      path: `/file/${fallbackFilename}`,
      size: 0,
      createdAt: new Date(),
      updatedAt: new Date()
    }
    showSidebar.value = false
    isEditing.value = false
    currentNoteContent.value = ''
    editingContent.value = ''

    try {
      const response = await fetch(`/api/files?page=1&pageSize=10000`)
      if (response.ok) {
        const data = await response.json()
        const notes = data.data || data.files || []
        const decodedId = decodeURIComponent(String(noteId))
        const note = notes.find((n: any) =>
          n.id === noteId || n.filename === noteId || n.path === decodedId ||
          n.filename === decodedId || n.title === decodedId.replace(/\.md$/i, '')
        )
        if (note) {
          selectedNote.value = {
            ...note,
            createdAt: new Date(note.createdAt ?? note.lastModified),
            updatedAt: new Date(note.updatedAt ?? note.lastModified)
          }
          showSidebar.value = false
          isEditing.value = false
          currentNoteContent.value = ''
          editingContent.value = ''
        }
      }
    } catch (e) {
      console.error('Failed to load note:', e)
    }
  } else if (!noteId) {
    // No noteId in route, reset state
    selectedNote.value = null
    showSidebar.value = true
  }
}, { immediate: true })

const handleNoteDeleted = () => {
  if (selectedNote.value) {
    selectedNote.value = null
    isEditing.value = false
    showSidebar.value = true
  }
}

const handleSave = async (content: string, isAutoSave: boolean = false) => {
  if (!selectedNote.value) return

  saving.value = true
  try {
    const response = await fetch('/api/save', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        path: selectedNote.value.path,
        content: content
      })
    })

    if (!response.ok) {
      throw new Error('保存失败')
    }

    const savedAt = new Date()
    if (selectedNote.value) {
      selectedNote.value.updatedAt = savedAt
    }
    // 保存成功后同步基准内容，自动保存后不再误判为未保存
    initialEditContent.value = content
    currentNoteContent.value = content

    // Only refresh key on manual save, not auto-save
    if (!isAutoSave && !showUnsavedDialog.value) {
      refreshKey.value++
    }

    // Only exit edit mode if this is not an auto-save
    if (!isAutoSave && !showUnsavedDialog.value) {
      isEditing.value = false
    }
  } catch (e) {
    console.error('保存失败:', e)
    alert('保存失败，请重试')
  } finally {
    saving.value = false
  }
}

const showExitEditDialog = ref(false)

const handleExitEdit = () => {
  if (isDirty.value) {
    showExitEditDialog.value = true
    return
  }
  isEditing.value = false
}

const confirmExitAndSave = async () => {
  await handleSave(editingContent.value)
  showExitEditDialog.value = false
}

const discardExitEdit = () => {
  editingContent.value = initialEditContent.value
  isEditing.value = false
  showExitEditDialog.value = false
}

const cancelExitEdit = () => {
  showExitEditDialog.value = false
}


const handleShowAbout = async () => {
  try {
    const response = await fetch('/log/about.md')
    if (response.ok) {
      aboutContent.value = await response.text()
      showAboutDialog.value = true
    } else {
      console.error('加载关于信息失败')
    }
  } catch (e) {
    console.error('加载关于信息失败:', e)
  }
}

const goSettings = () => {
  router.push('/settings')
}

const handleCloseAbout = () => {
  showAboutDialog.value = false
}

onMounted(() => { loadCategoryNames(); loadCurrentUser() })

const menuItems = [
  {
    id: 'markdown',
    label: 'Markdown 语法',
    icon: '<path d="M12 2C6.48 2 2 6.48 2 12C2 17.52 6.48 22 12 22C17.52 22 22 17.52 22 12C22 6.48 17.52 2 12 2ZM12 20C7.59 20 4 16.41 4 12C4 7.59 7.59 4 12 4C7.59 4 4 7.59 4 12C4 16.41 7.59 20 12 20ZM11 7H13V9H11V7ZM13 17H11V11H13V17Z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    onClick: () => {
      window.open('https://www.markdown.cn/docs/cheat-sheet', '_blank')
    }
  },
  {
    id: 'settings',
    label: '设置',
    icon: '<path d="M12 15C13.6569 15 15 13.6569 15 12C15 10.3431 13.6569 9 12 9C10.3431 9 9 10.3431 9 12C9 13.6569 10.3431 15 12 15Z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M19.4 15A1.65 1.65 0 0020 12a1.65 1.65 0 00-.6-3l2.1-1.6c.2-.15.25-.4.15-.6l-2-3.4a.5.5 0 00-.6-.2l-2.4 1a1.65 1.65 0 00-1.6-1L12 1h-2l-.5 3.1a1.65 1.65 0 00-1.6 1l-2.4-1a.5.5 0 00-.6.2l-2 3.4c-.1.2-.05.45.15.6L4.6 9A1.65 1.65 0 004 12a1.65 1.65 0 00.6 3l-2.1 1.6c-.2.15-.25.4-.15.6l2 3.4c.1.2.35.25.55.15l2.5-1a1.65 1.65 0 001.6 1L12 21h2l.5-3.1a1.65 1.65 0 001.6-1l2.4 1c.2.1.45 0 .55-.15l2-3.4c.1-.2.05-.45-.15-.6L19.4 15z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    onClick: () => router.push('/settings')
  }
]
</script>

<template>
  <div
    class="home"
    :class="{
      'home--has-note': !!selectedNote,
      'home--folders-collapsed': foldersCollapsed,
      'home--mobile-list': showSidebar || !selectedNote
    }"
  >
    <!-- 1. 窄图标栏 -->
    <nav class="rail" aria-label="主导航">
      <button class="rail__logo" type="button" title="关于云笔记" @click="handleShowAbout">
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 3h9l4 4v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9 12h6M9 16h4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
      </button>
      <button class="rail__item rail__item--active" type="button" @click="railNotes">
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 3h9l4 4v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M9 12h6M9 16h4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>
        <span>笔记</span>
      </button>
      <button class="rail__item" type="button" @click="focusSearch">
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="11" cy="11" r="6.5" stroke="currentColor" stroke-width="1.7"/><path d="M16 16l4 4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>
        <span>搜索</span>
      </button>
      <button class="rail__item" :class="{ 'rail__item--toggled': !foldersCollapsed }" :aria-pressed="!foldersCollapsed" type="button" title="展开/收起分类栏" @click="foldersCollapsed = !foldersCollapsed">
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 7a2 2 0 0 1 2-2h3.2l1.8 2H18a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>
        <span>分类</span>
      </button>
      <button class="rail__item" type="button" :disabled="!selectedNote || isEditing" title="分享当前笔记" @click="railShare">
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3v12M12 3L8 7M12 3l4 4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M5 13v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>
        <span>分享</span>
      </button>
      <div class="rail__spacer"></div>
      <button class="rail__item" type="button" @click="goSettings">
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="3.2" stroke="currentColor" stroke-width="1.7"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>
        <span>设置</span>
      </button>
      <button class="rail__avatar" type="button" :title="username" @click="goSettings"><img v-if="userPicture" :src="userPicture" alt="" referrerpolicy="no-referrer" /><template v-else>{{ (username || '?').slice(0, 1).toUpperCase() }}</template></button>
    </nav>

    <!-- 2+3. 文件夹栏 + 笔记列表栏 -->
    <section class="home__library">
      <NoteList
        ref="noteListRef"
        v-model:search-keyword="searchKeyword"
        :selected-note="selectedNote"
        @select="handleSelectNote"
        @edit="handleEditNote"
        @note-deleted="handleNoteDeleted"
        @settings="goSettings"
        @about="handleShowAbout"
      />
    </section>

    <!-- 4. 主内容区 -->
    <main class="home__main">
      <div v-if="(selectedNote || route.params.noteId) && !isEditing" class="home__main-header">
        <button class="home__back" type="button" aria-label="返回列表" @click="handleBackToList">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M15 5l-7 7 7 7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
        <nav v-if="selectedNote" class="home__crumbs" aria-label="面包屑">
          <span>{{ breadcrumbCategory }}</span>
          <span class="home__crumbs-sep">›</span>
          <span class="home__crumbs-current">{{ selectedNote.title }}</span>
        </nav>
        <NoteActions
          v-if="selectedNote"
          ref="noteActionsRef"
          :is-editing="isEditing"
          :note="selectedNote"
          :content="currentNoteContent"
          @edit="handleEdit"
          @show-toc="handleShowMobileToc"
        />
        <div v-else class="home__direct-note-title">
          {{ decodeURIComponent(String(route.params.noteId || '')).replace(/\.md$/i, '') }}
        </div>
      </div>
      <NoteContent
        ref="noteContentRef"
        :note="selectedNote"
        :is-editing="isEditing"
        :refresh-key="refreshKey"
        @save="(content, isAutoSave) => handleSave(content, isAutoSave || false)"
        @cancel="handleExitEdit"
        @content-loaded="currentNoteContent = $event"
        @update:editing-content="editingContent = $event"
      />
    </main>

    <!-- 5. 右侧大纲栏 -->
    <aside v-if="selectedNote" class="home__outline" aria-label="大纲">
      <div class="home__outline-title">大纲</div>
      <div class="home__outline-list">
        <div v-if="headings.length === 0" class="home__toc-empty">暂无目录</div>
        <template v-for="(heading, index) in headings" :key="index">
          <button
            v-if="heading.level <= 3"
            type="button"
            class="home__outline-item"
            :class="{
              'home__outline-item--h2': heading.level === 2,
              'home__outline-item--h3': heading.level === 3,
              'home__outline-item--active': activeHeadingId === heading.id
            }"
            @click="scrollToHeading(heading.id)"
          >{{ heading.text }}</button>
        </template>
      </div>
      <footer class="home__outline-foot">
        <span>{{ docStats.chars.toLocaleString() }} 字</span>
        <span>阅读约 {{ docStats.minutes }} 分钟</span>
      </footer>
    </aside>

    <!-- 移动端底部标签栏 -->
    <nav class="tabbar" aria-label="移动端导航">
      <button type="button" :class="{ active: showSidebar || !selectedNote }" @click="railNotes">
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 3h9l4 4v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M9 12h6M9 16h4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>
        <span>笔记</span>
      </button>
      <button type="button" @click="focusSearch">
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="11" cy="11" r="6.5" stroke="currentColor" stroke-width="1.7"/><path d="M16 16l4 4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>
        <span>搜索</span>
      </button>
      <button type="button" @click="railNotes">
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 7a2 2 0 0 1 2-2h3.2l1.8 2H18a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>
        <span>分类</span>
      </button>
      <button type="button" @click="goSettings">
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="8" r="3.6" stroke="currentColor" stroke-width="1.7"/><path d="M4.5 20c1.4-3.2 4.2-4.8 7.5-4.8s6.1 1.6 7.5 4.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>
        <span>我的</span>
      </button>
    </nav>

    <div v-if="showMobileToc" class="home__mobile-toc" role="dialog" aria-modal="true" aria-label="笔记目录">
      <button class="home__mobile-toc-overlay" type="button" aria-label="关闭目录" @click="handleCloseMobileToc"></button>
      <section class="home__mobile-toc-panel">
        <div class="home__mobile-toc-header">
          <span>目录</span>
          <button class="home__mobile-toc-close" type="button" aria-label="关闭目录" @click="handleCloseMobileToc">×</button>
        </div>
        <div class="home__mobile-toc-list">
          <div v-if="headings.length === 0" class="home__toc-empty">暂无目录</div>
          <template v-for="(heading, index) in headings" :key="index">
            <button
              v-if="heading.level <= 3"
              class="home__mobile-toc-item"
              :class="{
                'home__mobile-toc-item--h2': heading.level === 2,
                'home__mobile-toc-item--h3': heading.level === 3,
                'home__mobile-toc-item--active': activeHeadingId === heading.id
              }"
              type="button"
              @click="handleMobileTocSelect(heading.id)"
            >
              {{ heading.text }}
            </button>
          </template>
        </div>
      </section>
    </div>
    <InfoDialog
      :show="showAboutDialog"
      title="关于"
      :content="aboutContent"
      @close="handleCloseAbout"
    />
    <ConfirmDialog
      :show="showExitEditDialog"
      title="退出编辑"
      message="当前笔记有未保存的修改，是否保存后退出？"
      confirm-text="保存并退出"
      cancel-text="继续编辑"
      discard-text="不保存退出"
      type="warning"
      @confirm="confirmExitAndSave"
      @cancel="cancelExitEdit"
      @discard="discardExitEdit"
    />
    <ConfirmDialog
      :show="showUnsavedDialog"
      title="未保存的更改"
      message="当前笔记有未保存的更改，是否保存后再切换？"
      confirm-text="保存"
      cancel-text="取消"
      discard-text="不保存"
      type="warning"
      @confirm="handleUnsavedSave"
      @cancel="handleUnsavedCancel"
      @discard="handleUnsavedDiscard"
    />
  </div>
</template>

<style scoped>
/* ===== 五区布局：图标栏 56 / 文件夹+列表 540 / 正文 / 大纲 200 ===== */
.home {
  display: grid;
  grid-template-columns: 56px 572px minmax(0, 1fr);
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  background: #ffffff;
}
.home--has-note { grid-template-columns: 56px 572px minmax(0, 1fr) 200px; }
.home--folders-collapsed { grid-template-columns: 56px 340px minmax(0, 1fr); }
.home--folders-collapsed.home--has-note { grid-template-columns: 56px 340px minmax(0, 1fr) 200px; }
.home--folders-collapsed :deep(.library) { grid-template-columns: 0 340px; width: 340px; flex-basis: 340px; }
.home--folders-collapsed :deep(.library__categories) { display: none; }

/* 1. 窄图标栏 */
.rail {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 14px 6px calc(12px + env(safe-area-inset-bottom));
  border-right: 1px solid #eeeeea;
  background: #f7f7f5;
  min-height: 0;
}
.rail__logo {
  width: 36px; height: 36px; margin-bottom: 14px;
  display: grid; place-items: center;
  border: 0; border-radius: 50%;
  background: #111111; color: #ffffff; cursor: pointer;
}
.rail__logo svg { width: 19px; height: 19px; }
.rail__item {
  width: 46px; height: 52px; padding: 7px 0 6px; justify-content: center;
  display: flex; flex-direction: column; align-items: center; gap: 3px;
  border: 0; border-radius: 12px; background: transparent;
  color: #6f6f6a; font: inherit; font-size: 10px; cursor: pointer;
  transition: background .14s ease, color .14s ease;
}
.rail__item svg { width: 20px; height: 20px; }
.rail__item:hover { background: #efefec; color: #111111; }
.rail__item--active { background: #111111; color: #ffffff; }
.rail__item--active:hover { background: #2b2b28; color: #ffffff; }
.rail__item:disabled { opacity: 1; color: #bdbdb7; cursor: default; }
.rail__item--toggled { background: #ececea; color: #111111; }
.rail__item--toggled:hover { background: #e4e4df; }
.rail__item:disabled:hover { background: transparent; color: #6f6f6a; }
.rail__spacer { flex: 1; }
.rail__avatar {
  width: 32px; height: 32px; margin-top: 8px;
  border: 0; border-radius: 50%;
  background: #e8e8e3; color: #3d3d3a;
  font: inherit; font-size: 13px; font-weight: 650; cursor: pointer;
}
.rail__avatar:hover { background: #deded8; }
.rail__avatar img { width: 100%; height: 100%; border-radius: 50%; object-fit: cover; display: block; }

/* 2+3. 文件夹 + 列表 */
.home__library { min-width: 0; min-height: 0; overflow: hidden; display: flex; }
.home__library > * { flex: 1; min-width: 0; }

/* 4. 主内容区 */
.home__main {
  min-width: 0; min-height: 0;
  display: flex; flex-direction: column; overflow: hidden;
  background: #ffffff;
}
.home__main-header {
  flex-shrink: 0;
  display: flex; align-items: center; gap: 10px;
  min-height: 54px; padding: 8px 20px;
  border-bottom: 1px solid #eeeeea;
  background: rgba(255, 255, 255, .88);
  backdrop-filter: blur(12px);
}
.home__back {
  display: none;
  width: 34px; height: 34px; flex: 0 0 34px;
  place-items: center; padding: 0;
  border: 1px solid #e5e5e0; border-radius: 50%;
  background: #ffffff; color: #111111; cursor: pointer;
}
.home__back svg { width: 17px; height: 17px; }
.home__crumbs {
  display: flex; align-items: center; gap: 7px;
  min-width: 0; font-size: 13.5px; color: #a3a39d;
  overflow: hidden; white-space: nowrap;
}
.home__crumbs-sep { color: #d9d9d3; }
.home__crumbs-current {
  color: #111111; font-weight: 600;
  overflow: hidden; text-overflow: ellipsis;
}
.home__direct-note-title { font-size: 15px; font-weight: 650; color: #111111; }
/* NoteActions 在新顶栏里只保留圆形图标按钮 */
.home__main-header :deep(.note-actions) { flex: 0 0 auto; margin-left: auto; }
.home__main-header :deep(.note-actions__info) { display: none; }
.home__main-header :deep(.note-actions__buttons) { gap: 8px; margin-left: 0; }
.home__main-header :deep(.note-actions__button) {
  width: 36px; height: 36px; padding: 0;
  justify-content: center; border-radius: 50%;
}
.home__main-header :deep(.note-actions__button-text),
.home__main-header :deep(.note-actions__share-text) { display: none; }

/* 5. 右侧大纲栏 */
.home__outline {
  display: flex; flex-direction: column;
  min-height: 0; padding: 18px 14px 14px;
  border-left: 1px solid #eeeeea;
  background: #fbfbfa;
}
.home__outline-title { padding: 0 8px 10px; font-size: 13px; font-weight: 650; color: #111111; }
.home__outline-list { flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: thin; }
.home__outline-item {
  display: block; width: 100%;
  padding: 6px 8px 6px 12px;
  border: 0; border-left: 2px solid transparent;
  background: transparent; color: #6f6f6a;
  font: inherit; font-size: 13px; line-height: 1.5; text-align: left;
  cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  transition: color .13s ease, border-color .13s ease;
}
.home__outline-item:hover { color: #111111; }
.home__outline-item--h2 { padding-left: 12px; }
.home__outline-item--h3 { padding-left: 24px; font-size: 12.5px; color: #a3a39d; }
.home__outline-item--active { color: #111111; font-weight: 650; border-left-color: #111111; }
.home__toc-empty { padding: 20px 8px; font-size: 13px; color: #a3a39d; }
.home__outline-foot {
  flex-shrink: 0; display: flex; flex-direction: column; gap: 3px;
  padding: 12px 8px 2px; border-top: 1px solid #eeeeea;
  font-size: 12px; color: #a3a39d; font-variant-numeric: tabular-nums;
}

/* 移动端底部标签栏（桌面隐藏） */
.tabbar { display: none; }
.home__mobile-toc { display: none; }

/* 窄桌面：收起大纲 */
@media (max-width: 1400px) {
  .home--has-note { grid-template-columns: 56px 572px minmax(0, 1fr); }
  .home--folders-collapsed.home--has-note { grid-template-columns: 56px 340px minmax(0, 1fr); }
  .home__outline { display: none; }
}
@media (max-width: 1180px) {
  .home { grid-template-columns: 56px 508px minmax(0, 1fr); }
  .home--has-note { grid-template-columns: 56px 508px minmax(0, 1fr); }
  .home--folders-collapsed, .home--folders-collapsed.home--has-note {
    grid-template-columns: 56px 300px minmax(0, 1fr);
  }
  .home--folders-collapsed :deep(.library) { grid-template-columns: 0 300px; width: 300px; flex-basis: 300px; }
}

/* 移动端：单栏 + 底部标签栏 */
@media (max-width: 768px) {
  .home, .home--has-note, .home--folders-collapsed, .home--folders-collapsed.home--has-note {
    grid-template-columns: minmax(0, 1fr);
  }
  .rail, .home__outline { display: none; }
  .home__library, .home__main { height: 100%; min-height: 0; }
  .home--mobile-list .home__main { display: none; }
  .home:not(.home--mobile-list) .home__library { display: none; }
  .home__main { padding-bottom: calc(58px + env(safe-area-inset-bottom)); }
  .home__main-header { padding: 8px 12px; min-height: 50px; }
  .home__back { display: grid; }
  .home__crumbs { font-size: 13px; }
  .tabbar {
    position: fixed; left: 0; right: 0; bottom: 0; z-index: 900;
    display: grid; grid-template-columns: repeat(4, 1fr);
    padding: 6px 8px calc(6px + env(safe-area-inset-bottom));
    border-top: 1px solid #e5e5e0;
    background: rgba(255, 255, 255, .92);
    backdrop-filter: blur(14px);
  }
  .tabbar button {
    display: flex; flex-direction: column; align-items: center; gap: 2px;
    padding: 5px 0 3px; border: 0; border-radius: 12px; background: transparent;
    color: #a3a39d; font: inherit; font-size: 10px; cursor: pointer;
  }
  .tabbar button svg { width: 21px; height: 21px; }
  .tabbar button.active { color: #111111; font-weight: 650; }
  .home__mobile-toc {
    position: fixed; inset: 0; z-index: 1000;
    display: flex; align-items: flex-end;
  }
  .home__mobile-toc-overlay {
    position: absolute; inset: 0; padding: 0; border: 0;
    background: rgba(17, 17, 17, .4); backdrop-filter: blur(4px);
  }
  .home__mobile-toc-panel {
    position: relative; z-index: 1;
    display: flex; flex-direction: column;
    width: 100%; max-height: 72vh; min-height: 180px;
    overflow: hidden; border-radius: 24px 24px 0 0;
    background: #ffffff; box-shadow: 0 -12px 40px rgba(0, 0, 0, .16);
  }
  .home__mobile-toc-header {
    display: flex; flex-shrink: 0; align-items: center; justify-content: space-between;
    padding: 14px 16px; border-bottom: 1px solid #e5e5e0;
    font-size: 16px; font-weight: 600;
  }
  .home__mobile-toc-close {
    width: 32px; height: 32px; padding: 0; border: 0; border-radius: 999px;
    background: #f0f0ee; color: #3d3d3a; font-size: 24px; line-height: 30px;
  }
  .home__mobile-toc-list {
    min-height: 0; overflow-y: auto;
    padding: 8px 0 max(12px, env(safe-area-inset-bottom));
    -webkit-overflow-scrolling: touch;
  }
  .home__mobile-toc-item {
    display: block; width: 100%; padding: 10px 18px;
    border: 0; border-left: 3px solid transparent; background: transparent;
    color: #55554f; font-family: inherit; font-size: 14px; line-height: 1.5; text-align: left;
  }
  .home__mobile-toc-item--h2 { padding-left: 24px; }
  .home__mobile-toc-item--h3 { padding-left: 40px; color: #a3a39d; font-size: 13px; }
  .home__mobile-toc-item--active { background: #ececea; color: #111111; font-weight: 550; }
}
</style>
