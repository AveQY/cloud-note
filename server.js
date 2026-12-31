import express from 'express'
import fs from 'fs'
import path from 'path'
import {
  readdirSync, statSync, writeFileSync, unlinkSync, existsSync, renameSync,
  mkdirSync, readFileSync, copyFileSync, rmSync, chmodSync
} from 'fs'
import { join, extname, dirname } from 'path'
import { fileURLToPath } from 'url'
import multer from 'multer'
import { ZipArchive } from 'archiver'
import crypto from 'crypto'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

const app = express()
const PORT = process.env.PORT || 3001

// ===== 多用户架构（2026-12-31）=====
// 只能通过 Google 账号登录/注册（GIS ID Token，后端 tokeninfo 校验）。
// 用户表 log/users.json（600），数据按用户隔离：
//   data/<userId>/file/      笔记
//   data/<userId>/image/     图片
//   data/<userId>/metadata.json  分类等元数据
// 分享记录全局 log/shares.json，每条带 ownerId。
// 站长沿用固定 id 'owner'、role 'admin'，旧单用户数据启动时自动迁移。
// 会话：随机 token 仅以 sha256 哈希存服务端内存，HttpOnly+Secure+SameSite=Lax，7 天。
app.disable('x-powered-by')
app.set('trust proxy', 1)

const LOG_DIR = join(__dirname, 'log')
const DATA_DIR = join(__dirname, 'data')
const USERS_FILE = join(LOG_DIR, 'users.json')
const SHARES_FILE = join(LOG_DIR, 'shares.json')
const LEGACY_AUTH_FILE = join(LOG_DIR, 'auth.json')
const LEGACY_METADATA_FILE = join(LOG_DIR, 'note-metadata.json')
const SESSION_COOKIE = 'note_session'
const SESSION_TTL = 7 * 24 * 60 * 60 * 1000
const OWNER_ID = 'owner'

const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || ''
// 仅用于认领站长 owner，不再是登录白名单
const OWNER_EMAILS = (process.env.GOOGLE_ALLOWED_EMAILS || 'aweqy001@gmail.com')
  .split(',').map(e => e.trim().toLowerCase()).filter(Boolean)

const SESSIONS_FILE = join(LOG_DIR, 'sessions.json')
const sessions = new Map() // sha256(token) -> { userId, email, expires }，持久化到 log/sessions.json，重启/部署不掉登录
const saveSessions = () => {
  try {
    mkdirSync(LOG_DIR, { recursive: true, mode: 0o700 })
    const tmp = `${SESSIONS_FILE}.tmp-${crypto.randomBytes(6).toString('hex')}`
    writeFileSync(tmp, JSON.stringify(Object.fromEntries(sessions)), { encoding: 'utf-8', mode: 0o600 })
    renameSync(tmp, SESSIONS_FILE)
  } catch (e) { console.error('save sessions error:', e) }
}
const loadSessions = () => {
  try {
    const data = JSON.parse(readFileSync(SESSIONS_FILE, 'utf-8'))
    const now = Date.now()
    for (const [key, sess] of Object.entries(data)) {
      if (sess && sess.expires > now) sessions.set(key, sess)
    }
  } catch {}
}
loadSessions()
const loginAttempts = new Map() // ip -> { count, firstAt, lockedUntil }

// ---------- 用户表 ----------
const ensureLogDir = () => {
  mkdirSync(LOG_DIR, { recursive: true, mode: 0o700 })
  try { chmodSync(LOG_DIR, 0o700) } catch {}
}

const loadUsers = () => {
  try {
    const data = JSON.parse(readFileSync(USERS_FILE, 'utf-8'))
    return { users: Array.isArray(data.users) ? data.users : [] }
  } catch { return { users: [] } }
}

const saveUsers = (data) => {
  ensureLogDir()
  const tmp = `${USERS_FILE}.tmp-${crypto.randomBytes(6).toString('hex')}`
  writeFileSync(tmp, JSON.stringify(data, null, 2), { encoding: 'utf-8', mode: 0o600 })
  renameSync(tmp, USERS_FILE)
  try { chmodSync(USERS_FILE, 0o600) } catch {}
}

const publicUser = (user) => user && ({
  id: user.id, email: user.email, name: user.name || '',
  picture: user.picture || '', role: user.role || 'user',
  hasPassword: Boolean(user.passwordHash)
})

// 备用密码（scrypt 加盐哈希，用户在设置里自行设置）
const hashPassword = (password) => {
  const salt = crypto.randomBytes(16).toString('hex')
  const hash = crypto.scryptSync(password, salt, 64).toString('hex')
  return { salt, hash }
}
const verifyPassword = (password, salt, hash) => {
  try {
    const candidate = crypto.scryptSync(password, salt, 64)
    return crypto.timingSafeEqual(candidate, Buffer.from(hash, 'hex'))
  } catch { return false }
}

// ---------- 用户数据目录 ----------
const userDirs = (userId) => {
  const base = join(DATA_DIR, userId)
  return {
    base,
    fileDir: join(base, 'file'),
    imageDir: join(base, 'image'),
    metadataPath: join(base, 'metadata.json')
  }
}

const ensureUserDirs = (userId) => {
  const dirs = userDirs(userId)
  mkdirSync(dirs.fileDir, { recursive: true })
  mkdirSync(dirs.imageDir, { recursive: true })
  return dirs
}

