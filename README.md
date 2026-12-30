# Recite

一个安静的英文精读与背诵小站，移动端优先：**导入 PDF / 粘贴正文 → AI 识别标题正文 → 清洗分句 → 逐句背诵**，
附带 21 条 TED 精读词条的间隔复习卡片，也可以导入歌词、生成连读标注跟唱。

线上地址：https://recite.perihelion.place

架构是 Cloudflare Worker + 静态资源：`public/` 是前端，`src/worker.js` 是 `/api` 后端
（AI 讲解/清洗/划词问答/问一问/连读标注转发 DeepSeek，语音朗读转发 OpenAI TTS）。
无构建步骤。

## 功能

| 模块 | 说明 |
| --- | --- |
| 文章导入 | 文字版 PDF（pdf.js）、TXT、Markdown，或直接粘贴正文；导入后可编辑 |
| 正文清洗 | 去页眉页脚/页码/版权行/水印，接回连字符断词与断行，还原段落；也可 AI 清洗 |
| 分句 | 英文分句，处理 `Mr.` `U.S.` `e.g.` 等缩写与 `3.14` 小数点，不误切 |
| 三种视图 | 通读（按段，可整段朗读）· 句子（逐句，点开标掌握度）· 整篇串背（按段提示首句开头，点开看全段，可标记卡住的段落） |
| 逐句背诵 | 五档提示：首字母 / 露前几词 / 随机挖空 / 看中文 / 接下一句；点开看全句 + 发音 + AI 讲解 |
| 歌词模式 | 导入时勾选「这是歌词」按行分句；AI 连读标注直接标在原文上（音标、连读弧线、重读/弱读颜色），可开关显示 |
| 问一问 | 文章页随时问语法问题，结合正在读的文章回答，可存为笔记 |
| 间隔复习 | 生 → 1 天，半熟 → 3 天，熟 → 7 天起、连续答熟递增 14/30/60/90 天封顶；每轮最多 25 句 |
| 划词笔记 | 选中词/句式问 AI，结合整句讲解；词组进词条库，原文高亮，笔记可导出 |
| 词条卡片 | 21 条内置词条 + 划词存入的词组，塔罗牌翻转卡片（可来回翻）+ 拼写自测 |
| 语音 | OpenAI gpt-4o-mini-tts（多音色、语速可调，句子与单词分开），或浏览器语音 |
| 数据 | localStorage + Cloudflare KV 云端同步（仅站长模式）；支持导出/导入 JSON（含文章、词条、笔记） |
| PWA | 可添加到主屏幕，Service Worker 离线缓存（含 PDF 解析库） |

## AI 两种使用方式

- **站长模式**：前端请求本站 `/api/ai`、`/api/tts`，带访问码（`x-access-code` 头）；
  DeepSeek / OpenAI 密钥只存在 Cloudflare 运行时变量里，不进前端、不进仓库。
  访问码错误有 IP 限流（10 分钟错 5 次锁 10 分钟），访问码请用长随机串。
- **自带 key 模式（BYOK）**：分享链接给朋友时用。朋友填自己的 DeepSeek / OpenAI /
  自定义 OpenAI 兼容接口 key，浏览器直连官方接口，key 只存各自的 localStorage，
  不经本站服务器。没填语音 key 时默认浏览器语音。

## 目录结构

```
public/                     ← 前端静态资源（Worker 的 assets 目录）
  index.html                界面与样式
  app.js                    词条复习 + 设置 + 主题
  articles.js               文章导入 / 清洗分句 / 逐句背诵
  ai.js                     AI 调用、讲解缓存、TTS、插画懒加载
  notes.js                  划词问 AI / 笔记 / 原文高亮
  data.js                   内置词条数据
  bunny-art-1..5.js         首页兔子插画（内嵌，按需只加载一张）
  decor-art.js              小物插画（内嵌，空状态/完成页时懒加载）
  sw.js                     离线缓存
  manifest.json             添加到主屏幕
  vendor/                   pdf.js（主程序 + worker，必须一起部署）
  fonts/*.woff2             EB Garamond（本地字体，不走 Google Fonts）
  art/                      首页与空状态插画
src/worker.js               /api 后端（DeepSeek + OpenAI TTS 转发、访问码校验与限流）
wrangler.toml               Worker 配置（assets 绑定名 STATIC，/api/* 先走 Worker）
```

## 本地预览

```bash
python -m http.server 8000 -d public
# 打开 http://127.0.0.1:8000
```

纯静态预览没有 `/api` 后端，AI 功能在站长模式下不可用（自带 key 模式可直连）。
PDF 解析与 Service Worker 需要 HTTP 环境，直接双击 `file://` 打开不完整。

## 部署（Cloudflare Worker）

本项目是 Worker（带 `/api` 后端），不是 Pages，不要用 `pages deploy`。

### 方式 A：Cloudflare 连接 Git（现行方式，推 main 自动部署）

Cloudflare 控制台 → Workers & Pages → 本项目 → 设置里连接 GitHub 仓库，
构建命令留空，部署命令 `npx wrangler deploy`（读 `wrangler.toml`）。
之后每次 push 到 `main` 自动重新部署。

### 方式 B：命令行部署

```bash
npx wrangler deploy
```

### 运行时密钥（必填，站长模式）

在 Cloudflare 控制台 → 本项目 → 设置 → **运行时变量和密钥**里添加（密钥类型）：

| 变量 | 内容 |
| --- | --- |
| `DEEPSEEK_API_KEY` | DeepSeek 官方 API 密钥（platform.deepseek.com 申请） |
| `OPENAI_API_KEY` | OpenAI API 密钥（语音用，与 ChatGPT 订阅是两回事） |
| `ACCESS_CODE` | 访问码，自己想的长随机串；前端「我的」设置里填同一个 |

注意加在「运行时」小节，不要加到「构建」小节的变量里，运行时读不到。
没配置时 `/api/ai` 返回 503「AI 未配置」。

### 绑自有域名

`wrangler.toml` 里 `routes` 已配 custom domain；换域名改那里，或在控制台
项目 → 设置 → 域名和路由里添加。https 是「添加到主屏幕」和离线缓存的硬性前提。

## 已知限制

- **只支持文字版 PDF**。扫描件（拍照、影印）没有文本层，需先 OCR 转文字版再导入。
- 单篇上限 1500 句 / 26 万字符，单文件 20MB。
- 数据存本机 localStorage，站长模式下经 Cloudflare KV 云端同步：命名空间
  `recite-sync`、绑定 `SYNC_KV`（见 `wrangler.toml`），同步进度/文章/笔记/自定义词条
  四件套，设置与 key 不同步；BYOK 模式不启用同步。删主屏幕图标仍会删掉本机数据，
  重新添加后填访问码可从云端拉回，但保险起见删之前先导出 JSON 备份。
- 浏览器 TTS 音质依赖系统语音包；AI 语音走 OpenAI，按字符计费。

## 视觉

多套主题：SUNROOM 阳光房（浅色）/ MOONROOM 月光书房（深色）默认跟随系统，
另有雾蓝、抹茶等；衬线字体 + 宽字距小标签 + 大量留白，英文用 EB Garamond
（本地 woff2，不走 Google Fonts），中文用完整宋体子集。
垂耳兔与小物插画为水彩风、透明底抠图，随打开轮换。

## 内容来源

内置词条来自 Matt Cutts《Try Something New for 30 Days》的精读笔记（含音标、释义、时间码、易错点）。
导入的文章归使用者所有，本项目不内置任何受版权保护的全文。

代码可自由用于个人学习与自用部署。
