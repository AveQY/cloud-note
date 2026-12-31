<template>
  <div class="settings-page">
    <header class="settings-page__header">
      <div class="settings-page__header-content">
        <button class="settings-page__back" @click="router.push('/')">
          <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M19 12H5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M12 19L5 12L12 5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </button>
        <h1 class="settings-page__title">设置</h1>
      </div>
    </header>
    <main class="settings-page__main">
      <div class="settings-page__list-container">
        <section class="settings-page__section">
          <h2 class="settings-page__section-title">备份与还原</h2>
          <p class="settings-page__section-desc">管理您的笔记和数据备份</p>
        </section>
        <div class="settings-page__list-item" @click="backupNotes('notes')">
          <div class="settings-page__list-item-left">
            <div class="settings-page__list-item-icon-wrapper settings-page__list-item-icon-wrapper--blue">
              <svg class="settings-page__list-item-icon" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M19 21H5C4.46957 21 4 20.5304 4 20V4C4 3.46957 4.46957 3 5 3H17" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                <path d="M16 3H20L22 5V8" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                <path d="M7 12L12 7L17 12" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                <path d="M12 7V17" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </div>
            <span class="settings-page__list-item-label">备份笔记</span>
          </div>
          <svg class="settings-page__list-item-arrow" viewBox="0 0 24 24" fill="none">
            <path d="M9 18L15 12L9 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </div>
        <div class="settings-page__list-item" @click="openFilePicker">
          <div class="settings-page__list-item-left">
            <div class="settings-page__list-item-icon-wrapper settings-page__list-item-icon-wrapper--green">
              <svg class="settings-page__list-item-icon" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M19 21H5C4.46957 21 4 20.5304 4 20V4C4 3.46957 4.46957 3 5 3H17" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                <path d="M16 3H20L22 5V8" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                <path d="M17 12L12 17L7 12" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                <path d="M12 17V7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </div>
            <span class="settings-page__list-item-label">从文件还原</span>
          </div>
          <svg class="settings-page__list-item-arrow" viewBox="0 0 24 24" fill="none">
            <path d="M9 18L15 12L9 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </div>
      </div>
      <div class="settings-page__list-container">
        <section class="settings-page__section">
          <h2 class="settings-page__section-title">当前账号</h2>
        </section>
        <div class="settings-page__list-item settings-page__list-item--google">
          <div class="settings-page__list-item-left">
            <img v-if="currentUser?.picture" :src="currentUser.picture" alt="" class="settings-page__avatar" referrerpolicy="no-referrer" />
            <div v-else class="settings-page__list-item-icon-wrapper">
              <span class="settings-page__google-g">G</span>
            </div>
            <div class="settings-page__google-text">
              <span class="settings-page__list-item-label">{{ currentUser?.name || 'Google 账号' }}</span>
              <span class="settings-page__google-status">{{ currentUser ? `${currentUser.email}${currentUser.role === 'admin' ? ' · 管理员' : ''}` : '加载中…' }}</span>
            </div>
          </div>
        </div>
        <div class="settings-page__list-item settings-page__list-item--google">
          <div class="settings-page__list-item-left">
            <div class="settings-page__list-item-icon-wrapper">
              <svg class="settings-page__list-item-icon" viewBox="0 0 24 24" fill="none"><rect x="3" y="11" width="18" height="11" rx="2" stroke="currentColor" stroke-width="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4" stroke="currentColor" stroke-width="2"/></svg>
            </div>
            <div class="settings-page__google-text">
              <span class="settings-page__list-item-label">备用密码</span>
              <span class="settings-page__google-status">{{ currentUser?.hasPassword ? '已设置，可用邮箱+密码登录' : '未设置，设置后可用邮箱+密码登录' }}</span>
            </div>
          </div>
          <button class="settings-page__google-unbind" @click="showSetPassword = !showSetPassword">{{ currentUser?.hasPassword ? '修改' : '设置' }}</button>
        </div>
        <form v-if="showSetPassword" class="settings-page__pwform" @submit.prevent="submitSetPassword">
          <input v-model="newBackupPassword" type="password" placeholder="新密码，至少 10 位" autocomplete="new-password" />
          <input v-model="confirmBackupPassword" type="password" placeholder="再输入一次" autocomplete="new-password" />
          <button type="submit" :disabled="settingPassword">{{ settingPassword ? '保存中…' : '保存备用密码' }}</button>
        </form>
        <div class="settings-page__list-item settings-page__list-item--logout" @click="confirmLogout">
          <div class="settings-page__list-item-left">
            <div class="settings-page__list-item-icon-wrapper settings-page__list-item-icon-wrapper--danger">
              <svg class="settings-page__list-item-icon" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M9 21H5C4.46957 21 4 20.5304 4 20V4C4 3.46957 4.46957 3 5 3H9" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                <path d="M16 17V19" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                <path d="M21 9L16 14L11 9" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </div>
            <span class="settings-page__list-item-label settings-page__list-item-label--danger">退出登录</span>
          </div>
          <svg class="settings-page__list-item-arrow" viewBox="0 0 24 24" fill="none">
            <path d="M9 18L15 12L9 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </div>
      </div>
    </main>
    <input ref="fileInputRef" type="file" accept=".zip" class="settings-page__file-input" @change="handleFileRestore" />
    <ConfirmDialog
      :show="showRestoreConflict"
      title="笔记已存在"
      :message="restoreConflictMessage"
      confirm-text="覆盖导入"
      cancel-text="取消"
      type="warning"
      @confirm="confirmRestoreOverwrite"
      @cancel="cancelRestoreOverwrite"
    />
    <ConfirmDialog
      :show="showRestoreSuccess"
      title="数据已恢复"
      message="数据已恢复到当前账号。"
      confirm-text="确定"
      cancel-text="取消"
      type="warning"
      @confirm="handleRestoreSuccessConfirm"
      @cancel="showRestoreSuccess = false"
    />
    <ConfirmDialog
      :show="showLogoutConfirm"
      title="确认退出登录"
      message="确定要退出登录吗？"
      confirm-text="退出"
      cancel-text="取消"
      type="warning"
      @confirm="handleLogoutConfirm"
      @cancel="showLogoutConfirm = false"
    />
    <AlertDialog
      :show="showAlert"
      :title="alertTitle"
      :message="alertMessage"
      confirm-text="确定"
      type="info"
      @confirm="showAlert = false"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import ConfirmDialog from './ConfirmDialog.vue'