// ---------- 旧单用户数据迁移（幂等）----------
const moveDirContents = (srcDir, destDir) => {
  mkdirSync(destDir, { recursive: true })
  for (const name of readdirSync(srcDir)) {
    const src = join(srcDir, name)
    const dest = join(destDir, name)
    if (existsSync(dest)) continue // 不覆盖已有文件
    try { renameSync(src, dest) } catch { copyFileSync(src, dest); unlinkSync(src) }
  }
  try { if (readdirSync(srcDir).length === 0) rmSync(srcDir, { recursive: true }) } catch {}
}

const migrateLegacyData = () => {
  try {
    ensureLogDir()
    const ownerDirs = userDirs(OWNER_ID)
    const legacyFileDir = join(__dirname, 'file')
    const legacyImageDir = join(__dirname, 'image')
    if (!existsSync(ownerDirs.base) && existsSync(legacyFileDir)) {
      console.log('[migrate] 检测到旧单用户数据，迁移到 data/owner/')
      ensureUserDirs(OWNER_ID)
      moveDirContents(legacyFileDir, ownerDirs.fileDir)
      if (existsSync(legacyImageDir)) moveDirContents(legacyImageDir, ownerDirs.imageDir)
      if (existsSync(LEGACY_METADATA_FILE) && !existsSync(ownerDirs.metadataPath)) {
        try { renameSync(LEGACY_METADATA_FILE, ownerDirs.metadataPath) }
        catch { copyFileSync(LEGACY_METADATA_FILE, ownerDirs.metadataPath) }
      }
      console.log('[migrate] 旧数据迁移完成')
    }
    // 旧分享记录补 ownerId
    const shares = getSharesData()
    let changed = false
    for (const share of Object.values(shares)) {
      if (share && !share.ownerId) { share.ownerId = OWNER_ID; changed = true }
    }
    if (changed) saveSharesData(shares)
  } catch (error) {
    console.error('[migrate] 迁移失败:', error)
  }
}

// ---------- 会话 ----------
const parseCookies = (req) => {
  const out = {}
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim())
  }
  return out
}

const sessionOf = (req) => {
  const token = parseCookies(req)[SESSION_COOKIE]
  if (!token) return null
  const key = crypto.createHash('sha256').update(token).digest('hex')
  const sess = sessions.get(key)
  if (!sess) return null
  if (sess.expires < Date.now()) { sessions.delete(key); saveSessions(); return null }
  return sess
}

const reqUserId = (req) => sessionOf(req)?.userId || null

const setSessionCookie = (res, token) => {
  res.setHeader('Set-Cookie',
    `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_TTL / 1000}`)
}

const createSession = (res, user) => {
  const token = crypto.randomBytes(32).toString('base64url')
  const key = crypto.createHash('sha256').update(token).digest('hex')
  sessions.set(key, { userId: user.id, email: user.email, expires: Date.now() + SESSION_TTL })
  saveSessions()
  setSessionCookie(res, token)
}

app.use(express.json({ limit: '10mb' }))

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'same-origin')
  next()
})

const PUBLIC_API = [
  ['POST', /^\/api\/logout$/],
  ['GET', /^\/api\/me$/],
  ['GET', /^\/api\/auth\/config$/],
  ['POST', /^\/api\/auth\/google\/verify$/],
  ['POST', /^\/api\/auth\/password\/login$/],
  ['GET', /^\/api\/share\/[^/]+$/]
]

app.use((req, res, next) => {
  const protectedPath = req.path.startsWith('/api/') || req.path.startsWith('/file/') || req.path.startsWith('/image/')
  if (!protectedPath) return next()
  if (PUBLIC_API.some(([m, re]) => m === req.method && re.test(req.path))) return next()
  if (sessionOf(req)) return next()
  return res.status(401).json({ success: false, message: '未登录或登录已过期' })
})


app.get('/privacy', (req, res) => {
  res.type('html').send(`<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>隐私政策 · 云笔记</title>
<style>body{font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;max-width:720px;margin:40px auto;padding:0 20px;color:#1d1d1f;line-height:1.75}h1{font-size:26px}h2{font-size:18px;margin-top:28px}p,li{font-size:15px;color:#333}</style>
</head><body>
<h1>云笔记隐私政策</h1>
<p>云笔记（note.haixing666.cv）是一个个人笔记服务。本政策说明我们收集和使用哪些信息。</p>
<h2>我们收集的信息</h2>
<ul>
<li>Google 账号基本信息：当你使用 Google 账号登录时，我们通过 Google 获取你的邮箱地址、昵称和头像，用于创建和识别你的账号。我们不会获取你的 Google 密码，也不会访问你的 Gmail、云盘等其他 Google 服务。</li>
<li>你创建的内容：你撰写的笔记、分类和上传的图片。</li>
</ul>
<h2>信息的使用与存储</h2>
<ul>
<li>上述信息仅用于提供笔记服务：登录识别、保存和展示你自己的笔记。</li>
<li>每个账号的数据相互隔离，其他用户无法查看你的笔记；只有你主动生成的分享链接可以让持有链接的人查看对应笔记。</li>
<li>数据存储在服务运营者的服务器上，不出售、不向第三方提供你的个人信息。</li>
</ul>
<h2>Cookie</h2>
<p>我们使用一个登录会话 Cookie 来保持你的登录状态，不用于广告或跨站追踪。</p>
<h2>数据删除</h2>
<p>你可以随时删除自己的笔记。如需删除账号及全部数据，请联系服务运营者。</p>
<h2>联系我们</h2>
<p>邮箱：aweqy001@gmail.com</p>
</body></html>`)
})

