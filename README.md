# Flywheel · LLM Evaluation and Continuous Improvement

**[Open the demo](https://plii05.github.io/llm-eval-flywheel/)** · [简体中文](README.zh-CN.md) · [Refund evaluation report](https://plii05.github.io/llm-eval-flywheel/refunds.html?lang=en) · [Reproduce the case](docs/refund-iterations.md)

[![CI](https://github.com/plii05/llm-eval-flywheel/actions/workflows/ci.yml/badge.svg)](https://github.com/plii05/llm-eval-flywheel/actions/workflows/ci.yml) [![Publish demo](https://github.com/plii05/llm-eval-flywheel/actions/workflows/pages.yml/badge.svg)](https://github.com/plii05/llm-eval-flywheel/actions/workflows/pages.yml)

Flywheel turns failed replies into versioned regression cases. Compare prompts, retrieval pipelines and tool calls, review disagreements with the judge, and decide whether a candidate qualifies for a canary.

**Try the browser demo.** Run the 24 synthetic cases, inspect a failed answer and export a dataset. The workbench uses tab storage and needs no login or model key. Use sample data only.

## Refund support · Eight live API comparisons

**V9.1 passed 12/12 release checks. All criteria met. Traffic is unchanged.** The model and prompt stayed fixed. Each variant ran in separate blocks, with judging deferred until all replies were generated. First-token P95 was 718 ms across 96 calls. The three windows measured 768, 836 and 671 ms. The one-second limit applies overall and in every window.

V9.1 passed 30/30 fresh cases (100.0%) against 28/30 for V2, 18/18 critical replays and 20/20 carryover cases. All three blind verdicts agreed on 24/24 sampled replies.

The same-run V9 also passed all 12 checks with a lower P95 (642 ms). V9.1 had zero first tokens above one second. One scope probe failed and two answers need evidence review. These are visible separately in the report.

[Compare all three variants](https://plii05.github.io/llm-eval-flywheel/refunds.html?lang=en#v91) · [Round 8 (中文)](docs/refund-v91.md) · [New cases](examples/refunds/v91-unseen.json) · [Raw JSON](examples/refunds/v91-20261216.json) · [Latency study](https://plii05.github.io/llm-eval-flywheel/refunds.html?lang=en#latency) · [Study design (中文)](docs/refund-v9-latency.md)

[Compare V9 and V8](https://plii05.github.io/llm-eval-flywheel/refunds.html?lang=en#v9) · [Study and costs (中文)](docs/refund-v9.md) · [Raw V9 JSON](examples/refunds/v9-20261216.json) · [V8 (中文)](docs/refund-v8.md) · [V7 (中文)](docs/refund-v7.md) · [V6 (中文)](docs/refund-v6.md) · [First three rounds (中文)](docs/refund-retest.md)

Recompute V9.1 offline with `npm run verify:v91`. Check all eight archives with `node scripts/refund-retest.mjs --verify` and the separate timing study with `npm run verify:latency`.

### Original study · December 9

With the same model and fictional policy, both prompts passed 20/20 cases. The candidate passed 8 of 9 release checks. P95 time to first token fell from 1.703 s to 1.374 s, still above 1 s. Generation cost per reply rose 18.69%. **Hold the release.**

[Explore responses and timings](https://plii05.github.io/llm-eval-flywheel/refunds.html?lang=en#cases) · [Original JSON](examples/refunds/EV-484074.json) · [Written report (中文)](docs/refund-evaluation.md)

Run `npm run verify:refunds` to check the saved evidence offline. Five follow-up conversations and three paired judge controls are separate from the release denominator. Run `npm run demo:loop` to simulate a missed policy claim, test revision, latency block, 10% canary and rollback in memory. The simulation uses fixed answers and timings. Neither command calls a model.

## Getting started

Requires Node.js 22.13 or later. The project has no third-party dependencies.

```bash
npm run dev -- --host 127.0.0.1
```

Open [the workbench](http://localhost:3000). The demo uses synthetic customer support data, deterministic checks, and a local heuristic scorer. The interface opens in English and can switch to Simplified Chinese. The **Workflow guide** link is in the **Data Flywheel** card on the Overview page.

Try running the demo regression for `v2.4.0` against `v2.3.1`. Then inspect a failing sample, review a bad case, or start a demo canary from a run that passed its release gates.

```bash
npm test
npm run build
```

Local state is stored in SQLite at `.data/flywheel.sqlite`. Set `FLYWHEEL_DB` to use a different database file. The build produces a Cloudflare Worker at `dist/server/index.js` and copies SQL migrations to `dist/drizzle/`. For a Workers deployment, configure a D1 binding named `DB` and apply the migrations in `drizzle/`.

## Visual tour

Use the seeded demo workspace. You do not need Cloudflare or a model key for this path.

1. **Overview** — Open the workbench. Confirm traces, golden cases, the latest pass rate, and the Data Flywheel card with the workflow guide.
2. **Evaluations** — Open **Evaluations**, then the latest run `v2.4.0` vs `v2.3.1`. Check that the release gates passed and GC-101 moved from fail to pass.
3. **Regression & Canary** — Open **Regression & Canary** to see the promoted baseline, observed signals, and where a canary would start after a passing run.

![Flywheel overview with KPIs, quality trend, and recent evaluations](docs/screenshots/overview.png)

![Evaluation detail showing release gates and GC-101 recovery](docs/screenshots/regression.png)

![Regression and canary page with baseline traffic and release history](docs/screenshots/releases.png)

## Reproduce the offline demo regression (DS-0001)

1. Start the workbench using the command above. Open **Regression**, then compare candidate `v2.4.0` with baseline `v2.3.1`. The same run is available through `npm run regression -- v2.4.0 v2.3.1`.
2. Open `GC-101` in the run details. The baseline refers the customer to an agent and misses the seven-day refund window. The candidate states the policy and passes all three required attempts.
3. Inspect the release gates. On seed snapshot `DS-0001`, the baseline passed 18/24 cases and the candidate passed 22/24. Candidate P95 latency was 760 ms versus 730 ms, and estimated cost per call increased 1.73%. All nine gates passed.

These results use synthetic inputs, fixture responses, and simulated performance metrics. For a live comparison, register both prompt versions against the same model, pin the dataset snapshot, and use direct replay with a configured model endpoint. Record the model, prompt versions, snapshot, per-case outcomes, and gate decision alongside the measured metrics.

## Reproducible experiments and blind review

Run `npm run experiment -- demo` to generate a complete report in a new directory. The [sample report](examples/demo-report.json) and [matching ballot](examples/refund-blind-review.csv) are ready to use. GC-101 improves, while GC-109 and GC-122 still fail under the candidate.

The [live refund suite](examples/refunds/suite.json) compares two prompts on 20 cases. Six critical cases run three times per version, for 64 answers and 64 judge calls. Each report records the dataset snapshot, both prompts, per-attempt outcomes, token usage by role, and the release decision.

To retest on GitHub, set the repository secret `OPENAI_API_KEY`. In **Actions**, choose a workflow and select **Run workflow** on `main`. Each new dispatch is a separate paid run.

| Workflow | Maximum calls per run | Estimated budget (USD/run) |
| --- | ---: | ---: |
| Refund live evaluation | 128 | 1.05 |
| Refund judge controls | 20 | 0.17 |
| Refund latency comparison | 24 across six blocks | 0.20 |
| Multi-turn refund comparison | 20 | 0.17 |
| Refund grounding blind regrade | 10 | 0.09 |
| Six policy grounding controls | 6 | 0.05 |

The table uses the configured prices of $1 per million input tokens and $5 per million output tokens. The runner limits requests, input message bytes, and completion tokens per request. Actual charges depend on usage and provider pricing. Recheck provider pricing before starting a run. These workflows use `gpt-6.1-terra`, limit output to 640 tokens per call, and upload JSON artifacts. A successful workflow means the report was generated. Read `run.passed` and `run.gates` in the regression report for the release decision. Regular CI uses offline fixtures.

The separate [prompt and model retest](.github/workflows/refund-retest.yml) runs one paid phase per manual dispatch. The retest phase permits at most 222 API calls and the confirm and context phases each permit 258. V6 permits 468 requests, V7 permits 648, and V8 and V9 each permit 750. These four phases include 90 audit ratings each and enforce a $0.50 estimated budget per run. V8 and V9 each include 84 timing-only requests. Generation uses Terra or Luna, with Luna priced at $0.10 per million input tokens and $0.50 per million output tokens. Terra judges all replies.

The manual [V9.1 comparison](.github/workflows/refund-v91.yml) permits up to 858 API calls across 480 generations, 288 initial ratings and 90 audit ratings. The estimated spending cap is $0.50 per run.

For the same bounded local regression, copy `examples/local.env.example` to `.env`, set `LLM_BASE_URL=https://api.openai.com/v1`, put your key in `LLM_API_KEY`, set both `REPLAY_MODEL` and `JUDGE_MODEL` to `gpt-6.1-terra`, and enter the token prices, then run `node --env-file=.env --import ./scripts/refund-budget.mjs scripts/experiment.mjs live`. The existing `scripts/experiment.mjs live` entry point also accepts custom OpenAI-compatible endpoints without this OpenAI-specific limiter.

Give reviewers only the ballot. Enter A, B or tie in the vote column and record the reason. For a fresh run, substitute its report and ballot paths below. To score the included ballot directly, enter votes and use the second command with its filename.

```bash
python3 scripts/blind-review.py prepare examples/demo-report.json my-ballot.csv
python3 scripts/blind-review.py score examples/demo-report.json my-ballot.csv
```
Calibration compares human votes with the combined first-attempt grading scores. It reports paired count, agreement, Cohen’s kappa and disagreements. Empty votes are excluded. Demo grading uses a heuristic. Live grading uses rules and the configured judge.

## Workflow

1. **Find failures.** Ingest traces and feedback, mask common PII before storage, and sample 5% of traces without feedback by default to surface silent failures.
2. **Curate examples.** Group related failures and review suggested root causes. Correct bad cases and generate variants for regression, or export approved examples for few-shot use, knowledge base patches, SFT, or DPO. Active evaluation data is isolated from training exports.
3. **Compare candidates.** Replay up to 10 cases in the Playground before registering a candidate. Playground Top-K limits the passages already recorded in the trace. Run a full regression against a pinned dataset snapshot, with rules, an optional LLM judge, and human blind review.
4. **Check stability and release.** For each critical case, the default is three independent replays and all three must pass. Judged runs record the judge model ID and prompt version. Release gates cover quality, P95 latency, time to first token, and cost. When enough live traffic has been observed, a dislike or error rate breach triggers automatic canary rollback and an alert.

## Integration

Use a backend service for ingestion. Set `INGEST_TOKEN` to require a Bearer token on trace and feedback requests. Environment settings are listed in [examples/local.env.example](examples/local.env.example). Export the variables in your shell before starting the server.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| POST | `/api/ingest` | Store an interaction with prompts, retrieved passages, tool calls, latency, token usage, and a version tag. Stable trace IDs support idempotent retries. |
| POST | `/api/signal` | Record feedback with an ID, trace ID, signal type, and optional note. |
| GET | `/api/golden` | Fetch the current golden evaluation dataset. |
| POST | `/api/regression` | Compare candidate and baseline versions using direct or external replay. |
| GET | `/api/route?userKey=...` | Resolve a version and release ID for stable traffic assignment. |
| GET | `/api/export?target=regression` | Download JSONL for `regression`, `few-shot`, `knowledge`, `sft`, or `dpo`. |
| POST | `/api/online/tick` | Process online checks that are ready. The local server also polls the queue every 30 seconds. |

Protect the workbench and its management endpoints at the deployment layer before connecting production traffic. For canary measurement, write the routed version and release ID back to the trace. Report live failures with `error: true` or a 5xx `statusCode`.

Traces can include multi-turn history through `sessionId` and `turnIndex` or an explicit `turns` array. Feedback types include `like`, `dislike`, `correction`, `annotation`, `regenerate`, `copy`, `adopt`, and `abandon`.

### Models and replay

Set `LLM_BASE_URL` to the API root of an OpenAI-compatible service, usually ending in `/v1`. Set `LLM_API_KEY` and `JUDGE_MODEL` to enable LLM judging. Set `EMBEDDING_MODEL` to enable embedding-based clustering. The workbench also supports local similarity clustering and demo scoring.

Variance tolerance applies only to the aggregate score. It requires a mean of at least 80, and every replay must satisfy the rules, policy and faithfulness threshold. Changes to release criteria require a fresh regression before increasing traffic or promoting. Reducing traffic and rollback remain available.

For a direct replay, the workbench sends a request to the configured model endpoint. For business-specific retrieval or agent execution, run an external replay and submit the recorded output, tool trajectory, and metrics. Supply independent results for each planned attempt on both sides of a critical case. Runs report incomplete case counts separately for the baseline and candidate. The suite pass rate divides completed passes by the total number of planned cases. Incomplete cases block release eligibility. An observation can include `latencyMs`, `ttftMs`, `inputTokens`, `outputTokens`, and `costUsd` inside `metrics`.

For agent evaluation, score imported tool trajectories and isolate execution in the external runner. [The fixture-backed tool mock](scripts/replay-tools.mjs) rejects unmatched calls. Use a fresh fixture set per replay and record `toolIsolation` as `mock`, `read-only`, or `recorded` when submitting the observations.

### Run regression in CI

```bash
npm run regression -- v2.4.0 v2.3.1
```

Without `FLYWHEEL_URL`, the script runs the seeded demo regression in-process using `.data/ci-regression.sqlite` by default. The file is reused across runs. Set `FLYWHEEL_DB` to choose a different file. Set `FLYWHEEL_URL` to point at a live instance, `FLYWHEEL_JUDGE=llm` to use the model judge, and `FLYWHEEL_OBSERVATIONS` to provide a complete external replay JSON file. The script returns exit code 0 for a passing release gate, 1 for a blocked release, and 2 for a request or configuration error.

GitHub Actions runs the test suite, Worker build, demo regression (`v2.4.0` vs `v2.3.1`), and demo experiment on Node.js 22 and 24 for pushes and pull requests.

## Deployment and availability

[GitHub Pages](https://plii05.github.io/llm-eval-flywheel/) is the primary demo. Run `npm run build:pages` and serve `dist/pages/` over HTTP to reproduce it. For persistent sessions, the [Cloudflare D1 demo](https://llm-eval-flywheel.lee00c-05.workers.dev/) keeps each visitor's workspace for 24 hours. The [original ChatGPT Sites demo](https://data-flywheel-studio.toastycrystal32.chatgpt.site/) remains a legacy link and may differ from main. If a secondary host is unreachable, use Pages.

[Deployment checks](docs/deployment.md) cover both languages, D1 readiness, a simulated run and JSONL export. Run `npm run check:public` to check the public sites without creating a session. The optional `-- --worker --smoke` opens a disposable demo workspace. Use a private server for real traffic or model credentials.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/plii05/llm-eval-flywheel)

### Public demo

1. Click **Deploy to Cloudflare** above and authorize GitHub in your browser. Use a new repository name such as `llm-eval-flywheel-demo`. Cloudflare builds the copy. Changes to the upstream repository need to be synced separately.
2. Choose a Worker name, create a new D1 database bound as `DB`, and keep `npm run build` and `npm run deploy`. For a direct connection to this GitHub repository, use `npm run build` and `npx wrangler deploy`. Wrangler provisions or reuses D1 by name without a placeholder ID. The first API request initializes the demo table and index. No model keys are needed.
3. Open the returned Worker URL. Check `/health`, open `/zh` for Chinese, and run a demo regression. A separate browser profile should still show three seeded runs.

The [public entry point](src/cloudflare.js) uses a 24-hour browser cookie and isolated D1 workspaces. Expired workspaces are cleared in batches when new visitors arrive. Use synthetic data only. The demo ignores model credentials and disables external ingestion, signals and scheduled inspection. Public requests still use Cloudflare resources. For private evaluations use the local workflow above with [local settings](examples/local.env.example).

## Source layout

| Path | Purpose |
| --- | --- |
| [public/](public/) | Workbench UI and bilingual workflow guides |
| [src/](src/) | Worker API, replay and judging, privacy and release decisions |
| [scripts/](scripts/) | Local server, build, regression runners and review tools |
| [tests/](tests/) | Offline workbench tests and refund judge controls |
| [examples/](examples/) | Demo report and blind review ballot |
| [Refund experiment index](examples/refunds/README.md) | Experiment inputs, workflows and outputs |
| [.github/workflows/](.github/workflows/) | Offline CI and manually dispatched live evaluations |
| [docs/screenshots/](docs/screenshots/) | Workbench screenshots |
| [drizzle/](drizzle/) · [wrangler.toml](wrangler.toml) | Database migrations and Worker deployment configuration |

## License

Released under the [MIT License](LICENSE).