import AlertDialog from './AlertDialog.vue'

const router = useRouter()

const isUploading = ref(false)
const fileInputRef = ref<HTMLInputElement | null>(null)
const showAlert = ref(false)
const alertTitle = ref('提示')
const alertMessage = ref('')
const showRestoreSuccess = ref(false)
const showRestoreConflict = ref(false)
const restoreConflictMessage = ref('')
const pendingRestoreFile = ref<File | null>(null)
const showLogoutConfirm = ref(false)
const currentUser = ref<{ id: string; email: string; name: string; picture: string; role: string; hasPassword?: boolean } | null>(null)
const showSetPassword = ref(false)
const newBackupPassword = ref('')
const confirmBackupPassword = ref('')
const settingPassword = ref(false)
const submitSetPassword = async () => {
  if (newBackupPassword.value.length < 10) { alertTitle.value = '密码太短'; alertMessage.value = '备用密码至少 10 位'; showAlert.value = true; return }
  if (newBackupPassword.value !== confirmBackupPassword.value) { alertTitle.value = '两次输入不一致'; alertMessage.value = '请重新输入'; showAlert.value = true; return }
  settingPassword.value = true
  try {
    const r = await fetch('/api/auth/password/set', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: newBackupPassword.value })
    })
    const data = await r.json()
    if (r.ok && data.success) {
      if (currentUser.value) currentUser.value.hasPassword = true
      showSetPassword.value = false
      newBackupPassword.value = ''; confirmBackupPassword.value = ''
      alertTitle.value = '已设置'; alertMessage.value = '备用密码已保存，之后可用邮箱+密码登录'
    } else { alertTitle.value = '设置失败'; alertMessage.value = data.message || '请重试' }
  } catch { alertTitle.value = '设置失败'; alertMessage.value = '请重试' }
  settingPassword.value = false
  showAlert.value = true
}