app.use(express.static(path.join(__dirname, 'dist')))

// ---------- 分享 ----------
const generateShareId = () => crypto.randomBytes(12).toString('base64url')

function getSharesData() {
  ensureLogDir()
  if (!existsSync(SHARES_FILE)) {
    writeFileSync(SHARES_FILE, '{}', { encoding: 'utf-8', mode: 0o600 })
    return {}
  }
  try { return JSON.parse(readFileSync(SHARES_FILE, 'utf-8')) } catch { return {} }
}

function saveSharesData(data) {
  ensureLogDir()
  const tmp = `${SHARES_FILE}.tmp-${crypto.randomBytes(6).toString('hex')}`
  writeFileSync(tmp, JSON.stringify(data, null, 2), { encoding: 'utf-8', mode: 0o600 })
  renameSync(tmp, SHARES_FILE)
}

const cleanExpiredShares = () => {
  const sharesData = getSharesData()
  const now = Date.now()
  let cleaned = false
  for (const shareId in sharesData) {
    const share = sharesData[shareId]
    if (share.expiresAt && now > share.expiresAt) { delete sharesData[shareId]; cleaned = true }
  }
  if (cleaned) saveSharesData(sharesData)
}

// ---------- 元数据（分类）----------
const defaultMetadata = () => ({ categories: [], notes: {} })

const loadMetadata = (userId) => {
  const { metadataPath } = userDirs(userId)
  try {
    if (!existsSync(metadataPath)) return defaultMetadata()
    const data = JSON.parse(readFileSync(metadataPath, 'utf-8'))
    return {
      categories: Array.isArray(data.categories) ? data.categories : [],
      notes: data.notes && typeof data.notes === 'object' ? data.notes : {}
    }
  } catch (error) {
    console.error('读取笔记分类元数据失败:', error)
    return defaultMetadata()
  }
}

const saveMetadata = (userId, metadata) => {
  const dirs = ensureUserDirs(userId)
  const tmp = `${dirs.metadataPath}.tmp-${crypto.randomBytes(6).toString('hex')}`
  writeFileSync(tmp, JSON.stringify(metadata, null, 2), 'utf-8')
  renameSync(tmp, dirs.metadataPath)
}

