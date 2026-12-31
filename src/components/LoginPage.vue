<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'

const router = useRouter()
const error = ref('')
const googleEnabled = ref(false)
const configLoaded = ref(false)
const email = ref('')
const password = ref('')
const loggingIn = ref(false)
const passwordLogin = async () => {
  if (!email.value || !password.value || loggingIn.value) return
  loggingIn.value = true
  error.value = ''
  try {
    const r = await fetch('/api/auth/password/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.value, password: password.value })
    })
    const data = await r.json()
    if (r.ok && data.success) router.push('/')
    else error.value = data.message || '登录失败'
  } catch { error.value = '登录失败，请重试' }
  loggingIn.value = false
}

const initGoogleButton = (clientId: string) => {
  const render = () => {
    const google = (window as any).google
    const el = document.getElementById('google-signin-btn')
    if (!google?.accounts?.id || !el) return
    google.accounts.id.initialize({
      client_id: clientId,
      callback: async (resp: any) => {
        try {
          const r = await fetch('/api/auth/google/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ credential: resp.credential })
          })
          const data = await r.json()
          if (r.ok && data.success) router.push('/')
          else error.value = data.message || 'Google 登录失败'
        } catch { error.value = 'Google 登录失败，请重试' }
      }
    })
    google.accounts.id.renderButton(el, {
      type: 'standard', theme: 'outline', size: 'large',
      text: 'signin_with', shape: 'pill', width: 320, locale: 'zh-CN'
    })
  }
  if ((window as any).google?.accounts?.id) return render()
  const script = document.createElement('script')
  script.src = 'https://accounts.google.com/gsi/client'
  script.async = true
  script.onload = render
  document.head.appendChild(script)
}

onMounted(async () => {
  try {
    const res = await fetch('/api/auth/config')
    if (res.ok) {
      const cfg = await res.json()
      googleEnabled.value = Boolean(cfg.googleEnabled && cfg.googleClientId)
      if (googleEnabled.value) initGoogleButton(cfg.googleClientId)
    }
  } catch {}
  configLoaded.value = true
})
</script>


<template>
  <div class="login-page">
    <div class="login-card">
      <div class="login-card__header">
        <div class="login-card__mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M6 3.5h9L19 7.5V20a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 20V5A1.5 1.5 0 0 1 6.5 3.5H6Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>
            <path d="M8.5 9h7M8.5 12.5h7M8.5 16h4.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
          </svg>
        </div>
        <h1 class="login-card__title">云笔记</h1>
        <p class="login-card__subtitle">登录以继续</p>
      </div>
      <div class="login-card__body">
        <div class="login-card__form">
          <div v-if="error" class="login-card__error">{{ error }}</div>
          <div v-if="googleEnabled" id="google-signin-btn" class="login-card__google-wrap"></div>
          <p v-else-if="configLoaded" class="login-card__error">Google 登录尚未配置，请联系管理员</p>
          <p class="login-card__hint">使用 Google 账号登录，新用户自动注册；每个账号的笔记互不可见</p>
          <div class="login-card__divider"><span>或使用备用密码</span></div>
          <form class="login-card__pwform" @submit.prevent="passwordLogin">
            <input v-model="email" type="email" placeholder="邮箱" autocomplete="username" />
            <input v-model="password" type="password" placeholder="备用密码（在设置里设置）" autocomplete="current-password" />
            <button type="submit" :disabled="loggingIn">{{ loggingIn ? '登录中…' : '邮箱密码登录' }}</button>
          </form>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.login-page {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px 16px;
  background: #f7f7f5;
}

.login-card {
  width: 400px;
  max-width: 100%;
  background: #ffffff;
  border: 1px solid #e5e5e0;
  border-radius: 24px;
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.06);
  padding: 44px 40px 36px;
}

.login-card__header {
  text-align: center;
  margin-bottom: 32px;
}

.login-card__mark {
  width: 56px;
  height: 56px;
  margin: 0 auto 18px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #111111;
  color: #ffffff;
  border-radius: 50%;
}

.login-card__mark svg {
  width: 27px;
  height: 27px;
}

.login-card__title {
  font-size: 28px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: #111111;
  margin: 0 0 6px;
}

.login-card__subtitle {
  font-size: 15px;
  color: #6f6f6a;
  margin: 0;
}