onMounted(async () => {
  try {
    const res = await fetch('/api/me')
    if (res.ok) currentUser.value = (await res.json()).user || null
  } catch {}
})

const backupNotes = async (type: string) => {
  try {
    const response = await fetch(`/api/backup?type=${type}`)
    if (!response.ok) {
      let errorMsg = '备份失败'
      try {
        const errData = await response.json()
        if (errData.error) errorMsg = errData.error
      } catch {}
      throw new Error(errorMsg)
    }
    const blob = await response.blob()
    const url = window.URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `backup-${type}-${Date.now()}.zip`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    window.URL.revokeObjectURL(url)
  } catch (error) {
    console.error('备份失败:', error)
    alertTitle.value = '错误'
    alertMessage.value = error instanceof Error ? error.message : '备份失败，请重试'
    showAlert.value = true
  }
}

const openFilePicker = () => {
  fileInputRef.value?.click()
}

const handleFileRestore = async (event: Event, overwrite = false) => {
  const input = event.target as HTMLInputElement
  const file = overwrite ? pendingRestoreFile.value : input.files?.[0]
  if (!file) return

  isUploading.value = true
  if (!overwrite) showRestoreSuccess.value = false

  try {
    const formData = new FormData()
    formData.append('file', file)
    const endpoint = overwrite ? '/api/restore?overwrite=true' : '/api/restore'
    const response = await fetch(endpoint, { method: 'POST', body: formData })
    const data = await response.json()

    if (response.status === 409 && data.code === 'NOTE_CONFLICT') {
      pendingRestoreFile.value = file
      restoreConflictMessage.value = `${data.message || '发现同名笔记'}，是否覆盖本机已有笔记？`
      showRestoreConflict.value = true
    } else if (response.ok && data.success) {
      pendingRestoreFile.value = null
      if (data.dataRestored) {
        showRestoreSuccess.value = true
      } else {
        alertTitle.value = '成功'
        alertMessage.value = '恢复成功'
        showAlert.value = true
        setTimeout(() => router.push('/'), 1500)
      }
    } else {
      alertTitle.value = '错误'
      alertMessage.value = data.message || '恢复失败'
      showAlert.value = true
    }
  } catch {
    alertTitle.value = '错误'
    alertMessage.value = '恢复失败，请重试'
    showAlert.value = true
  } finally {
    isUploading.value = false
    if (!overwrite) input.value = ''
  }
}

const confirmRestoreOverwrite = async () => {
  showRestoreConflict.value = false
  if (!pendingRestoreFile.value) return
  const file = pendingRestoreFile.value
  const syntheticEvent = { target: { files: [file], value: '' } } as unknown as Event
  await handleFileRestore(syntheticEvent, true)
}

const cancelRestoreOverwrite = () => {
  showRestoreConflict.value = false
  pendingRestoreFile.value = null
  if (fileInputRef.value) fileInputRef.value.value = ''
}

const handleRestoreSuccessConfirm = () => {
  showRestoreSuccess.value = false
  router.push('/')
}

const confirmLogout = () => {
  showLogoutConfirm.value = true
}

const handleLogoutConfirm = async () => {
  showLogoutConfirm.value = false
  try {
    await fetch('/api/logout', { method: 'POST' })
  } catch {}
  localStorage.removeItem('isLoggedIn')
  localStorage.removeItem('loginTime')
  localStorage.removeItem('expireTime')
  router.push('/login')
}

</script>

