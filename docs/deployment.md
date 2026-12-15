# 公开演示与部署检查

[主演示](https://plii05.github.io/llm-eval-flywheel/zh/) · [实测报告](https://plii05.github.io/llm-eval-flywheel/refunds.html) · [公开检查记录](https://github.com/plii05/llm-eval-flywheel/actions/workflows/public-health.yml)

| 场景 | 入口与存储 | 如何检查 |
| --- | --- | --- |
| 公开体验 | GitHub Pages，当前标签页 | 中英文页面、关键脚本、退款实测 JSON、发布版本 |
| 数据库演示 | [Cloudflare Worker](https://llm-eval-flywheel.lee00c-05.workers.dev/zh/)，独立 D1 会话，有效期 24 小时 | [健康检查](https://llm-eval-flywheel.lee00c-05.workers.dev/health)、独立会话、回归和导出 |
| 本机复现 | `npm run dev -- --host 127.0.0.1`，SQLite | `npm test` 和 `npm run demo:loop` |

## 验收

- `npm run check:public` 检查公开入口。可单独执行 `npm run check:public -- --pages` 或 `npm run check:public -- --worker`。Worker 的 GET 和 HEAD 健康检查会初始化演示表、核对所需字段是否可查询，不创建访客会话。成功返回 HTTP 200，缺少绑定或查询异常返回 503。
- `npm run check:public -- --worker --smoke` 在新的临时会话中读取 3 次初始评测、模拟运行一次 24 题回归、读回该批次并核对 JSONL。它只允许预置演示版本，不需要 Cookie、密钥或外部模型。会话会消耗少量 D1 资源。
- [Public demo health](https://github.com/plii05/llm-eval-flywheel/actions/workflows/public-health.yml) 每天在北京时间 10:23 计划执行基础检查。实际时间取决于 Actions 队列。手动运行时勾选 `smoke` 才会新增一次模拟回归。两个站点独立显示结果。仅在原仓库执行。
- [Publish demo](https://github.com/plii05/llm-eval-flywheel/actions/workflows/pages.yml) 发布前用 Chromium 检查回归、导出、中英文导航、手机布局和报告筛选。发布时按内容同步，发布后比较 `revision.txt` 与本次提交并逐文件核对。只改文档不会触发 Pages 部署。

## 出错时定位

1. Pages 能打开但工作台一直加载时，核对 [当前网页提交](https://plii05.github.io/llm-eval-flywheel/revision.txt) 和最近一次成功的页面发布，检查客户端是否允许 JavaScript。禁用标签页存储后，刷新或切换语言可能丢失进度。
2. Worker 返回 503 时，在同一 Cloudflare 账户核对 D1 绑定名称 `DB`、数据库权限及最近构建。保留原有数据库，首次请求会创建缺失的演示表。公开 Worker 不读取模型密钥。
3. 页面能打开但回归无法保存时，检查浏览器是否允许本站 Cookie。会话过期后重新打开演示。数据库版或历史域名超时、证书不匹配时，直接使用 Pages 主站。一个地区检查通过无法保证所有网络可达。
4. 实测报告可由仓库离线复算。运行 `npm run verify:refunds`，再执行 `npm run build:pages`，通过 HTTP 提供 `dist/pages/`。浏览器端不会加载旧报告站点的数据。

## English

The daily read-only checks cover English and Chinese homepages, Pages assets and Worker database readiness. To exercise the D1 write path, run `npm run check:public -- --worker --smoke` or enable the manual workflow input. It opens a disposable 24-hour session, writes one synthetic run and checks the stored result against the JSONL export. A successful check reflects that network only. Use Pages if a secondary host is unavailable.
