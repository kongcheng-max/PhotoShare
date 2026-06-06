# PhotoShare — 免费照片分享与下载平台

一个基于 Node.js + Express + SQLite 的照片分享网站，支持摄影师上传/管理照片，普通用户浏览和免费下载。

## 技术栈

- **后端:** Node.js + Express
- **数据库:** SQLite (sql.js — 纯 JS/WASM，无需编译)
- **模板引擎:** EJS + Bootstrap 5
- **文件上传:** Multer
- **认证:** express-session + bcryptjs

## 快速开始

\`\`\`bash
npm install
node app.js
\`\`\`

访问 http://localhost:3000

## 测试账号

| 角色 | 用户名 | 密码 |
|------|--------|------|
| 摄影师 | `photo_studio` | `123456` |
| 普通用户 | `art_lover` | `123456` |

## 功能

### 摄影师
- 上传照片（JPG/PNG/GIF/WebP，最大10MB）
- 管理自己的照片（编辑标题/描述、删除）
- 浏览和下载所有照片

### 普通用户
- 浏览照片网格、搜索、排序
- 查看照片详情
- 免费下载所有照片

### 游客
- 浏览照片列表和详情
- 需注册/登录后才能下载

## 项目结构

\`\`\`
photoshare/
├── app.js          # 主入口（路由、中间件、数据库）
├── views/          # EJS 模板
│   ├── header.ejs      # 共享头部
│   ├── footer.ejs      # 共享尾部
│   ├── home.ejs        # 首页照片网格
│   ├── detail.ejs      # 照片详情
│   ├── upload.ejs      # 上传表单
│   ├── my-photos.ejs   # 管理照片
│   ├── profile.ejs     # 个人中心
│   ├── login.ejs       # 登录
│   └── register.ejs    # 注册
├── uploads/        # 上传的照片文件
├── data.db         # SQLite 数据库（自动创建）
└── package.json
\`\`\`
