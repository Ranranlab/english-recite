# Recite 协作规矩（多 AI 并行改站）

这个仓库会被多个 AI 并行修改（Wally / Codex / DeepSeek 等），线上站点 recite.perihelion.place 由 Cloudflare 从 main 自动部署。改之前先读这份规矩。

## 硬规矩

1. **动手前先拉最新 main**。不要基于本地旧副本改了就推——2026-12-29 上午曾因本地落后，差点覆盖另一边刚上线的 v50–v54 改版。推之前再确认一次远端 main 没有新提交；有就先合并再推。
2. **只动本任务的文件**。不要顺手重排、格式化或改写无关文件；不要整文件覆盖别人刚改过的文件，改动尽量小而准。
3. **改了 public/ 下的静态资源，必须递增 `public/sw.js` 里的缓存版本号**（`bcz-vNN`，在最新版基础上 +1）。Service Worker 对代码文件是 network-first，但版本号是大家核对「线上到底是哪一版」的唯一标记。
4. **推送后验证部署**：等 Cloudflare 部署完，查线上 sw.js 的版本号变成你推的那版，再向用户汇报完成。部署失败（例如 wrangler.toml 配置错误）时线上会停在旧版，不要误报成功。
5. **不要提交任何密钥**。API key、访问码只存在 Cloudflare 运行时密钥和用户本机，仓库里只能出现变量名（DEEPSEEK_API_KEY / OPENAI_API_KEY / ACCESS_CODE）。

## 产品与数据

- 数据四件套（progress / articles / notes / custom）存 localStorage，并通过 Cloudflare KV（绑定 SYNC_KV）云端同步，仅站长模式启用。改数据结构要兼容旧数据、做好清洗校验（app.js / articles.js / notes.js 三处同规则各有一份，改规则三处同步）。
- AI：大模型 DeepSeek 官方 API，语音 OpenAI gpt-4o-mini-tts；硅基流动已彻底移除，不要加回来。BYOK 模式浏览器直连官方，key 只存用户本机。
- 视觉：SUNROOM 阳光房（浅色）/ MOONROOM 月光书房（深色），默认跟随系统。插画必须抠透明底、不带方形底色、不裁切边缘；tab 图标不画兔子。
- App 名字就叫 **Recite**，不要加「30 天英语」「背诵」之类后缀。

## 提交信息

用 `type(scope): 说明` 格式（feat/fix/chore），一句话说清改了什么。