// ---------- 文件工具 ----------
const safeFilenameFromPath = (filePath = '') => {
  try { return path.basename(decodeURIComponent(String(filePath).replace(/^\/file\//, ''))) }
  catch { return path.basename(String(filePath).replace(/^\/file\//, '')) }
}

const extractImagesFromContent = (content) => {
  const imageRegex = /!\[.*?\]\(\/image\/([^)]+)\)/g
  const images = []
  let match
  while ((match = imageRegex.exec(content)) !== null) images.push(path.basename(match[1]))
  return images
}

const deleteNoteImageRefs = (userId, content) => {
  if (!content) return
  const { imageDir } = userDirs(userId)
  for (const imageFilename of extractImagesFromContent(content)) {
    const imagePath = join(imageDir, imageFilename)
    if (existsSync(imagePath)) unlinkSync(imagePath)
  }
}

const excerptCache = new Map() // userId/filename -> { mtime, excerpt }
const makeExcerpt = (userId, filePath, filename, mtime) => {
  const cacheKey = `${userId}/${filename}`
  const cached = excerptCache.get(cacheKey)
  if (cached && cached.mtime === mtime) return cached.excerpt
  let excerpt = ''
  try {
    const raw = readFileSync(filePath, 'utf-8').slice(0, 4000)
    excerpt = raw
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/^#{1,6}\s+.*$/gm, ' ')
      .replace(/[#>*`~|_-]{1,}/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120)
  } catch {}
  excerptCache.set(cacheKey, { mtime, excerpt })
  return excerpt
}

const loadFileList = (userId) => {
  const { fileDir } = ensureUserDirs(userId)
  const metadata = loadMetadata(userId)
  return readdirSync(fileDir)
    .filter(file => file.endsWith('.md'))
    .map(filename => {
      const filePath = join(fileDir, filename)
      const stats = statSync(filePath)
      const birthtime = stats.birthtime && stats.birthtime.getTime ? stats.birthtime.getTime() : stats.mtime.getTime()
      return {
        filename,
        title: filename.replace(/\d{13}\.md$/, '').replace(/\.md$/, ''),
        path: `/file/${filename}`,
        size: stats.size,
        lastModified: stats.mtime.getTime(),
        createdAt: birthtime,
        updatedAt: stats.mtime.getTime(),
        categoryId: metadata.notes[filename]?.categoryId || null,
        excerpt: makeExcerpt(userId, filePath, filename, stats.mtime.getTime())
      }
    })
    .sort((a, b) => b.lastModified - a.lastModified)
}

// ---------- Google 登录/注册 ----------
app.get('/api/auth/config', (req, res) => {
  res.json({ googleEnabled: Boolean(GOOGLE_CLIENT_ID), googleClientId: GOOGLE_CLIENT_ID || null })
})

const verifyGoogleCredential = async (credential) => {
  const verifyRes = await fetch(
    'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(credential))
  if (!verifyRes.ok) return null
  const profile = await verifyRes.json()
  if (profile.aud !== GOOGLE_CLIENT_ID || String(profile.email_verified) !== 'true' || !profile.sub) return null
  return profile
}

const legacyGoogleSub = () => {
  try { return JSON.parse(readFileSync(LEGACY_AUTH_FILE, 'utf-8'))?.google?.sub || null }
  catch { return null }
}

app.post('/api/auth/google/verify', async (req, res) => {
  try {
    if (!GOOGLE_CLIENT_ID) {
      return res.status(503).json({ success: false, message: 'Google 登录尚未配置' })
    }
    // 简单 IP 限流
    const ip = req.ip || req.socket.remoteAddress || 'unknown'
    const now = Date.now()
    const attempt = loginAttempts.get(ip) || { count: 0, firstAt: now, lockedUntil: 0 }
    if (attempt.lockedUntil > now) {
      return res.status(429).json({ success: false, message: '尝试次数过多，请 15 分钟后再试' })
    }
    const recordFailure = () => {
      if (now - attempt.firstAt > 15 * 60 * 1000) { attempt.count = 0; attempt.firstAt = now }
      attempt.count += 1
      if (attempt.count >= 20) attempt.lockedUntil = now + 15 * 60 * 1000
      loginAttempts.set(ip, attempt)
    }

    const credential = req.body?.credential
    if (!credential) return res.status(400).json({ success: false, message: '缺少 Google 凭据' })
    const profile = await verifyGoogleCredential(credential)
    if (!profile) {
      recordFailure()
      return res.status(401).json({ success: false, message: 'Google 凭据校验失败' })
    }
    loginAttempts.delete(ip)

    const email = String(profile.email || '').toLowerCase()
    const data = loadUsers()
    let user = data.users.find(u => u.googleSub === profile.sub)
    let isNewUser = false

    if (!user) {
      // 站长认领：邮箱在 GOOGLE_ALLOWED_EMAILS 内，或 sub 与旧绑定一致，且尚无 owner
      const isOwnerClaim = !data.users.some(u => u.id === OWNER_ID) &&
        (OWNER_EMAILS.includes(email) || (legacyGoogleSub() && legacyGoogleSub() === profile.sub))
      user = {
        id: isOwnerClaim ? OWNER_ID : crypto.randomUUID(),
        googleSub: profile.sub,
        email,
        name: profile.name || '',
        picture: profile.picture || '',
        role: isOwnerClaim ? 'admin' : 'user',
        createdAt: new Date().toISOString(),
        lastLoginAt: new Date().toISOString()
      }
      data.users.push(user)
      isNewUser = true
    } else {
      user.email = email
      if (profile.name) user.name = profile.name
      if (profile.picture) user.picture = profile.picture
      user.lastLoginAt = new Date().toISOString()
    }
    saveUsers(data)
    ensureUserDirs(user.id)
    createSession(res, user)
    res.json({
      success: true,
      message: isNewUser ? '注册并登录成功' : '登录成功',
      isNewUser,
      user: publicUser(user)
    })
  } catch (error) {
    console.error('google login error:', error)
    res.status(500).json({ success: false, message: 'Google 登录失败' })
  }
})

// 备用：邮箱 + 密码登录（密码需先在设置里设置；未设置密码的账号不能用此方式）
app.post('/api/auth/password/login', (req, res) => {
  const ip = req.ip || 'unknown'
  const now = Date.now()
  const attempt = loginAttempts.get(ip) || { count: 0, firstAt: now, lockedUntil: 0 }
  if (attempt.lockedUntil > now) {
    return res.status(429).json({ success: false, message: '尝试次数过多，请 15 分钟后再试' })
  }
  const email = String(req.body?.email || '').trim().toLowerCase()
  const password = String(req.body?.password || '')
  const data = loadUsers()
  const user = data.users.find(u => u.email === email)
  const ok = user && user.passwordHash && user.passwordSalt &&
    verifyPassword(password, user.passwordSalt, user.passwordHash)
  if (!ok) {
    attempt.count += 1
    if (attempt.count >= 5) { attempt.lockedUntil = now + 15 * 60 * 1000; attempt.count = 0 }
    loginAttempts.set(ip, attempt)
    return res.status(401).json({ success: false, message: '邮箱或密码错误（未设置备用密码的账号请用 Google 登录）' })
  }
  loginAttempts.delete(ip)
  user.lastLoginAt = new Date().toISOString()
  saveUsers(data)
  createSession(res, user)
  res.json({ success: true, message: '登录成功', user: publicUser(user) })
})

// 设置/修改备用密码（需已登录）
app.post('/api/auth/password/set', (req, res) => {
  const sess = sessionOf(req)
  if (!sess) return res.status(401).json({ success: false, message: '未登录' })
  const password = String(req.body?.password || '')
  if (password.length < 10) {
    return res.status(400).json({ success: false, message: '密码至少 10 位' })
  }
  const data = loadUsers()
  const user = data.users.find(u => u.id === sess.userId)
  if (!user) return res.status(404).json({ success: false, message: '用户不存在' })
  const { salt, hash } = hashPassword(password)
  user.passwordSalt = salt
  user.passwordHash = hash
  saveUsers(data)
  res.json({ success: true, message: '备用密码已设置' })
})

app.get('/api/me', (req, res) => {
  const sess = sessionOf(req)
  if (!sess) return res.status(401).json({ success: false, message: '未登录' })
  const user = loadUsers().users.find(u => u.id === sess.userId)
  if (!user) return res.status(401).json({ success: false, message: '未登录' })
  res.json({ success: true, user: publicUser(user) })
})

app.post('/api/logout', (req, res) => {
  const token = parseCookies(req)[SESSION_COOKIE]
  if (token) { sessions.delete(crypto.createHash('sha256').update(token).digest('hex')); saveSessions() }
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`)
  res.json({ success: true, message: '已退出登录' })
})

// ---------- 笔记接口（全部按用户隔离）----------
app.get('/api/files', (req, res) => {
  try {
    const page = parseInt(req.query.page || '1', 10)
    const pageSize = parseInt(req.query.pageSize || '20', 10)
    const fileList = loadFileList(reqUserId(req))
    const total = fileList.length
    const startIndex = (page - 1) * pageSize
    const endIndex = startIndex + pageSize
    res.json({
      data: fileList.slice(startIndex, endIndex),
      total, page, pageSize, hasMore: endIndex < total
    })
  } catch (error) {
    res.status(500).json({ error: '获取文件列表失败' })
  }
})

app.get('/api/file/:filename', (req, res) => {
  try {
    const { fileDir } = userDirs(reqUserId(req))
    const filePath = join(fileDir, path.basename(req.params.filename))
    if (!existsSync(filePath)) return res.status(404).json({ error: '文件不存在' })
    res.json({ content: fs.readFileSync(filePath, 'utf-8') })
  } catch (error) {
    res.status(500).json({ error: '获取文件内容失败' })
  }
})

app.get('/file/:filename', (req, res) => {
  try {
    const { fileDir } = userDirs(reqUserId(req))
    const filePath = join(fileDir, path.basename(req.params.filename))
    if (!existsSync(filePath)) return res.status(404).json({ error: '文件不存在' })
    res.send(fs.readFileSync(filePath, 'utf-8'))
  } catch (error) {
    res.status(500).json({ error: '获取文件内容失败' })
  }
})

app.get('/log/:filename', (req, res) => res.status(404).json({ error: '文件不存在' }))

app.get('/image/:filename', (req, res) => {
  try {
    const { imageDir } = userDirs(reqUserId(req))
    const imagePath = join(imageDir, path.basename(req.params.filename))
    if (!existsSync(imagePath)) return res.status(404).json({ error: '图片不存在' })
    const contentTypes = {
      '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
      '.gif': 'image/gif', '.webp': 'image/webp'
    }
    res.setHeader('Content-Type', contentTypes[extname(req.params.filename).toLowerCase()] || 'image/jpeg')
    res.status(200).send(readFileSync(imagePath))
  } catch (error) {
    res.status(500).json({ error: '读取图片失败' })
  }
})

app.get('/api/categories', (req, res) => {
  const userId = reqUserId(req)
  const metadata = loadMetadata(userId)
  const counts = loadFileList(userId).reduce((result, note) => {
    const key = note.categoryId || 'uncategorized'
    result[key] = (result[key] || 0) + 1
    return result
  }, {})
  res.json({ categories: metadata.categories, counts })
})

app.post('/api/categories', (req, res) => {
  try {
    const userId = reqUserId(req)
    const name = String(req.body.name || '').trim()
    if (!name) return res.status(400).json({ error: '分类名称不能为空' })
    const metadata = loadMetadata(userId)
    if (metadata.categories.some(item => item.name.toLowerCase() === name.toLowerCase())) return res.status(400).json({ error: '分类名称已存在' })
    const category = { id: `category-${Date.now()}`, name, createdAt: Date.now() }
    metadata.categories.push(category)
    saveMetadata(userId, metadata)
    res.json({ success: true, category })
  } catch { res.status(500).json({ error: '创建分类失败' }) }
})

app.post('/api/categories/rename', (req, res) => {
  try {
    const userId = reqUserId(req)
    const { id } = req.body
    const name = String(req.body.name || '').trim()
    const metadata = loadMetadata(userId)
    const category = metadata.categories.find(item => item.id === id)
    if (!category || !name) return res.status(400).json({ error: '分类不存在或名称为空' })
    if (metadata.categories.some(item => item.id !== id && item.name.toLowerCase() === name.toLowerCase())) return res.status(400).json({ error: '分类名称已存在' })
    category.name = name
    saveMetadata(userId, metadata)
    res.json({ success: true, category })
  } catch { res.status(500).json({ error: '重命名分类失败' }) }
})

app.post('/api/categories/delete', (req, res) => {
  try {
    const userId = reqUserId(req)
    const { id } = req.body
    const metadata = loadMetadata(userId)
    metadata.categories = metadata.categories.filter(item => item.id !== id)
    Object.values(metadata.notes).forEach(note => { if (note.categoryId === id) note.categoryId = null })
    saveMetadata(userId, metadata)
    res.json({ success: true })
  } catch { res.status(500).json({ error: '删除分类失败' }) }
})

app.post('/api/note-category', (req, res) => {
  try {
    const userId = reqUserId(req)
    const filename = safeFilenameFromPath(req.body.path)
    const categoryId = req.body.categoryId || null
    const { fileDir } = userDirs(userId)
    if (!filename || !existsSync(join(fileDir, filename))) return res.status(404).json({ error: '笔记不存在' })
    const metadata = loadMetadata(userId)
    if (categoryId && !metadata.categories.some(item => item.id === categoryId)) return res.status(400).json({ error: '分类不存在' })
    metadata.notes[filename] = { ...(metadata.notes[filename] || {}), categoryId }
    saveMetadata(userId, metadata)
    res.json({ success: true, categoryId })
  } catch { res.status(500).json({ error: '移动分类失败' }) }
})

app.post('/api/save', (req, res) => {
  try {
    const userId = reqUserId(req)
    const { path: filePath, content } = req.body
    if (!filePath || content === undefined || content === null) {
      return res.status(400).json({ error: '缺少必要参数' })
    }
    const filename = safeFilenameFromPath(filePath)
    const { fileDir } = ensureUserDirs(userId)
    writeFileSync(join(fileDir, filename), content, 'utf-8')
    res.json({ success: true })
  } catch (error) {
    res.status(500).json({ error: '保存失败' })
  }
})

app.post('/api/delete', (req, res) => {
  try {
    const userId = reqUserId(req)
    const { path: filePath } = req.body
    if (!filePath) return res.status(400).json({ error: '缺少必要参数' })
    const filename = safeFilenameFromPath(filePath)
    const { fileDir } = userDirs(userId)
    const fullPath = join(fileDir, filename)
    let content = ''
    if (existsSync(fullPath)) content = readFileSync(fullPath, 'utf-8')
    deleteNoteImageRefs(userId, content)
    unlinkSync(fullPath)
    excerptCache.delete(`${userId}/${filename}`)
    const metadata = loadMetadata(userId)
    delete metadata.notes[filename]
    saveMetadata(userId, metadata)
    // 删除该笔记的分享记录（仅自己的）
    const shares = getSharesData()
    let changed = false
    for (const [shareId, share] of Object.entries(shares)) {
      if (share.ownerId === userId && share.filename === filename) { delete shares[shareId]; changed = true }
    }
    if (changed) saveSharesData(shares)
    res.json({ success: true })
  } catch (error) {
    res.status(500).json({ error: '删除失败' })
  }
})

app.post('/api/create', (req, res) => {
  try {
    const userId = reqUserId(req)
    const { title, categoryId = null } = req.body
    if (!title) return res.status(400).json({ error: '缺少必要参数' })
    const { fileDir } = ensureUserDirs(userId)
    const filename = `${path.basename(String(title))}.md`
    const filePath = join(fileDir, filename)
    if (existsSync(filePath)) return res.status(400).json({ error: '笔记名称已存在，请更换一个名称' })
    writeFileSync(filePath, '', 'utf-8')
    if (categoryId) {
      const metadata = loadMetadata(userId)
      metadata.notes[filename] = { categoryId }
      saveMetadata(userId, metadata)
    }
    const stats = statSync(filePath)
    res.json({
      success: true,
      note: {
        id: `${stats.mtime.getTime()}`, filename, title,
        path: `/file/${filename}`,
        lastModified: stats.mtime.getTime(),
        createdAt: (stats.birthtime && stats.birthtime.getTime ? stats.birthtime.getTime() : stats.mtime.getTime()),
        updatedAt: stats.mtime.getTime(),
        categoryId
      }
    })
  } catch (error) {
    res.status(500).json({ error: '创建失败' })
  }
})

app.post('/api/rename', (req, res) => {
  try {
    const userId = reqUserId(req)
    const { path: filePath, newTitle } = req.body
    if (!filePath || !newTitle) return res.status(400).json({ error: '缺少必要参数' })
    const filename = safeFilenameFromPath(filePath)
    const { fileDir } = userDirs(userId)
    const oldFilePath = join(fileDir, filename)
    const newFilename = `${path.basename(String(newTitle))}.md`
    const newFilePath = join(fileDir, newFilename)
    if (!existsSync(oldFilePath)) return res.status(404).json({ error: '文件不存在' })
    if (existsSync(newFilePath)) return res.status(400).json({ error: '笔记名称已存在，请更换一个名称' })
    renameSync(oldFilePath, newFilePath)
    excerptCache.delete(`${userId}/${filename}`)
    const metadata = loadMetadata(userId)
    if (metadata.notes[filename]) {
      metadata.notes[newFilename] = metadata.notes[filename]
      delete metadata.notes[filename]
      saveMetadata(userId, metadata)
    }
    // 同步更新自己的分享记录文件名
    const shares = getSharesData()
    let changed = false
    for (const share of Object.values(shares)) {
      if (share.ownerId === userId && share.filename === filename) { share.filename = newFilename; changed = true }
    }
    if (changed) saveSharesData(shares)
    const stats = statSync(newFilePath)
    res.json({
      success: true,
      note: {
        id: `${stats.mtime.getTime()}`, filename: newFilename, title: newTitle,
        path: `/file/${newFilename}`, lastModified: stats.mtime.getTime()
      }
    })
  } catch (error) {
    res.status(500).json({ error: '重命名失败' })
  }
})

app.post('/api/upload', (req, res) => {
  try {
    const userId = reqUserId(req)
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', () => {
      try {
        const body = Buffer.concat(chunks).toString()
        const boundary = body.match(/--(.+?)\r\n/)?.[1]
        if (!boundary) return res.status(400).json({ error: '无效的请求' })
        const parts = body.split(`--${boundary}`)
        let filename = ''
        let fileContent = ''
        let categoryId = null
        for (const part of parts) {
          const filenameMatch = part.match(/filename="(.+?)"/)
          if (filenameMatch) {
            filename = path.basename(filenameMatch[1])
            const contentStart = part.indexOf('\r\n\r\n')
            fileContent = part.substring(contentStart + 4).replace(/\r\n$/, '')
            continue
          }
          const categoryMatch = part.match(/name="categoryId"[\s\S]*?\r\n\r\n([^\r\n]*)/)
          if (categoryMatch) categoryId = categoryMatch[1] || null
        }
        if (!filename || !fileContent) return res.status(400).json({ error: '无效的文件' })
        if (!filename.endsWith('.md')) return res.status(400).json({ error: '只支持 .md 文件' })
        const { fileDir } = ensureUserDirs(userId)
        const filePath = join(fileDir, filename)
        const overwritePart = parts.find((part) => part.includes('name="overwrite"')) || ''
        const overwrite = overwritePart.replace(/\r/g, '').includes('\n\ntrue')
        if (existsSync(filePath) && !overwrite) {
          return res.status(409).json({ error: '文件已存在', code: 'NOTE_CONFLICT', conflicts: [filename] })
        }
        writeFileSync(filePath, fileContent, 'utf-8')
        if (categoryId) {
          const metadata = loadMetadata(userId)
          if (!metadata.categories.some(item => item.id === categoryId)) categoryId = null
          metadata.notes[filename] = { ...(metadata.notes[filename] || {}), categoryId }
          saveMetadata(userId, metadata)
        }
        const stats = statSync(filePath)
        res.json({
          success: true,
          note: {
            id: `${stats.mtime.getTime()}`, filename,
            title: filename.replace(/\.md$/, ''),
            path: `/file/${filename}`,
            lastModified: stats.mtime.getTime(), categoryId
          }
        })
      } catch (error) {
        res.status(500).json({ error: '上传失败' })
      }
    })
  } catch (error) {
    res.status(500).json({ error: '上传失败' })
  }
})

// ---------- 图片上传（按用户隔离）----------
const imageStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    const userId = reqUserId(req)
    if (!userId) return cb(new Error('未登录'))
    cb(null, ensureUserDirs(userId).imageDir)
  },
  filename: (req, file, cb) => {
    const ext = extname(file.originalname).toLowerCase()
    cb(null, `${Date.now()}_${crypto.randomBytes(6).toString('hex')}${ext}`)
  }
})

const upload = multer({
  storage: imageStorage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = extname(file.originalname).toLowerCase()
    const allowedExts = ['.png', '.jpg', '.jpeg', '.gif', '.webp']
    if (allowedExts.includes(ext)) cb(null, true)
    else cb(new Error('不支持的图片格式'))
  }
})

app.post('/api/upload-image', upload.single('file'), (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: '缺少必要参数' })
    res.status(200).json({ success: true, imageUrl: `/image/${req.file.filename}` })
  } catch (error) {
    res.status(500).json({ error: '上传图片失败' })
  }
})

// ---------- 分享 ----------
app.post('/api/share', (req, res) => {
  try {
    cleanExpiredShares()
    const userId = reqUserId(req)
    const { path: filePath, expireDays } = req.body
    if (!filePath) return res.status(400).json({ error: '缺少必要参数' })
    const filename = safeFilenameFromPath(filePath)
    const { fileDir } = userDirs(userId)
    if (!existsSync(join(fileDir, filename))) return res.status(404).json({ error: '文件不存在' })
    const shareId = generateShareId()
    const sharesData = getSharesData()
    sharesData[shareId] = {
      ownerId: userId,
      filename,
      createdAt: Date.now(),
      expiresAt: expireDays ? Date.now() + expireDays * 24 * 60 * 60 * 1000 : null
    }
    saveSharesData(sharesData)
    const host = req.headers.host || `localhost:${PORT}`
    const proto = req.get('x-forwarded-proto') || req.protocol || 'https'
    res.json({ success: true, shareId, shareUrl: `${proto}://${host}/share/${shareId}` })
  } catch (error) {
    res.status(500).json({ error: '生成分享链接失败' })
  }
})

app.post('/api/share/delete', (req, res) => {
  try {
    const userId = reqUserId(req)
    const { shareId } = req.body || {}
    const sharesData = getSharesData()
    const share = sharesData[shareId]
    if (!share || share.ownerId !== userId) return res.status(404).json({ error: '分享不存在' })
    delete sharesData[shareId]
    saveSharesData(sharesData)
    res.json({ success: true })
  } catch (error) {
    res.status(500).json({ error: '删除分享失败' })
  }
})

app.get('/api/share/:shareId', (req, res) => {
  try {
    const { shareId } = req.params
    const sharesData = getSharesData()
    const shareData = sharesData[shareId]
    if (!shareData) return res.status(404).json({ error: '分享链接不存在或已过期' })
    if (shareData.expiresAt && Date.now() > shareData.expiresAt) {
      delete sharesData[shareId]
      saveSharesData(sharesData)
      return res.status(404).json({ error: '分享链接已过期' })
    }
    const ownerId = shareData.ownerId || OWNER_ID
    const { fileDir } = userDirs(ownerId)
    const filePath = join(fileDir, path.basename(shareData.filename))
    if (!existsSync(filePath)) return res.status(404).json({ error: '文件不存在' })
    res.json({ content: readFileSync(filePath, 'utf-8'), filename: shareData.filename })
  } catch (error) {
    res.status(500).json({ error: '获取分享内容失败' })
  }
})

// ---------- 备份/还原（只含自己的数据）----------
app.get('/api/backup', (req, res) => {
  try {
    const userId = reqUserId(req)
    const type = req.query.type || 'all'
    if (!['notes', 'data', 'all'].includes(type)) {
      return res.status(400).json({ error: '无效的备份类型' })
    }
    const dirs = ensureUserDirs(userId)
    const zip = new ZipArchive({ zlib: { level: 9 } })
    zip.on('error', (err) => {
      console.error('Archiver error:', err)
      if (!res.headersSent) res.status(500).json({ error: '备份失败：' + err.message })
    })
    res.attachment(`backup-${type}-${Date.now()}.zip`)
    res.setHeader('Content-Type', 'application/zip')
    zip.pipe(res)
    if (type === 'notes' || type === 'all') {
      zip.directory(dirs.fileDir, type === 'all' ? 'file' : false)
      if (existsSync(dirs.metadataPath)) zip.file(dirs.metadataPath, { name: 'note-metadata.json' })
    }
    if (type === 'data' || type === 'all') {
      // data = 图片 + 分类元数据（不再包含账号/分享等全局数据）
      zip.directory(dirs.imageDir, 'image')
      if (type === 'data' && existsSync(dirs.metadataPath)) zip.file(dirs.metadataPath, { name: 'note-metadata.json' })
    }
    zip.finalize()
  } catch (error) {
    console.error('Backup error:', error)
    if (!res.headersSent) res.status(500).json({ error: '备份失败：' + error.message })
  }
})

const tempUploadDir = join(__dirname, 'temp-upload')
mkdirSync(tempUploadDir, { recursive: true })
const restoreUpload = multer({ dest: tempUploadDir, limits: { fileSize: 100 * 1024 * 1024 } })

app.post('/api/restore', restoreUpload.single('file'), async (req, res) => {
  const userId = reqUserId(req)
  let tempExtractDir = ''
  const cleanup = () => {
    try { if (req.file?.path && existsSync(req.file.path)) unlinkSync(req.file.path) } catch {}
    try { if (tempExtractDir && existsSync(tempExtractDir)) rmSync(tempExtractDir, { recursive: true, force: true }) } catch {}
  }
  try {
    if (!req.file?.path) return res.status(400).json({ success: false, message: '请上传备份文件' })
    tempExtractDir = join(__dirname, `temp-extract-${crypto.randomBytes(6).toString('hex')}`)
    mkdirSync(tempExtractDir, { recursive: true })
    try {
      const { default: extract } = await import('extract-zip')
      await extract(req.file.path, { dir: tempExtractDir })
    } catch (e) {
      cleanup()
      return res.status(400).json({ success: false, message: '无效的备份文件或解压失败' })
    }

    const dirs = ensureUserDirs(userId)
    const extractedFileDir = join(tempExtractDir, 'file')
    const extractedImageDir = join(tempExtractDir, 'image')
    const overwrite = String(req.query.overwrite || req.body?.overwrite || '').toLowerCase() === 'true'

    const noteSources = existsSync(extractedFileDir)
      ? readdirSync(extractedFileDir).filter(name => name.endsWith('.md') && statSync(join(extractedFileDir, name)).isFile())
          .map(name => ({ name, src: join(extractedFileDir, name) }))
      : readdirSync(tempExtractDir).filter(name => name.endsWith('.md') && statSync(join(tempExtractDir, name)).isFile())
          .map(name => ({ name, src: join(tempExtractDir, name) }))

    if (!overwrite) {
      const conflicts = noteSources.map(n => n.name).filter(name => existsSync(join(dirs.fileDir, name)))
      if (conflicts.length > 0) {
        cleanup()
        return res.status(409).json({
          success: false, code: 'NOTE_CONFLICT', conflicts,
          message: `发现 ${conflicts.length} 个同名笔记`
        })
      }
    }

    for (const { name, src } of noteSources) {
      copyFileSync(src, join(dirs.fileDir, path.basename(name)))
    }

    let dataRestored = false
    if (existsSync(extractedImageDir)) {
      for (const name of readdirSync(extractedImageDir)) {
        const src = join(extractedImageDir, name)
        if (statSync(src).isFile()) copyFileSync(src, join(dirs.imageDir, path.basename(name)))
      }
      dataRestored = true
    }

    // 分类元数据：兼容新备份（根目录 note-metadata.json）与旧备份（log/note-metadata.json）
    const extractedMetadataPath = [
      join(tempExtractDir, 'note-metadata.json'),
      join(tempExtractDir, 'log', 'note-metadata.json'),
      join(tempExtractDir, 'metadata.json')
    ].find(candidate => existsSync(candidate))
    if (extractedMetadataPath) {
      try {
        const restoredMetadata = JSON.parse(readFileSync(extractedMetadataPath, 'utf-8'))
        if (restoredMetadata && typeof restoredMetadata === 'object') {
          saveMetadata(userId, {
            categories: Array.isArray(restoredMetadata.categories) ? restoredMetadata.categories : [],
            notes: restoredMetadata.notes && typeof restoredMetadata.notes === 'object' ? restoredMetadata.notes : {}
          })
          dataRestored = true
        }
      } catch {
        cleanup()
        return res.status(400).json({ success: false, message: '分类数据损坏，无法恢复' })
      }
    }
    // 注意：旧备份 log/ 里的 auth.json/shares.json 等全局数据一律不还原，避免跨用户污染

    cleanup()
    res.json({ success: true, dataRestored })
  } catch (error) {
    cleanup()
    res.status(500).json({ success: false, message: '恢复失败' })
  }
})

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'dist', 'index.html'))
})

migrateLegacyData()

app.listen(PORT, '127.0.0.1', () => {
  console.log(`cloud-note listening on 127.0.0.1:${PORT}`)
})
