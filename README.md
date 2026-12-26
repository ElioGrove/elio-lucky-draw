# Luck

基于 Vue 3 + TypeScript + Three.js 构建的纯前端开源抽奖系统。支持 3D 球面动画抽奖、Excel 名单导入导出、多奖项与分批抽取、主题与背景音乐自定义以及完整数据备份恢复。所有活动数据均保存在浏览器本地，无需后端服务，适合年会、活动、课堂等场景使用。

## 功能特性

- **3D 动画与公平抽奖**：基于 Three.js (CSS3D) 呈现网格与 3D 球面过渡动画；使用浏览器 `crypto.getRandomValues` 无偏不放回随机抽样，支持空格 / Esc 快捷键操作。
- **人员管理**：支持 Excel（`.xlsx` / `.xls`）模板下载、后台 Web Worker 安全校验导入及完整名单导出；支持中奖人员移回未中奖池并自动回滚奖项进度。
- **灵活奖项配置**：支持多奖项排序、全员参与模式、分批抽取设置以及抽奖过程中新增临时奖项。
- **界面与图案定制**：支持多种 DaisyUI 主题切换、标题/卡片/文字/中奖颜色与尺寸调整、高亮图案自定义及自定义背景图。
- **背景音乐管理**：内置 11 首按需加载的默认音频，支持上传本地音频、音量调节、静音与切歌控制。
- **数据备份与容错**：界面设置、奖项和审计日志保存在 `localStorage`，人员名单、中奖记录和上传的媒体保存在 `IndexedDB`；提供完整备份导出/恢复，以及异常本地数据的保留与导出。
- **多语言支持**：内置简体中文与英文界面切换。

## 技术栈

- **前端框架**：Vue 3 + TypeScript
- **构建与测试**：Vite + Vitest + ESLint
- **UI 与样式**：Tailwind CSS + DaisyUI
- **3D 动画与特效**：Three.js (`three-css3d`) + `@tweenjs/tween.js` + `canvas-confetti` + `sparticles`
- **状态与路由**：Pinia + Vue Router + Vue I18n
- **数据处理与校验**：SheetJS (`xlsx`，离线固定在 `vendor/`) + Zod + LocalForage + DOMPurify

## 本地开发

### 环境要求

- **Node.js**：`22.24.0`（与 `.node-version` 一致），或满足 `package.json` `engines` 要求的 `24.24.0+` / `26.15.1+`
- **pnpm**：`11.8.0`（与 `package.json` 的 `packageManager` 一致）

### 安装依赖

```bash
pnpm install --frozen-lockfile
```

### 启动开发服务器

```bash
pnpm dev
```

默认监听 `http://localhost:6719`。

### 常用命令

```bash
# 代码规范检查、单元测试、类型检查与生产构建
pnpm check

# 单独运行 Lint / 测试 / 本地预览
pnpm lint
pnpm test
pnpm preview
```

### 端到端测试

Playwright 使用本地 Web 预览和断网环境下的离线文件，验证 Excel 导入、开奖后刷新、补抽与作废、跨标签页操作、旧备份迁移和恢复。每次修改应用代码后，先重新构建两个版本。

```bash
pnpm check
pnpm build:file
pnpm exec playwright install chromium
pnpm test:e2e
```

已安装 Chrome 的 macOS 或 Linux 环境也可以跳过 Chromium 安装，使用 `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e`。

使用 `PLAYWRIGHT_PRODUCTION=1 pnpm test:e2e --grep-invert "offline file"` 可复验正式站点 `https://luck.thus.chat`。每项测试都使用独立的临时浏览器上下文和模拟名单。出现跨域请求、上报请求、HTTP 错误或页面异常时，测试会失败。

## 构建与部署

### 标准 Web 构建

```bash
pnpm build
```

构建产物默认输出到 `dist/` 目录，可直接部署至任意静态网站托管平台或 Web 服务器（如 Nginx、Caddy、GitHub Pages、Vercel、Netlify 等）。

- **SPA 路由回退**：标准构建使用 Vue Router History 模式，部署时需将未匹配静态资源的路径回退到 `index.html`。
- **子路径部署**：默认 `base` 为 `/`。若需部署到子路径（如 `/lucky-draw/`），请同步调整 `vite.config.ts` 中的 `base` 配置。
- **数据存储**：本项目为纯前端静态应用，不依赖后端 API 或数据库；活动配置、人员名单及上传的媒体文件均仅保存在访问者浏览器本地，不提供跨设备同步。

