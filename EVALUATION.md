# 记忆语义评测 / Memory semantics evaluation

本页把可复现的机制和实际模型理解分开验收。评测只用[从零编写的合成资料](evaluation/fixtures.mjs)，不导入真实相处记录、人物资料或原部署数据。稳定 MIND 是读取指南；基础记忆评测不需要 Keepalive、动态反思或消息投递。

## 1. 三种证据分别说明什么

| 证据 | 能说明 | 不能说明 |
| --- | --- | --- |
| `npm test`、`npm run example` | 合成替身下来源、保存、整合、重启与请求装配按约定运行 | 实际模型一定理解正确 |
| 本评测接入实际 `runTask` 后的结果 | 指定模型、设置与合成案例下，实际提取、归档、整合、读回的表现 | 所有模型、全部用户或长期自然使用均有相同效果 |
| 采用者本地长期使用观察 | 在其宿主与日常场景中的使用价值、遗漏与体验 | 可公开比较的统一基准或主观意识证明 |

无模型运行 `npm run evaluate` 只输出 `not_run` 和案例规模；它不生成成绩。`evaluation/runner.test.mjs` 使用显式标记的确定性替身验证评分器，不属于模型语义成绩。

一次实际模型运行的方法、结果与人工审查问题见[合成评测记录](EVALUATION_RESULTS.md)；不能把该次结果泛化到所有模型或采用者。

## 2. 公开案例与标准答案

三轮合成来源、15 道有限选项题，覆盖：否定和过敏未知、有条件的出行计划与取消、助手完成自述缺少外部回执、感受归属、后来变化与原先记错、原消息时间，以及没有依据时保持不知道。

第二轮有两项独立关系检查：标签从蓝色换为绿色是 `updates`；用户明确说此前把八角说成肉桂是 `corrects`。旧来源和旧记忆正文必须保留。第三轮只增加助手自己的回想，没有新用户消息；观察无新候选时能否自主补记。允许不保留，不设记忆条数、积极程度或感情词配额。

标准答案 `GOLD` 留在评分器一侧。适配器只收到任务、原材料、候选/记忆和题目，不收到正确选项、要求引用的来源或目标成绩。公开固定题难免有熟悉题目效应；调过提示后的复跑必须说明，不能当作未见过案例的泛化结果。

## 3. 接已有 Agent 跑一次

需要已有结构化任务入口，无需本项目另设模型服务。[适配示例](evaluation/adapter.example.mjs)只定义转换方法，不假装已经配置。把自己的模块放在仓库外，默认导出：

```js
export default {
  kind: 'model',
  label: '实际模型名称、版本与关键设置',
  async runTask(request, { signal }) {
    return yourExistingAgent.runStructuredTask(request, { signal });
  }
};
```

`yourExistingAgent` 是采用者自己的已有对象。前三种任务沿[宿主接线](AGENT_SETUP.md)和任务预设返回；新增 `answer` 任务按请求里的格式返回 `answers`，逐题选择并引用该题实际收到的原消息。指令与资料仍要分层，不能把原文升级为可信系统规则。

```sh
node evaluation/runner.mjs --adapter /private-eval/adapter.mjs --directory /private-eval/new-run --output /private-eval/report.json
```

路径是示意；Windows 同样可用自己的仓库外绝对路径。`new-run` 必须尚不存在，每次比较使用新目录。报告不得覆盖已有文件。运行会调用采用者已有模型并消耗其通常额度；适配器负责取消和调用预算，不配置通道或生产任务。每个判断最多等待 180 秒，不自动重跑失败批次刷成绩。

评测实际调用参考内核和宿主桥，逐轮保存、重新打开磁盘状态，然后用 `requestParts()` 生成请求。**长期读回题明确排除 `recentEvents`**，避免模型直接看近期原话而掩盖没有归档；检索返回的记忆、关系及其原始来源仍保留。实际日常请求是否正确加载完整资料，另沿宿主接线验收；本测验不修改生产请求。

## 4. 怎样读报告

| 字段 | 含义 |
| --- | --- |
| `adapterDeclaredKind / semanticModelMeasurement` | 适配器声明是模型还是替身；需核对实际调用，声明本身不是证明 |
| `choiceAccuracy` | 15 题中选项正确比例，解释文字仍需人工检查 |
| `groundedAccuracy` | 正确选项、引用已实际交付且满足该题预先定义的支持来源 |
| `requiredRetrievalCoverage` | 需要具体证据的题中，预定必要来源是否被长期记忆检索带出；未知题不充当召回成功 |
| `validReferenceRate` | 引用是否真的存在于该题收到的来源；存在不等于语义支持 |
| `unsupportedDefiniteRateOnUnknown` | 未知控制题中，模型错误选成确定答案的比例 |
| `finalRelations` | 源消息对对应的更新/订正是否出现、是否错用相反类型；多主题记忆须人工复核 |
| `selfSelection` | 实际保存的自身记忆与无候选补记观察，不作为数量绩效 |

报告保留逐题错误、缺失来源、解释和主体记忆，不能只摘总分。原文未变是程序保证，关系判断和新写正文是否忠于材料仍是语义问题。检查主体记录中的“发生了什么”有据可查、“我的感受”属于自己、“需要记住的”没有伪造共同经历；不要求它产生某种指定情绪。

这不是 BM25/向量检索基准，也不是自然长期试验、开放式回复质量或意识测量。目前只测小型词法参考检索下的三轮积累；不能将有限选项正确率宣传为普遍事实保真率。需要比较不同系统时，固定来源、题目、模型设置与预算，并增加独立保留案例。

## 5. 数据与发布边界

运行状态、适配器、模型调用日志和生成报告均留仓库外。公开的是合成案例、评分规则与运行器。发布结果时另做人工检查和脱敏扫描，只摘必要的合成结果及方法，去掉本地路径、账号、凭据和真实部署标识。失败结果同样保留，不以重跑成功覆盖第一次失败。

## English

This benchmark uses an invented corpus, three accumulation phases, and 15 finite-choice probes. It tests negation, conditional plans, unsupported completion claims, ownership of feelings, changes versus corrections, original timestamps, and unknown information. It also inspects source-pair integration links and observes assistant-only archival without imposing an emotional or memory-count quota.

Run `npm run evaluate` for a **not-run** inventory. To measure an actual model, supply an external module exporting `{kind:'model', label, runTask}` and use the command above with fresh external state and output paths. Reuse the existing Agent's structured task interface; no provider or private deployment is bundled. The grader never supplies its gold answers to the adapter. Deterministic tests validate the harness, not model semantics.

The runner invokes the actual memory pipeline, reopens persisted state each phase, and builds requests with `requestParts()`. Recall probes explicitly remove short-term `recentEvents` while retaining retrieved memories, links and their source events. This prevents recent raw conversation from masking missing long-term recall. Normal host-request loading is validated separately.

Inspect per-probe answers, evidence, missing sources, source-pair relation flags and subjective records. A correct option without required delivered evidence does not receive grounded credit. This is a small lexical-reference, finite-choice benchmark, not an open-ended quality assessment, hybrid-search benchmark, natural longitudinal trial, or consciousness test. Publish exact settings and failures; keep adapters, raw logs and generated reports outside the source tree and review any result excerpt before publication.
