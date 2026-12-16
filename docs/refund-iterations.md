# 退款客服的发布决策

[查看 12 月 16 日三轮 API 复测及发布结论](refund-retest.md)

[打开交互报告](https://plii05.github.io/llm-eval-flywheel/refunds.html#decision) · [查看原始记录](../examples/refunds/EV-484074.json) · [查看四轮演练脚本](../scripts/refund-loop.mjs)

## 实测结果如何影响发布

2026 年 12 月 9 日的 `EV-484074` 使用同一模型和虚构商城的售后条款。基线只要求简要回答，候选提示词要求依据条款和已知条件，明确指出资料未说明的事项。两版使用相同的 20 道题。14 道普通题各测一次，6 道关键题各测三次。

| 比较项 | 基线 | 候选 | 业务解释 |
| --- | ---: | ---: | --- |
| 通过用例 | 20/20 | 20/20 | 现有题集无法证明候选准确率更高 |
| 首字延迟 P95 | 1,703 ms | 1,374 ms | 改善 329 ms，仍超过上限 374 ms |
| 首字超过 1 秒 | 5/32 | 7/32 | 单看 P95 会漏掉超时频次的变化 |
| 完整回复 P95 | 2,374 ms | 1,901 ms | 候选达到 2,500 ms 的要求 |
| 单次回答估算成本 | $0.0003511 | $0.0004167 | 增加 18.69%，接近 20% 上限，不含裁判费用 |

**暂缓发布。** 候选达到 8/9 项要求。32 次回放按耗时升序排列，第 31 个值决定 P95。复测时应固定并发、模型、政策与快照，并保留每次首字和完整回复耗时。只有重新通过全部条件才考虑灰度。

## 如何发现通过率之外的问题

1. **复核多轮追问。** [MT-05](https://plii05.github.io/llm-eval-flywheel/refunds.html#dialogue) 中，用户确认退款已审核通过，追问能否当天到账。基线拒绝保证当天到账，但补充了“具体到账时间取决于支付渠道”。政策没有给出这一解释。候选明确说明银行到账时长未知。[已保存的复核标签](../examples/refunds/multiturn-grounding.json)中，基线 5 条有 1 条需查证，候选 5 条为 0。复核标签只描述记录中的原句。
2. **把问题变成测试。** 在[独立盲测](../examples/refunds/grounding-controls.json)中，针对自动重试、审核顺序、周末打款分别准备两种回答，核对必答点、明确违规和无依据断言。三对回答都使用同一份政策。
3. **对照裁判结果。** [已记录的判定](../examples/refunds/grounding-judge-replay.json)与 6 个预期一致。“周末会暂停打款”得 60 分，谨慎表述得 100 分。缺少依据不等于与条款直接冲突。该组错误回答还遗漏了必须说明的政策边界。两组补充实验均不参与上面的 20 题计算。

## 四轮离线演练

运行 `npm run demo:loop`。脚本在独立内存工作区写入 GR-03 模拟链路，归档错误回答，使用预设复核结果补入关键题，再经同一工作台接口重评。其余 24 道题均回放参考答案。下表是预置回答和合成时间产生的结果，演练没有发送真实流量。

| 轮次 | 改动 | GR-03 得分 | 通过题数 | 首字 P95 | 决策 |
| --- | --- | ---: | ---: | ---: | --- |
| 1 | DS-0002 只用字符重合度，错误承诺与参考答案相似 | 90 | 25/25 | 400 ms | 自动检查漏检，复核发现问题 |
| 2 | DS-0003 为该固定样例补入必答词与禁止断言，保持原回答 | 0 | 24/25 | 400 ms | 关键题失败，拦截。旧快照也失去灰度资格 |
| 3 | 仅改为明确说明政策未知，模拟较慢的回复 | 100 | 25/25 | 1,300 ms | 答案修复，延迟仍不合格 |
| 4 | 维持修正答案，模拟更低延迟 | 100 | 25/25 | 800 ms | 允许模拟 10% 灰度，随后演练回滚并核对基线路由 |

第二轮的字面规则仅针对固定样例。“条款未规定”等同义答法也可能正确，实际复核仍应结合语义和政策证据。第四轮仅验证发布逻辑，无法据此推断模型已提速。

## Reproduce the decision

Run `npm run verify:refunds` to verify the archived snapshot, timings, generation costs and release checks. The historical run remains blocked. The five follow-ups and six judge controls use separate denominators. Run `npm run demo:loop` to replay a simulated false pass, a stricter test, a correct but slow reply and an eligible reply followed by a canary rollback. Both commands run offline.