<style scoped>
.settings-page {
  width: 100%;
  height: 100%;
  background-color: var(--bg-color);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.settings-page__header {
  padding: 16px 24px;
  background: rgba(255, 255, 255, 0.85);
  backdrop-filter: blur(12px);
  border-bottom: 1px solid #eeeeea;
  color: #111111;
  flex-shrink: 0;
}

.settings-page__header-content {
  display: flex;
  align-items: center;
  gap: 16px;
}

.settings-page__back {
  width: 38px;
  height: 38px;
  background: #ffffff;
  border: 1px solid #e5e5e0;
  border-radius: 999px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.2s ease;
  flex-shrink: 0;
}

.settings-page__back svg {
  width: 20px;
  height: 20px;
  color: #111111;
}

.settings-page__back:hover {
  background: #f0f0ee;
}

.settings-page__title {
  margin: 0;
  font-size: 19px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: #111111;
}

.settings-page__main {
  flex: 1;
  overflow-y: auto;
  padding: 28px 20px 48px;
  -webkit-overflow-scrolling: touch;
}

.settings-page__list-container {
  max-width: 720px;
  margin: 0 auto 20px;
  background: #fff;
  border: 1px solid #e5e5e0;
  border-radius: 18px;
  overflow: hidden;
}

.settings-page__section {
  padding: 20px 20px 12px;
}

.settings-page__section-title {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  color: var(--text-primary);
}

.settings-page__section-desc {
  margin: 4px 0 0;
  font-size: 14px;
  color: var(--text-secondary);
}

.settings-page__list-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px;
  cursor: pointer;
  transition: background 0.2s ease;
  border-top: 1px solid #eeeeea;
}

.settings-page__list-item:hover {
  background: #f7f7f5;
}

.settings-page__list-item-left {
  display: flex;
  align-items: center;
  gap: 14px;
}

.settings-page__list-item-icon-wrapper {
  width: 38px;
  height: 38px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
}

.settings-page__list-item-icon-wrapper--blue {
  background: #f0f0ee;
  color: #111111;
}

.settings-page__list-item-icon-wrapper--green {
  background: #f0f0ee;
  color: #3d3d3a;
}

.settings-page__list-item-icon-wrapper--red {
  background: #fef3f2;
  color: #d92d20;
}

.settings-page__list-item-icon-wrapper--danger {
  background: #fef3f2;
  color: #d92d20;
}

.settings-page__list-item-icon {
  width: 20px;
  height: 20px;
}

.settings-page__list-item-label {
  font-size: 15px;
  font-weight: 500;
  color: var(--text-primary);
}

.settings-page__list-item-label--danger {
  color: #d92d20;
}

.settings-page__list-item-arrow {
  width: 20px;
  height: 20px;
  color: var(--text-secondary);
  flex-shrink: 0;
}

.settings-page__list-item--logout {
  border-top: 1px solid var(--border-color);
}

.settings-page__file-input {
  display: none;
}

.reset-password-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(17, 17, 17, 0.4);
  backdrop-filter: blur(6px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
  padding: 20px;
}

.reset-password-dialog {
  background: #fff;
  border-radius: 24px;
  width: 100%;
  max-width: 400px;
  box-shadow: 0 16px 48px rgba(0, 0, 0, 0.14);
  overflow: hidden;
  animation: dialog-slide-up 0.3s cubic-bezier(0.4, 0, 0.2, 1);
}

@keyframes dialog-slide-up {
  from {
    opacity: 0;
    transform: translateY(30px) scale(0.95);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

.reset-password__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 20px 20px 8px;
  background: #ffffff;
}

.reset-password__title {
  margin: 0;
  font-size: 18px;
  font-weight: 700;
  letter-spacing: -0.01em;
  color: #111111;
}

.reset-password__close {
  width: 32px;
  height: 32px;
  border: none;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.15);
  color: #fff;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.3s ease;
  flex-shrink: 0;
}

.reset-password__close svg {
  width: 18px;
  height: 18px;
}

.reset-password__close:active {
  background: rgba(255, 255, 255, 0.25);
  transform: scale(0.95);
}

