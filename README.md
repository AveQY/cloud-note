# 云笔记 (Cloud Note)

轻量、现代的 Markdown 云笔记：Google 账号登录注册、多用户数据隔离、源码与实时预览分栏编辑。iOS 浅色 + OpenAI 极简设计，桌面五区布局，移动端底部标签栏。

![主界面](docs/screenshots/home.png)

| 编辑器 | Markdown 阅读 |
| --- | --- |
| ![编辑器](docs/screenshots/editor.png) | ![Markdown 阅读](docs/screenshots/reading.png) |

## 主要特性

- **多用户隔离**：每位用户独立的笔记、图片、分类目录，互不可见
- **Google 登录/注册**：Google Identity Services 一键登录，新用户自动注册；可在设置里设置备用密码，用邮箱+密码登录
- **现代编辑器**：源码 + 实时预览分栏（同步滚动），回车续列表、括号配对、Tab 缩进、工具栏、粘贴/拖拽图片上传，停顿 2 秒自动保存并显示保存状态
- **Markdown 阅读**：现代排版、标题锚点、代码块复制、表格横向滚动、任务列表、图片点击放大、右侧大纲高亮当前章节、字数与阅读时长
- **组织与查找**：分类收藏夹、置顶、最近编辑、全文搜索（⌘K）、列表真实正文摘要
- **分享链接**：可设过期时间（1 天 / 7 天 / 30 天 / 永久），分享页带目录与代码复制
- **备份还原**：按用户导出/导入 zip（笔记、图片、分类）
- **安全**：服务端会话（HttpOnly Cookie，持久化，重启不掉登录）、接口鉴权、登录限流、路径穿越防护、密码 scrypt 加盐哈希
- **响应式**：桌面五区布局（图标栏 / 文件夹 / 列表 / 正文 / 大纲），移动端单栏 + 底部标签栏

## 快速开始

```bash
git clone https://github.com/AveQY/cloud-note.git
cd cloud-note
npm install
npm run build
npm run start
```

访问 http://localhost:3001 即可。后端（Express）同时托管前端构建产物 `dist/` 与 API，默认监听 3001 端口。

开发模式：

```bash
npm run start   # 终端 1：后端 API（3001）
npm run dev     # 终端 2：Vite 前端（8001，代理 /api、/image、/file 到 3001）
```

## 配置 Google 登录

在 [Google Cloud 控制台](https://console.cloud.google.com/) 创建项目与 OAuth 2.0 Web 客户端：

- 已获授权的 JavaScript 来源：你的站点源，如 `https://note.example.com`
- 已获授权的重定向 URI：`https://note.example.com/api/auth/google/callback`
- OAuth 同意屏幕：外部用户类型；开放注册需发布为正式版，并填写应用首页与隐私政策网址（本站自带 `/privacy` 页面）

然后通过环境变量注入 Client ID（公开值，无需 Client Secret，后端用 ID Token 向 Google 校验身份）：

```bash
GOOGLE_CLIENT_ID=xxxx.apps.googleusercontent.com npm run start
```

可选：`GOOGLE_ALLOWED_EMAILS`（逗号分隔）指定站长邮箱，首次登录时认领旧单用户数据并获得管理员角色。

未配置 Google 登录时，可先在 `log/users.json` 手工创建带备用密码的用户登录（密码为 scrypt 哈希，参考 `server.js` 中 `hashPassword`）。

## 数据存储

全部使用文件系统，无需数据库：

- `log/users.json`：用户表（600 权限）
- `log/sessions.json`：登录会话（仅存 token 哈希）
- `log/shares.json`：分享记录（带归属用户）
- `data/<userId>/file/`：该用户的 Markdown 笔记
- `data/<userId>/image/`：该用户上传的图片
- `data/<userId>/metadata.json`：该用户的分类等元数据

旧单用户版本的数据（`file/`、`image/`、`log/note-metadata.json`）会在启动时自动迁移到站长账号 `data/owner/`。

## 部署建议

- 生产环境前置 Nginx/Caddy 反向代理并开启 HTTPS，后端只监听本机端口
- 定期备份 `data/` 与 `log/` 目录
- 适合个人与小规模多用户部署；大规模使用建议迁移到数据库

## 技术栈

Vue 3 + TypeScript + Vite · Express · markdown-it