.login-card__form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.login-card__field {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.login-card__label {
  font-size: 13px;
  font-weight: 550;
  color: #3d3d3a;
  padding-left: 4px;
}

.login-card__input {
  width: 100%;
  height: 50px;
  padding: 0 16px;
  border: 1px solid #e5e5e0;
  border-radius: 14px;
  background: #f7f7f5;
  font-size: 16px;
  color: #111111;
  outline: none;
  transition: border-color 0.15s ease, background 0.15s ease, box-shadow 0.15s ease;
}

.login-card__input::placeholder {
  color: #a3a39d;
}

.login-card__input:focus {
  background: #ffffff;
  border-color: #111111;
  box-shadow: 0 0 0 3px rgba(17, 17, 17, 0.08);
}

.login-card__input:disabled {
  opacity: 0.55;
}

.login-card__captcha-wrapper {
  display: flex;
  gap: 10px;
  align-items: stretch;
}

.login-card__input--captcha {
  flex: 1;
  min-width: 0;
}

.login-card__captcha-image {
  width: 118px;
  height: 50px;
  flex-shrink: 0;
  border: 1px solid #e5e5e0;
  border-radius: 14px;
  cursor: pointer;
  object-fit: cover;
  transition: border-color 0.15s ease;
}

.login-card__captcha-image:hover {
  border-color: #c9c9c3;
}

.login-card__captcha-placeholder {
  width: 118px;
  height: 50px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #f7f7f5;
  border: 1px solid #e5e5e0;
  border-radius: 14px;
  font-size: 13px;
  color: #a3a39d;
}

.login-card__error {
  padding: 11px 14px;
  background: #fef3f2;
  border: 1px solid #f5d6d2;
  color: #b42318;
  border-radius: 12px;
  font-size: 14px;
  text-align: center;
}

.login-card__button {
  height: 52px;
  margin-top: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: 999px;
  background: #111111;
  color: #ffffff;
  font-size: 16px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s ease, transform 0.1s ease, opacity 0.15s ease;
}

.login-card__button:hover:not(:disabled) {
  background: #2b2b28;
}

.login-card__button:active:not(:disabled) {
  transform: scale(0.99);
}

.login-card__button:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.login-card__loading {
  width: 20px;
  height: 20px;
  animation: spin 1s linear infinite;
}

.login-card__hint {
  margin: 4px 0 0;
  text-align: center;
  font-size: 12.5px;
  color: #a3a39d;
}

@keyframes spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

@media (max-width: 480px) {
  .login-card {
    padding: 36px 24px 30px;
    border-radius: 20px;
  }
}
.login-card__divider {
  display: flex; align-items: center; gap: 12px;
  color: #a3a3a3; font-size: 12px;
}
.login-card__divider::before, .login-card__divider::after {
  content: ''; flex: 1; height: 1px; background: #e5e5e0;
}
.login-card__google {
  display: flex; align-items: center; justify-content: center; gap: 10px;
  padding: 13px 24px; border: 1px solid #e5e5e0; border-radius: 999px;
  background: #fff; color: #111; font-size: 15px; font-weight: 500;
  text-decoration: none; transition: background .15s ease, border-color .15s ease;
}
.login-card__google-wrap { display: flex; justify-content: center; min-height: 44px; }

.login-card__divider { display: flex; align-items: center; gap: 12px; margin: 22px 0 16px; color: #a1a19b; font-size: 12.5px; }
.login-card__divider::before, .login-card__divider::after { content: ''; flex: 1; height: 1px; background: #e5e5e0; }
.login-card__pwform { display: flex; flex-direction: column; gap: 10px; }
.login-card__pwform input {
  height: 46px; border: 1px solid #e5e5e0; border-radius: 14px; padding: 0 16px;
  font-size: 15px; background: #f7f7f5; outline: none; color: #111111;
}
.login-card__pwform input:focus { border-color: #c9c9c4; background: #ffffff; }
.login-card__pwform button {
  height: 46px; border: none; border-radius: 999px; background: #111111; color: #ffffff;
  font-size: 15px; font-weight: 600; cursor: pointer;
}
.login-card__pwform button:disabled { opacity: .55; cursor: default; }
</style>