.reset-password__content {
  padding: 20px;
}

.reset-password__success {
  color: #56ab2f;
  font-size: 14px;
  margin: 0 0 16px;
  padding: 12px;
  background: rgba(86, 171, 47, 0.1);
  border-radius: 8px;
  text-align: center;
}

.reset-password__error {
  color: #d92d20;
  font-size: 14px;
  margin: 0 0 16px;
  padding: 12px;
  background: rgba(255, 107, 107, 0.1);
  border-radius: 8px;
  text-align: center;
}

.reset-password__field {
  margin-bottom: 16px;
}

.reset-password__field:last-of-type {
  margin-bottom: 20px;
}

.reset-password__label {
  display: block;
  font-size: 14px;
  font-weight: 500;
  color: #666;
  margin-bottom: 8px;
}

.reset-password__input {
  width: 100%;
  padding: 14px 16px;
  border: 2px solid #f0f0ee;
  border-radius: 12px;
  font-size: 15px;
  outline: none;
  transition: all 0.3s ease;
  background: #f7f7f5;
  box-sizing: border-box;
}

.reset-password__input:focus {
  border-color: var(--primary-color);
  background: #fff;
  box-shadow: 0 0 0 4px rgba(17, 17, 17, 0.1);
}

.reset-password__input:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.reset-password__actions {
  display: flex;
  gap: 12px;
  margin-top: 20px;
}

.reset-password__btn {
  flex: 1;
  padding: 14px 20px;
  border: none;
  border-radius: 12px;
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
  display: flex;
  align-items: center;
  justify-content: center;
}

.reset-password__btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.reset-password__btn--cancel {
  background: #f0f0ee;
  color: #666;
}

.reset-password__btn--cancel:active:not(:disabled) {
  background: #e8e8e8;
  transform: scale(0.98);
}

.reset-password__btn--confirm {
  background: #111111;
  color: #fff;
  box-shadow: 0 4px 12px rgba(17, 17, 17, 0.3);
}

.reset-password__btn--confirm:active:not(:disabled) {
  transform: scale(0.98);
  box-shadow: 0 2px 8px rgba(17, 17, 17, 0.2);
}

.dialog-fade-enter-active,
.dialog-fade-leave-active {
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
}

.dialog-fade-enter-from,
.dialog-fade-leave-to {
  opacity: 0;
  transform: translateY(30px) scale(0.95);
}

@media (max-width: 768px) {
  .settings-page__header {
    padding: 16px 20px;
  }

  .settings-page__main {
    padding: 20px 16px;
  }

  .settings-page__section {
    padding: 16px 16px 8px;
  }

  .settings-page__list-item {
    padding: 14px 16px;
  }

  .reset-password-dialog {
    max-width: 100%;
  }
}

.settings-page__avatar { width: 36px; height: 36px; border-radius: 50%; object-fit: cover; flex-shrink: 0; }
.settings-page__google-g { font-weight: 600; font-size: 17px; color: #1d1d1f; }
.settings-page__google-text { display: flex; flex-direction: column; gap: 2px; }
.settings-page__google-status { font-size: 12.5px; color: #86868b; }
.settings-page__google-btn { flex-shrink: 0; }
.settings-page__google-unbind {
  flex-shrink: 0; border: 1px solid #e5e5e0; background: #fff; color: #1d1d1f;
  border-radius: 999px; padding: 6px 14px; font-size: 13px; cursor: pointer;
}
.settings-page__google-unbind:hover { background: #f7f7f5; }

.settings-page__pwform { display: flex; flex-direction: column; gap: 10px; padding: 14px 18px; }
.settings-page__pwform input { height: 44px; border: 1px solid #e5e5e0; border-radius: 12px; padding: 0 14px; font-size: 15px; background: #f7f7f5; outline: none; }
.settings-page__pwform button { height: 44px; border: none; border-radius: 999px; background: #111111; color: #fff; font-size: 15px; font-weight: 600; cursor: pointer; }
</style>
