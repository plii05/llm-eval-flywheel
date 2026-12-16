# 飞轮 · 大模型评测与数据闭环

**[中文在线演示](https://plii05.github.io/llm-eval-flywheel/zh/)** · [退款客服实测报告](https://plii05.github.io/llm-eval-flywheel/refunds.html) · [四轮迭代案例](docs/refund-iterations.md) · [项目总结](docs/project-summary.zh-CN.md) · [English](README.md)

[![CI](https://github.com/plii05/llm-eval-flywheel/actions/workflows/ci.yml/badge.svg)](https://github.com/plii05/llm-eval-flywheel/actions/workflows/ci.yml) [![Publish demo](https://github.com/plii05/llm-eval-flywheel/actions/workflows/pages.yml/badge.svg)](https://github.com/plii05/llm-eval-flywheel/actions/workflows/pages.yml)

飞轮用于评估提示词、检索策略和工具调用的改动。团队可以从错误回答追溯原因，把修正后的样本加入基准集，比较新旧版本，再根据质量、延迟和成本决定能否灰度发布。

**在线演示**内置 42 条链路、24 条基准用例和 3 次模拟回归。可以直接运行评测、审核样本、导出数据。演示仅使用当前标签页存储，无需登录或模型密钥。请只输入模拟数据。

## 退款客服 · 八轮真实 API 复测

**V9.1 通过 12/12 项，本轮达到发布条件，未切换流量。** 模型和提示词沿用 V9。三版各自分批生成，全部完成后统一评分。96 次首字 P95 为 718 毫秒，三个时段分别为 768、836、671 毫秒。总体和每个时段都须在 1 秒内。

V9.1 通过 30/30 道新题（100.0%），同轮 V2 通过 28/30。关键题回放通过 18/18，固定回归题通过 20/20。24/24 份抽样回答的三次通过判定一致。

同轮 V9 也通过 12 项，首字 P95 更低，为 642 毫秒。V9.1 的 96 次首字均未超过 1 秒，另有 1 道条款边界题未通过、2 条回答的依据待复核。

[在线复测](https://plii05.github.io/llm-eval-flywheel/refunds.html#v91) · [第八轮分析](docs/refund-v91.md) · [新题](examples/refunds/v91-unseen.json) · [原始数据](examples/refunds/v91-20261216.json) · [独立测速](https://plii05.github.io/llm-eval-flywheel/refunds.html#latency) · [测速方法](docs/refund-v9-latency.md)

[在线对比 V9 与 V8](https://plii05.github.io/llm-eval-flywheel/refunds.html#v9) · [第七轮分析与费用](docs/refund-v9.md) · [V9 原始记录](examples/refunds/v9-20261216.json) · [V8 稳定性](docs/refund-v8.md) · [V7 泛化评测](docs/refund-v7.md) · [V6 复测](docs/refund-v6.md) · [前三轮实测](docs/refund-retest.md)

运行 `npm run verify:v91` 可离线复算最新评测，`node scripts/refund-retest.mjs --verify` 复核八轮归档，`npm run verify:latency` 复核独立测速。

### 12 月 9 日的原始评测

固定真实模型和虚构商城政策，两版提示词均通过 20/20 题。候选版首字延迟 P95 从 1.703 秒降至 1.374 秒，仍超过 1 秒上限，单次回答成本增加 18.69%。九项发布条件满足八项，**暂缓发布**。

[筛选逐题回答与首字延迟](https://plii05.github.io/llm-eval-flywheel/refunds.html#cases) · [原始 JSON](examples/refunds/EV-484074.json) · [文字版报告](docs/refund-evaluation.md)

- `npm run verify:refunds` 用已保存的记录复算指标和发布判定。5 组多轮对话与 3 组裁判盲测单独分析，不计入 20 题通过率。
- `npm run demo:loop` 在内存中演练漏检、复核、补题、重评、10% 灰度与回滚。四轮均用预置回答与模拟耗时。两条命令都不调用模型。

## 启动

需要 Node.js 22.13 或更新版本。程序没有第三方包依赖。

```bash
npm run dev -- --host 127.0.0.1
npm test
npm run build
```

GitHub Actions 会在推送和拉取请求时使用 Node.js 22 和 24 运行测试与构建。

浏览器访问 `http://localhost:3000`。本地 SQLite 数据默认保存到 `.data/flywheel.sqlite`。使用 `FLYWHEEL_DB` 可以指定独立数据库文件。构建生成 `dist/server/index.js` 和 `dist/drizzle/`。部署到 Cloudflare Workers 时，在目标环境配置 `DB` 的 D1 绑定并应用 `drizzle/` 内的迁移。

## 界面导览

使用内置演示工作区即可，无需 Cloudflare 或模型密钥。

1. **概览**：打开工作台，确认链路数、基准用例、最新通过率，以及带流程指南的数据飞轮卡片。
2. **分层评测**：进入 **Evaluations / 分层评测**，打开最新一轮 `v2.4.0` vs `v2.3.1`，核对发布门禁已通过，且 GC-101 从失败变为通过。
3. **回归与灰度**：进入 **Regression & Canary / 回归与灰度**，查看已全量的基线、观测信号，以及通过门禁后可创建灰度的入口。

![飞轮概览：指标、质量趋势与最近评测](docs/screenshots/overview.png)

![评测详情：发布门禁与 GC-101 修复](docs/screenshots/regression.png)

![回归与灰度：基线流量与发布历史](docs/screenshots/releases.png)

## 复现离线演示回归（DS-0001）

1. 启动工作台，在回归评测中选择候选版本 `v2.4.0` 和基线版本 `v2.3.1`。也可以运行 `npm run regression -- v2.4.0 v2.3.1`。
2. 展开用例 `GC-101`。基线引导用户联系人工客服，遗漏了 7 天退款期限。候选回答给出退款条件，三次回放全部通过。
3. 查看发布门禁。演示数据集快照 `DS-0001` 上，基线通过 18/24 条，候选通过 22/24 条。P95 延迟从 730 ms 增至 760 ms，估算单次成本增加 1.73%，九项门禁全部通过。

上述结果使用合成输入、预置回答和模拟性能数据。真实评测可将两个 Prompt 版本配置为同一模型，固定数据集快照，接入模型端点并执行直接回放。记录模型、Prompt 版本、数据集快照、逐例结果、实测指标和门禁结论。

## 可复现实验与人工校准

运行 `npm run experiment -- demo` 可在独立结果目录生成一份完整报告。随包附有[演示报告](examples/demo-report.json)和[配套盲评表](examples/refund-blind-review.csv)。用例 GC-101 从漏答退款期限变为三次回放均通过。GC-109 和 GC-122 在候选版本中仍然失败。总体门禁允许少量非关键失败。

[真实退款评测](examples/refunds/suite.json)使用同一份政策、两个提示词和 20 道题。6 道关键题每版各跑 3 次，合计生成 64 个回答，裁判评分 64 次。报告记录数据集快照、提示词、逐次评分、回答与裁判各自的 Token 用量，以及发布判定。

在 GitHub 仓库配置密钥 `OPENAI_API_KEY`，进入 **Actions**，选择下列工作流，在 `main` 上点击 **Run workflow**。每次手动启动会单独产生 API 费用。

| 工作流 | 单次运行最多调用 | 估算预算（美元/次） |
| --- | ---: | ---: |
| Refund live evaluation（退款回归） | 128 次 | 1.05 |
| Refund judge controls（裁判盲测） | 20 次 | 0.17 |
| Refund latency comparison（延迟对照） | 6 组共 24 次 | 0.20 |
| Multi-turn refund comparison | 20 | 0.17 |
| Refund grounding blind regrade | 10 | 0.09 |
| Six policy grounding controls | 6 | 0.05 |

表中预算按配置的每百万输入 Token 1 美元、输出 Token 5 美元估算。脚本限制请求次数、输入消息字节数和单次输出 Token 数，实际费用取决于用量和计费单价。启动前请核对模型单价。六项工作流均使用 `gpt-6.1-terra`，每次最多输出 640 个 Token。运行完成后可下载 JSON 报告。工作流成功表示报告已生成，是否达到发布要求请查看回归报告中的 `run.passed` 和 `run.gates`。普通 CI 使用离线样例。

另有 [Refund prompt and model retest](.github/workflows/refund-retest.yml) 供手动复测。每次选择一轮，retest 最多 222 次调用，confirm 和 context 每轮最多 258 次，V6 最多 468 次，V7 最多 648 次，V8 和 V9 每轮最多 750 次。后四轮各含 90 次复评，V8 和 V9 每轮另含 84 次纯测速请求。V6 至 V9 的预算上限均为每轮 0.50 美元，按预设单价估算。回答模型使用 Terra 或 Luna，后者按每百万输入 0.10 美元、输出 0.50 美元估算。裁判固定为 Terra。每次手动启动均另计费用。

[V9.1 分时段复测](.github/workflows/refund-v91.yml)单独手动启动，最多 858 次真实 API 调用，包含 480 次生成、288 次初评与 90 次复评。按仓库单价估算的总预算上限为 0.50 美元。

如需本地执行相同限额的退款回归，复制 `examples/local.env.example` 为 `.env`，设置 `LLM_BASE_URL=https://api.openai.com/v1`，将密钥填入 `LLM_API_KEY`，把 `REPLAY_MODEL` 和 `JUDGE_MODEL` 均设为 `gpt-6.1-terra`，并填写 Token 单价，再运行：

```bash
node --env-file=.env --import ./scripts/refund-budget.mjs scripts/experiment.mjs live
```

自定义 OpenAI 兼容端点仍可使用原有的 `scripts/experiment.mjs live` 入口，该入口单独执行时不加载以上 OpenAI 限制。

评审者只需拿到 CSV，逐行阅读问题、参考答案和两个回答，在 vote 列填 A、B 或 tie，reason 列写依据。演示表可直接填写；汇总用以下第二条命令。对新实验，将命令中的报告和表格路径换为该批次的文件。


```bash
python3 scripts/blind-review.py prepare examples/demo-report.json my-ballot.csv
python3 scripts/blind-review.py score examples/demo-report.json my-ballot.csv
```
统计使用每例首次回放的综合评分判断 A/B 偏好，输出有效配对数、一致率、Cohen’s Kappa 和分歧案例。空票不计入统计。演示报告使用启发式评分，真实回放使用规则检查与模型裁判。

## 体验闭环

1. 在链路页面打开任意记录，查看输入、Prompt、检索片段、工具参数、延迟、Token 和反馈。选择「模拟采集」验证新增链路。
2. 从概览运行初始候选 `v2.4.0`。规则校验覆盖关键词、格式、长度和工具断言。普通用例未通过规则检查时直接判失败；带政策条款的用例仍进入评分环节，以保留政策判定依据。发布卡点检查候选通过率、相对基线、关键失败修复率和关键用例回归。
3. 从评测失败详情归档 Bad Case，或在链路上提交点踩、纠错、重试和异常中断。确认根因和修正答案后，选择回流目标。回归样本写入新版基准集，其他目标可导出 JSONL。
4. 在分层评测的「人工校准」中抽取 A/B 样本。提交偏好后展示裁判选择，并计算观察一致率与 Cohen’s κ。
5. 在回归与灰度页面基于通过卡点的批次创建灰度。可验证稳定分桶、调整比例、全量发布或回滚。修改基准集或阈值后需要重新跑回归。

## 接入 API

应用后端发送 JSON。使用稳定的请求 ID 和反馈 ID 支持幂等重试。配置 `INGEST_TOKEN` 时，接入请求需要 `Authorization: Bearer <token>`。

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| POST | `/api/ingest` | 写入 `id`、`input`、`output`、`prompt`、`model`、`version`、`kind`、`context`、`tools`、`latencyMs`、`inputTokens`、`outputTokens` |
| POST | `/api/signal` | 写入 `id`、`traceId`、`type`、可选 `note` |
| GET | `/api/route?userKey=...` | 业务应用取回路由的 `version`，并在实际调用后把该版本写回链路 |
| GET | `/api/golden` | 取得全量评测输入、上下文与规则 |
| POST | `/api/regression` | 以 `candidate`、`baseline`、`judgeMode` 和可选 `observations` 触发回归 |
| GET | `/api/export?target=regression` | 导出回归、Few-shot、知识库、SFT 或 DPO，目标取值为 `regression`、`few-shot`、`knowledge`、`sft`、`dpo` |

`kind` 支持 `rag`、`prompt`、`agent`。`context` 使用 `{id,title,text,score}` 数组，`tools` 使用 `{name,args,result,latencyMs}` 数组。反馈类型为 `like`、`dislike`、`correction`、`annotation`、`regenerate`、`copy`、`adopt`、`abandon`。如果检索没有返回，可在 `telemetry.knowledgePresent` 明确知识库是否覆盖。

## 模型裁判与 CI

在受控执行环境中设置 `LLM_BASE_URL`（OpenAI 兼容 API 根路径，通常包含 `/v1`）、`LLM_API_KEY` 和 `JUDGE_MODEL`。登记版本的系统 Prompt 和模型名后，直接回放将调用该 Chat Completions 端点。RAG 检索、重排和真实 Agent 工具回放由业务应用执行。使用 `/api/golden` 取样后，从应用提交全量观察结果。

```json
{
  "GC-101": {
    "baseline": {"output": "基线回答", "tools": []},
    "candidate": {"output": "候选回答", "tools": []}
  }
}
```

CI 可在 Prompt、模型或知识库变更的流水线里执行以下命令。环境变量 `FLYWHEEL_URL` 指向可被 CI 访问的实例。若前层身份验证接受 Bearer，则设置 `FLYWHEEL_ACCESS_TOKEN`。使用 `FLYWHEEL_OBSERVATIONS` 指向完整的外部回放 JSON 文件。

```bash
FLYWHEEL_JUDGE=llm npm run regression -- my-candidate my-baseline
```

退出码 0 表示通过，1 表示卡点未通过，2 表示调用或配置失败。演示评分使用字符重合度估算，界面和运行数据均标注模式。训练、业务知识库更新、流量切分后的模型调用由接入方执行。回流时自动遮盖常见手机号、邮箱、身份证号和密钥格式，保留与已脱敏链路的关联供归因。真实数据接入前，应按业务的数据治理要求配置访问和源头脱敏。内置数据库使用基于版本的并发更新，建议把该 MVP 用于小规模试点。

## 线上抽检、评测门槛与治理

- 采集入口在保存前对文本和结构化字段遮盖常见手机号、邮箱、身份证号、带标记的订单号和上下文可识别的姓名。使用不含个人信息的技术 ID。线上抽检默认将 5% 的无反馈链路加入持久队列，采集请求返回后执行。反馈在抽检提交前到达时跳过该任务。本地部署每 30 秒检查队列。若设置等待窗口，Hosted 部署由后续采集或反馈触发到期任务处理，也可由业务调度调用 `POST /api/online/tick`。具备 Worker Cron 的部署可直接使用 `scheduled` 入口。
- 设置 `EMBEDDING_MODEL` 后，聚类使用同一兼容端点的 `/embeddings`；配置裁判模型后可提供簇标题、建议根因和证据。未配置时使用本地文本相似度与规则。聚类基于最近至多 400 条有链路的案例。
- 链路可通过相同 `sessionId` 和递增 `turnIndex` 组成 Session，也可提交 `turns: [{role,content}]`。会话用例重放历史消息并评测末轮回答。Agent 回放接收外部执行器记录的工具轨迹，工具约束可检查顺序、相同参数的重复调用和三次重复子序列。
- 回归对关键用例默认要求基线和候选独立执行三次。外部回放的每个侧别可提交数组，数组中的每次回放均可带 `metrics: {latencyMs,ttftMs,inputTokens,outputTokens,costUsd}`。客户端未提供 `costUsd` 时按配置的输入与输出 Token 单价估算。从兼容模型流式响应测量首字延迟。配置启用的指标缺失时会拦截发布。稳定性报告记录已完成的通过次数、通过比例、得分方差和是否完成全部计划回放。默认要求候选在该关键用例的三次回放中全部通过。未完成用例按基线和候选分别计数。批次通过率是完整通过的用例数除以计划用例总数。有未完成用例时，发布卡点会拦截该批结果。方差策略仅容许综合评分波动，须完整回放、均分 ≥ 80、方差不超过配置上限，且每次都通过规则、政策和忠实度检查。发布条件变化后，扩大流量和全量发布都需要重新通过评测，仍可降流量或回滚。旧版 API 的 `passAtK` 字段保留给已有客户端，含义为至少成功一次的估计概率。
- 用例新增、修订、移出或恢复均保留快照。训练与 Few-shot 数据导出会记录使用，活动基准与其同输入或同来源变体的冲突会被拦截。生成的变体经人工确认后可批量写入同一快照。
- 调试台可以对一至十条 Bad Case 进行模型回放或规则预览。Top-K 截取已记录的召回结果；若需要验证业务侧重新检索，使用外部回放提交实际输出。
- 灰度时将路由返回的 `releaseId`、`version` 以及 `error: true` 或 5xx `statusCode` 写回链路。自动熔断使用真实流量的滚动窗口，达到最少样本量后，超出点踩率或报错率阈值会切回基线并在工作台记录告警。Hosted 私有部署的服务调用可使用平台提供的服务凭证，CI 支持 `FLYWHEEL_SITES_TOKEN`。

## Agent 回放与裁判可追溯性

内置回放只调用模型接口，导入的轨迹用于评测。外部 Agent 执行器可使用 `scripts/replay-tools.mjs` 的工具 Mock。每次独立回放创建一个新的 Mock，按工具名和参数匹配夹具。未匹配的调用会失败，夹具中没有生产工具处理器。

```js
import { createToolMock } from './scripts/replay-tools.mjs';

const tools = createToolMock([
  { name: 'lookup_policy', args: { topic: 'refund' }, result: { windowDays: 7 } }
]);

// 将 tools.call 接到测试 Agent 的工具执行接口，再提交本次回放结果。
await tools.call('lookup_policy', { topic: 'refund' });
const replay = { output: '可在签收后 7 天内申请退款。', tools: tools.calls, toolIsolation: 'mock' };
```

外部执行器也可以使用只读沙箱并在回放观察结果上提交 `toolIsolation: 'read-only'`。重评历史轨迹使用 `recorded`。`toolIsolation` 由执行器声明，外部环境的权限和隔离由该执行器控制。

LLM 裁判批次记录基准快照、发给模型端点的裁判模型标识和不可变的裁判 Prompt 版本。横向比较时使用相同三项配置，并优先使用固定版本的模型标识。人工校准的分组也采用裁判模型和 Prompt 版本组合。历史批次缺少模型标识时会保留缺失状态。

## 部署与可用性

[GitHub Pages](https://plii05.github.io/llm-eval-flywheel/zh/) 为主演示。运行 `npm run build:pages` 后，通过 HTTP 提供 `dist/pages/` 即可复现。需要保留 24 小时工作区时可使用 [Cloudflare 数据库版](https://llm-eval-flywheel.lee00c-05.workers.dev/zh/)。[旧版 ChatGPT Sites](https://data-flywheel-studio.toastycrystal32.chatgpt.site/) 作为历史入口保留，版本可能不同。备用域名连接超时或出现证书警告时请直接使用主站。

[部署检查说明](docs/deployment.md)涵盖双语页面、D1 初始化、回归记录读取与导出。真实流量采集与模型密钥应放在受控的私有环境。

[![部署到 Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/plii05/llm-eval-flywheel)

### 公开演示部署

1. 点击上方的 **Deploy to Cloudflare**，在自己的浏览器中连接 GitHub。新仓库可命名为 `llm-eval-flywheel-demo`。Cloudflare 从副本构建，原仓库后续更新需要同步到副本。
2. 选择 Worker 名称，新建 D1 数据库并保留绑定名 `DB`。构建命令用 `npm run build`，部署命令用 `npm run deploy`。如果直接连接原 GitHub 仓库，可保留 `npm run build` 和 `npx wrangler deploy`。Wrangler 按名称创建或复用 D1，首次访问接口时自动创建演示表和索引。无需填写占位 ID 或模型密钥。
3. 打开部署完成后返回的地址。访问 `/health` 检查服务，访问 `/zh` 打开中文工作台。运行一次模拟回归，再用独立浏览器打开，仍应看到初始的三次回归。

[公开演示入口](src/cloudflare.js) 通过有效期为 24 小时的浏览器 Cookie 隔离 D1 工作区。新访客进入时分批清理过期记录。仅使用模拟数据，公开入口忽略模型密钥，并关闭外部采集、信号写入和定时抽检接口。访问仍消耗 Cloudflare 资源。私有评测可按上文的[本地配置示例](examples/local.env.example)运行。

未设置 `FLYWHEEL_URL` 时，`npm run regression` 会在进程内运行演示回归，默认复用 `.data/ci-regression.sqlite`。可通过 `FLYWHEEL_DB` 指定其他文件。运行该命令前无需启动工作台。设置 `FLYWHEEL_URL` 则可对已部署实例评测。GitHub Actions 会在推送与 PR 上运行测试、Worker 构建、演示回归（`v2.4.0` vs `v2.3.1`）和演示实验。

## 仓库结构

| 目录 | 用途 |
| --- | --- |
| [public/](public/) | 工作台界面与双语操作指南 |
| [src/](src/) | 后端接口、模型回放与评分、隐私处理和发布判定 |
| [scripts/](scripts/) | 本地服务、构建、回归评测和盲审工具 |
| [tests/](tests/) | 工作台回归测试与退款裁判离线对照 |
| [examples/](examples/) | 演示报告和人工盲评表 |
| [退款实验索引](examples/refunds/README.md) | 各项实验的输入、工作流与报告路径 |
| [.github/workflows/](.github/workflows/) | 离线 CI 与手动启动的真实模型评测 |
| [docs/screenshots/](docs/screenshots/) | 工作台截图 |
| [drizzle/](drizzle/) · [wrangler.toml](wrangler.toml) | 数据库迁移与 Worker 部署配置 |

## 许可

本项目以 [MIT License](LICENSE) 发布。