### 离线单文件/本地目录构建

```bash
pnpm build:file
```

产物输出到 `dist-file/` 目录，使用 Hash 路由与相对路径（`./`），适合无 Web 服务器的离线环境使用。

## 项目结构

```text
.
├── public/                 # 静态资源（默认奖项图片、应用内操作说明等）
│   ├── images/
│   ├── favicon.svg
│   ├── readme-zhCn.md
│   └── readme-en.md
├── src/
│   ├── assets/             # 内置音频与图片资源
│   ├── components/         # 通用组件（音乐播放、备份恢复、表格、分批弹窗等）
│   ├── constants/          # 全局默认常量
│   ├── hooks/              # 组合式函数
│   ├── icons/              # SVG 图标（构建时内联为 Sprite）
│   ├── layout/             # 页面布局
│   ├── locales/            # 中英文国际化文案
│   ├── router/             # 路由配置
│   ├── store/              # Pinia 状态管理与默认数据
│   ├── types/              # TypeScript 类型定义
│   ├── utils/              # 随机抽样、校验、导入导出、备份与存储封装
│   ├── views/              # 首页抽奖与后台配置页面
│   └── workers/            # Excel 导入校验 Web Worker
├── vendor/                 # 离线固定的 SheetJS 安装包
└── vite.config.ts          # Vite 构建与 Vitest 配置
```

## 使用与数据限制说明

新版支持读取旧浏览器数据和 v1 备份。每条中奖记录会保留开奖时的奖名和时间，数字奖项 ID 会转为字符串，`001` 和 `1` 仍是不同奖项。新版导出 JSON v2，旧版应用无法导入。升级前建议保留一份 v1 备份，并关闭仍在使用旧版的标签页。

当奖项和审计日志合计达到 400 万个字符时，页面会提示备份。这个阈值用于提前提醒，实际可用空间取决于浏览器。保存失败时系统会暂停开奖。

- **背景音乐**：内置 11 首音乐随静态资源打包，点击播放后才按需加载，不依赖外部音频站点；旧版默认音频链接会自动迁移至内置音频。音量调节（0–100%）与静音偏好保存在当前浏览器。自行添加的音乐仅存入本机 `IndexedDB`，不使用 Cookie，也不会上传到任何服务器。“删除全部”会清空歌单及本地上传音乐，点击“重置”可恢复内置 11 首音乐（同时移除自行添加的音乐，保留音量偏好）。内置音频文件说明见 `src/assets/audio/README.md`。
- **人员名单与导入限制**：人员与中奖列表默认每页展示 50 条（可切换 25 / 100 条），导出始终包含完整名单。Excel 导入在后台线程校验，上限为 **10 MB 文件体积、20,000 人、50 列及 50 MB 解压内容**，超时或校验失败不会修改现有名单。替换现有名单前会二次确认，并同步清空原中奖历史与奖项进度。
- **奖项与界面参数限制**：中奖人数范围为 `1–20,000` 的整数且不可少于已抽人数；列数 `1–100`、卡片尺寸 `20–1,000`、文字大小 `8–200` 均仅接受整数。修改奖项人数保留总抽取进度；未完成临时奖项优先抽取，完成后自动回到正常奖项列表。
- **备份、恢复与异常保护**：在“界面设置”底部的“备份与恢复”中，可导出/恢复包含名单、中奖历史、奖项、界面设置及上传媒体的完整备份（单文件上限 **200 MB**）。恢复前会进行格式校验与二次确认，并自动下载一份当前状态备份；写入失败时会尝试回滚旧数据。若本地配置损坏，系统将回退至默认值并保留原始异常数据供导出排查，不会清除其他站点数据。浏览器清理站点数据会一并移除本机活动数据，建议重要活动提前导出备份。

更多操作步骤与快捷键说明，请查看应用内“操作说明”页面，或阅读 [public/readme-zhCn.md](public/readme-zhCn.md) / [public/readme-en.md](public/readme-en.md)。

## 许可证

代码基于 [MIT License](LICENSE) 开源。

> 说明：项目内置的第三方音频素材沿用自上游项目，不在本仓库代码 MIT 许可证授权范围内，详情见 `src/assets/audio/README.md`。

## 致谢

本项目源自 [LOG1997/log-lottery](https://github.com/LOG1997/log-lottery)，感谢原作者及贡献者。
