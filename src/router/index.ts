import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'

const routes: RouteRecordRaw[] = [
  {
    path: '/login',
    name: 'Login',
    component: () => import('@/components/LoginPage.vue'),
    meta: { requiresAuth: false }
  },
  {
    path: '/',
    name: 'Home',
    component: () => import('@/components/Home.vue'),
    meta: { requiresAuth: true }
  },
  {
    path: '/note/:noteId',
    name: 'NoteView',
    component: () => import('@/components/Home.vue'),
    meta: { requiresAuth: true }
  },
  {
    path: '/settings',
    name: 'Settings',
    component: () => import('@/components/SettingsPage.vue'),
    meta: { requiresAuth: true }
  },
  {
    path: '/share/:shareId',
    name: 'Share',
    component: () => import('@/components/SharePage.vue'),
    props: true,
    meta: { requiresAuth: false }
  }
]

const router = createRouter({
  history: createWebHistory(),
  routes
})

let authCache: { ok: boolean; at: number } | null = null

const checkAuth = async (): Promise<boolean> => {
  if (authCache && Date.now() - authCache.at < 30000) return authCache.ok
  try {
    const res = await fetch('/api/me')
    authCache = { ok: res.ok, at: Date.now() }
  } catch {
    authCache = { ok: false, at: Date.now() }
  }
  return authCache.ok
}

export const clearAuthCache = () => { authCache = null }

router.beforeEach(async (to, from, next) => {
  const requiresAuth = to.meta?.requiresAuth !== false
  if (!requiresAuth && to.name !== 'Login') return next()
  const loggedIn = await checkAuth()
  if (to.name === 'Login' && loggedIn) next({ name: 'Home' })
  else if (requiresAuth && !loggedIn) next({ name: 'Login' })
  else next()
})

export default router
