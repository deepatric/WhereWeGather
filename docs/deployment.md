# 在哪聚部署与验证

[GitHub Pages 前端](https://deepatric.github.io/WhereWeGather/) 通过 [Cloudflare Pages 网关](https://where-we-gather-api.pages.dev/health) 访问 Worker `where-we-gather`。本机环境曾无法正确解析 `workers.dev` 域名，因此客户端使用 `pages.dev`。网关的 [_worker.js](../gateway/edge/_worker.js) 只通过 `GATHER` 服务绑定转发请求，所有密钥、来源校验、限流和模型调用均由 [Worker](../server/worker.ts) 管理。

## 1. 发布 Worker

在项目根目录使用 Node.js 24、Wrangler 4.177。先检查 [wrangler.jsonc](../wrangler.jsonc) 的 `SITE_ORIGIN` 与前端来源一致，当前为 `https://deepatric.github.io`，不含仓库路径。高德 Web JS 应用也要配置前端域名白名单。

```sh
npx wrangler@4.177 login
npx wrangler@4.177 whoami
npx wrangler@4.177 deploy
npx wrangler@4.177 secret put AMAP_KEY
npx wrangler@4.177 secret put AMAP_SECURITY_CODE
npx wrangler@4.177 secret put DEEPSEEK_API_KEY
```

仅在首次设置或轮换时交互输入密钥。请勿把值写进配置、命令参数、日志或仓库。`/api/config` 向站点提供浏览器可见的 JS Key 和模型状态。`/_AMapService/` 仅代理应用需要的高德服务，由服务端附加安全码。正式站点的安全码和模型密钥均不下发给浏览器。

## 2. 发布网关

在同一个 Cloudflare 账号中进入 [gateway](../gateway)。[网关配置](../gateway/wrangler.jsonc) 将 `GATHER` 绑定到上一步的 Worker。首次创建 Pages 项目时运行以下命令，项目已存在时跳过。

```sh
cd gateway
npx wrangler@4.177 pages project create where-we-gather-api --production-branch main --force
```

在 `gateway` 目录发布，不需要 `--force`。

```sh
npx wrangler@4.177 pages deploy edge --project-name where-we-gather-api --branch main
```

只改 Worker 业务代码时，在项目根目录重新执行 `deploy` 即可。变更网关脚本或服务绑定时再发布 Pages。

## 3. 前端与模型

- 在仓库 Settings → Pages 选择 GitHub Actions。推送到 `main` 后，[工作流](../.github/workflows/pages.yml) 自动测试、构建并发布 `dist`。Worker 和网关独立发布。
- [站点配置](../src/services/deployment.ts) 仅为原 GitHub Pages 地址内置网关。其他站点在构建时设置 `VITE_SERVICE_BASE` 为自己的 HTTPS 网关来源，并同步调整 `SITE_ORIGIN` 和高德白名单。无配置时可运行南京沙盘。
- 托管文案从北京时间 **2026 年 12 月 27 日 20:42** 起开放，到 **2027 年 1 月 11 日 20:42** 截止。服务端按固定 `AI_STARTED_AT` 计算 15 天，后续发布保留初始值。到期后 `/api/explain` 返回 410，未启用时返回 503。高德地图、评分、本地文案、导出与分享继续可用。
- `AI_PROVIDER=cloudflare` 使用 Workers AI 绑定 `AI`，调用 Meta Llama 3.3 70B 的 JSON 输出模式。`AI_PROVIDER=openai` 使用 GPT-5.6 Sol，需通过 `secret put OPENAI_API_KEY` 配置密钥。
- 本次部署使用 `AI_PROVIDER=deepseek` 与加密变量 `DEEPSEEK_API_KEY`，调用 [DeepSeek Flash](https://api-docs.deepseek.com/zh-cn/api/create-chat-completion) 的非思考 JSON 模式。模型撰写三个与场景相关的互动片段。程序从已核验的数据中插入集合点、到达时间、步行距离和场地全名，点单建议以询问当日菜品的形式写入。只在生成报告或分享时请求托管模型，同一份结果复用成功文案。
- `MODEL_CALL_LIMIT=500` 限制整个试用期的 DeepSeek 调用总量。名为 `deepseek-trial` 的 [SQLite Durable Object](../server/budget.ts) 只存一个累计数字。生成前先占用一次，联调和失败的请求也计数。常规部署不会重置计数，请保留实例名称、类名和迁移记录。计数不可用时停止调用。单次输入最多 3100 字节的消息 JSON、输出最多 280 tokens。费用以 [DeepSeek 账单与官方价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing) 为准。
- 地图代理按 IP 每分钟最多 180 次，文案每分钟 6 次，速率限制以 Cloudflare 节点为单位。来源限制主要防止其他站点直接调用，无法代替账户身份认证。托管文案到期只停用本站的调用权限，无法吊销服务商后台的密钥。密钥轮换时用 `npx wrangler@4.177 secret put DEEPSEEK_API_KEY` 更新，再到服务商后台撤销旧密钥。

## 4. 验证

先打开[健康检查](https://where-we-gather-api.pages.dev/health)，核对地图配置、模型和截止时间。随后在前端执行四人计算，检查真实路线、步行距离及方案书的生成来源。健康检查只能反映配置状态，实际请求才能验证上游服务是否可用。

若出现 403，检查前端来源与服务绑定。出现 429 时检查限流与模型额度。需要隔离在线服务时，访问[固定南京演示](https://deepatric.github.io/WhereWeGather/?demo=1)。在新标签页测试分享链接，再断网打开下载的 HTML，确认表格、场地、样式与二维码完整。高德导航和在线分享页面仍需联网。

安装 Playwright Chromium 后，运行 `node scripts/live-smoke.mjs` 可以用空白浏览器会话验收公网线路、搜索和标记。设置环境变量 `FULL_TEST=1` 会再验证混合出行与离线导出，并占用一次托管文案额度。加上 `REQUIRE_AI=1` 可强制检查报告有 AI 标记。使用 `MOBILE=1` 测试移动视口。
