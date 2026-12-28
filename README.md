# 30 天英语背诵 · English Recite

移动端优先的英语背诵网页：**导入 PDF / 粘贴正文 → 自动抠正文 → 清洗分句 → 逐句背诵**，
附带 21 条 TED 精读词条的间隔复习卡片。纯静态，无构建步骤，无需后端。

## 功能

| 模块 | 说明 |
| --- | --- |
| 文章导入 | 文字版 PDF（pdf.js）、TXT、Markdown，或直接粘贴正文 |
| 正文清洗 | 去页眉页脚/页码/版权行/水印，接回连字符断词与断行，按行长中位数还原段落 |
| 分句 | 英文分句，处理 `Mr.` `U.S.` `e.g.` 等缩写与 `3.14` 小数点，不误切 |
| 三种视图 | 通读（按段，可整段朗读）· 句子（逐句，点击切换掌握度）· 逐句背诵 |
| 逐句背诵 | 只露前 3 个词，其余遮住；点开看全句 + 发音；自评 生/半熟/熟 |
| 间隔复习 | 生 → 1 天，半熟 → 3 天，熟 → 7 天；每轮最多 25 句 |
| 词条卡片 | 21 条内置词条，翻转卡片 + 拼写自测 |
| 数据 | localStorage；支持导出/导入 JSON（含文章），换设备不丢进度 |
| PWA | 可添加到主屏幕，Service Worker 离线缓存（含 PDF 解析库） |

## 目录结构

```
public/                     ← 站点根目录，Cloudflare Pages 的 output 就是它
  index.html
  app.js                   词条背诵逻辑
  articles.js              文章导入 / 清洗分句 / 逐句背诵
  data.js                  内置词条数据
  sw.js                    离线缓存
  manifest.json            添加到主屏幕
  icon-192.png icon-512.png
  vendor/pdf.min.js        pdf.js 3.11（主程序）
  vendor/pdf.worker.min.js pdf.js 工作线程（1MB，必须一起部署，否则 PDF 导入失效）
  fonts/*.woff2            EB Garamond（拉丁字母衬线体，SIL OFL）
  art/hero.jpg             首页水彩插画
  art/pot.jpg              空状态小花盆
wrangler.toml
.github/workflows/deploy.yml
```

## 本地预览

```bash
python -m http.server 8000 -d public
# 打开 http://127.0.0.1:8000
```

PDF 解析与 Service Worker 需要 HTTP 环境，直接双击 `file://` 打开不完整。

## 部署到 Cloudflare Pages

### 方式 A：命令行 / Agent 部署（最快）

```bash
export CLOUDFLARE_API_TOKEN=你的token        # 权限：Account > Cloudflare Pages > Edit
npx wrangler pages deploy public --project-name=english-recite
```

首次执行会让你选账号，成功后返回 `https://english-recite.pages.dev`。
token 在 <https://dash.cloudflare.com/profile/api-tokens> 创建，模板选 "Edit Cloudflare Workers"。

### 方式 B：Pages 连接 Git（推一次自动部署）

1. Cloudflare 控制台 → Workers & Pages → Create → Pages → **Connect to Git**
2. 选本仓库，Framework preset 选 `None`
3. Build command 留空，**Build output directory 填 `public`**
4. 保存即部署。之后每次 push 到 main 自动重建

### 方式 C：GitHub Actions（推一次自动部署）

在仓库 Settings → Secrets and variables → Actions 里加两个 secret：

| Secret | 内容 |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | 同上，Pages:Edit 权限 |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare 控制台右下角 / 地址栏里的 account id |

之后 push 到 `main` 会自动跑 `.github/workflows/deploy.yml`，也可以手动触发。

### 绑自有域名

Pages 项目 → Custom domains → Set up a custom domain，填子域名即可（如 `recite.example.com`）。
域名解析托管在 Cloudflare 时一键完成；DNS 在别家（阿里云等）时按提示加一条 `CNAME` 指向 `<project>.pages.dev`。
注意 https 是「添加到主屏幕」和离线缓存的硬性前提。

## 已知限制

- **只支持文字版 PDF**。扫描件（拍照、影印）没有文本层，纯前端需上 OCR，一页数秒且精度一般；建议先用微信「提取文字」/ 白描等转成文字版再导入。
- 单篇上限 1500 句 / 26 万字符，单文件 20MB。
- 进度保存在访问者本机浏览器，不做账号同步；跨设备靠导出/导入 JSON。
- 浏览器 TTS 音质依赖系统语音包，iOS/安卓的英式发音效果不同。

## 视觉

奶油纸色底（#FDF9F1）+ 衬线字体 + 宽字距小标签 + 大量留白，英文用 EB Garamond（本地 woff2，不走 Google Fonts），中文回退到系统宋体（Songti SC / Noto Serif CJK SC）。
`art/` 下两张水彩插画由 AI 生成，边缘做了向底色的羽化渐变，随本项目自由使用。

## 内容来源

内置词条来自 Matt Cutts《Try Something New for 30 Days》的精读笔记（含音标、释义、时间码、易错点）。
导入的文章归使用者所有，本项目不内置任何受版权保护的全文。

代码可自由用于个人学习与自用部署。
