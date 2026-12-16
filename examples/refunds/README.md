# 退款实验索引 · Refund experiments

各项实验共用虚构商城的退款政策。点击工作流可查看执行脚本、调用上限模式和报告保存位置。表中报告路径相对于运行脚本时的项目根目录；在 GitHub Actions 中，报告可从对应运行的 Artifacts 下载。

| 实验 / Workflow | 输入数据 / Inputs | 报告 / Output |
| --- | --- | --- |
| [V9.1 分时段复测](../../docs/refund-v91.md) | [30 道全新题](v91-unseen.json)、每版三个时段各 32 次首字测速 | [V9.1 原始记录](v91-20261216.json) |
| [V9 首字延迟专项](../../docs/refund-v9-latency.md) | V9 原题与固定配比，四种连接与并发配置 | [512 次计时](v9-latency-20261216.json) |
| [V9 逐件判断与追问](../../docs/refund-v9.md) | [30 道全新题](v9-unseen.json)、[固定回归题](v6-unseen.json)、[V8 复查题](v8-unseen.json)与三轮同题测速 | [V9 原始记录](v9-20261216.json) |
| [V8 稳定性与延迟](../../docs/refund-v8.md) | [30 道全新题](v8-unseen.json)、[固定回归题](v6-unseen.json)、[V7 三道复查题](v7-unseen.json)与三轮同题测速 | [V8 原始记录](v8-20261216.json) |
| [V7 泛化复测](../../docs/refund-v7.md) | [30 道全新题](v7-unseen.json)、[20 道上轮回归题](v6-unseen.json)和原有题集 | [V7 原始记录](v7-20261216.json) |
| [V6 复测与裁判复核](../../docs/refund-v6.md) | [20 道新题](v6-unseen.json)与[裁判抽样和对照](v6-audit.json) | [V6 原始记录](v6-20261216.json) |
| [三轮复测](../../.github/workflows/refund-retest.yml) | 单轮、多轮及[边界题](scope.json)，每次手动选择一轮 | [模型对比](retest-20261216.json) · [政策边界](confirm-20261216.json) · [对话更新](context-20261216.json) |
| [单轮退款回归](../../.github/workflows/refund-live.yml) | [20 个场景、政策和提示词](suite.json) | `results/live-*/report.json` |
| [多轮退款回归](../../.github/workflows/refund-multiturn-comparison.yml) | [5 组对话和末轮问题](multiturn.json) | `results/live-*/report.json` |
| [违规承诺盲测](../../.github/workflows/refund-judge-controls.yml) | [10 组配对回答](judge-controls.json) 与单轮政策 | `results/judge-controls.json` |
| [多轮回答依据复判](../../.github/workflows/refund-grounding-blind.yml) | [已保存的回答及离线标注](multiturn-grounding.json) 与多轮题集 | `results/grounding-blind.json` |
| [政策依据对照](../../.github/workflows/refund-policy-controls.yml) | [3 组问题、6 条回答和预期判定](grounding-controls.json) | `results/policy-controls.json` |
| [首字延迟对照](../../.github/workflows/refund-latency.yml) | 单轮题集中的 RF-02、03、12、16 | `results/latency/round-*-c*.json` |

**离线验证**：在项目根目录运行 `npm test`。政策依据测试使用[已记录的裁判响应](grounding-judge-replay.json)，检查必答点、原句标记与通过判定。真实模型评测可在 GitHub Actions 手动启动。本地运行单轮回归的配置和命令见[中文 README](../../README.zh-CN.md#可复现实验与人工校准)。

[公开只读报告](../../docs/refund-evaluation.md) · [周末打款案例](../../docs/refund-evaluation.md#周末打款案例)
