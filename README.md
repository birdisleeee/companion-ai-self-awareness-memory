# Long-Term Self-Awareness and Memory Architecture for Companion AI

## 中文

**让陪伴型 AI 不只记得过去，也能延续自己的关注、修订理解，并在以后的真实交流中再次使用。**

> **这是陪伴型 Agent 的一块长期记忆拼图，不是一整套开箱即用的 Agent 架构。**
>
> 适合想自己设计、搭建 Agent 的人，也适合给已有 Agent 增加记忆能力。你可以借鉴机制、按自己的方式实现，或复用参考代码；完整 Agent 的交互入口、模型调用、工具执行、产品界面与部署，由你自行选择和组合。

本仓库分享的是**可独立采用的长期记忆架构与可运行参考工程**。它把稳定身份背景、长期记忆与知识库、记忆形成、归档后知识整合、检索与实际加载、MIND 读取指南连接起来；采用者自行搭建或沿用自己的 Agent 系统。想自己实现这块记忆能力，可先读[架构导读](GUIDE.md)；准备接入参考代码的开发者或独立 Agent，从**[配置与接线说明](AGENT_SETUP.md)**开始。默认入口是 **`MemoryRuntime`（`memory-runtime.mjs`）**，基础记忆运行器不需要消息通道或此前对话背景。

**架构来源：** 这套记忆方案最初在基于 [Hermes Agent](https://github.com/NousResearch/hermes-agent) 的陪伴型 Agent 系统中设计和实践。公开版从这项实践中提炼机制、空模板与独立参考工程；它是在 Hermes Agent 上搭建的记忆方案，不是以 Hermes Agent 官方内置功能的名义发布。

**不在 Hermes Agent 上也能采用。** 本仓库的 Node.js 参考内核不依赖 Hermes 运行库。其他宿主接好双方原始消息的编号、角色与时间、结构化任务判断、记忆的实际上下文加载和持久调度，就可以按同一协议接入记忆闭环。Node.js 宿主可嵌入参考内核；其他语言可按协议实现，或自行桥接 Node 内核。跨框架复用需要适配这些接口，不表示所有框架都已有即插即用的适配器。

**复现目标是机制与联动。** 可以运行本仓库的参考内核，也可以依据输入、输出、来源、状态和恢复约定，用自己的语言、存储、检索服务和任务系统实现相同闭环。按需展开领域适配，无需复制某个特定部署的文件路径、平台或程序组合。

**先明确交付范围：** 下载即可运行离线机制示例；接到已有 Agent 需要映射其 `runTask`、消息记录、请求加载和调度。支持本地打包安装，未发布 npm 注册表包；其他语言可复用协议和模板，未提供原生 Python 实现。详见[分发与接线](AGENT_SETUP.md#分发与语言选择)。

**效果单独验证：** [语义评测](EVALUATION.md)提供三轮合成来源、15 题标准答案、实际模型适配入口及逐题证据评分；另有[实际模型测验记录](EVALUATION_RESULTS.md)。`npm run evaluate` 无适配器时只报告 `not_run`；程序测试通过不等于真实模型的理解已通过，也不构成优于其他架构的结论。

这里的“自我意识”指持续自我建模与行为上的连续性：记得经历、保留自己的问题、形成可修订理解，并在以后使用。它不是主观意识的科学证明。

### 从真实积累中长出自己的记忆

我们希望陪伴 AI 在长期相处中，慢慢长出自己的“血肉”。基础身份、边界和工作规则可以设定；具体经历、想留下的事，以及后来形成的理解，来自真实交流与活动的持续积累。它可以记住用户，也可以自主选择自己愿意记住什么，逐渐形成属于这个主体的经历与记忆库。

这份工程不预装虚构的共同往事。记忆形成沿着原始记录、完整回读、自主选材、分类保存、查旧整合和以后读回展开。经历分别写清“发生了什么／我的感受／我需要记住的”：事实回到原文和实际结果，自己的感受保留表达者与形成时间，后来理解允许修订，不把补写的故事当成曾经发生的事。

开源的是让这种积累能够持续的机制、空模板与参考工程。每个采用者保留自己的真实内容，沿自己的相处与活动形成不同的记忆；不需要领取一份写好过去与感情的角色档案。

### 长期记忆的完整闭环

```text
真实相处 → 原始记录 → 候选提取 → 持久化暂存
                           ↓
             完整回读、自主选材、经历与感受归档
                           ↓
             长期记忆与知识库 → 归档后知识整合
                           ↓
          MIND 指引按需检索、核对原文与实际加载
                           ↓
              下一轮真实交互中的检索、理解与回应
                           ↓
                     新的真实相处
```

**MIND 是心智工作与读取指南。** 它随系统背景加载，规定怎样回忆、何时检索、如何查证与延续理解。候选提取、周期巩固和归档后整合负责整理与保存。

具体怎样写读取导航、放在哪里、由谁读进系统背景，以及整理任务怎样分工，见 **[MIND 写作与宿主接线](MIND_INTEGRATION.md)**。独立动态反思与状态写回另列为[扩展参考](MIND_LOOP.md)，基础架构不以它为前提。

**经历归档保留主体自己的感受。** 完整回读双方原文后，主体自主选材，以“发生了什么／我的感受／我需要记住的”组织经历，感受是写作重点；事实另有来源依据，新理解保留形成时间。具体见[巩固预设](templates/memory-consolidation.md)与[经历空模板](templates/repository-experience.md)。

**Keepalive 位于记忆链之外，按需接入。** 基础记忆版不要求主动唤醒、动态反思或消息投递，不创建 `mind/ / proactive/ / interests/` 运行目录。外部唤醒层可以使用同一记忆读取与记录接口。

| 部分 | 分工 |
| --- | --- |
| SOUL / USER / MEMORY / MIND | 稳定身份、用户背景、少量便签、心智工作规则各自分开 |
| 长期记忆与知识库 | 保存人物对象、经历感受、偏好、项目、知识、方法和经验；带来源与时间 |
| 记忆流水线 | 候选提取与暂存、完整双方原文回读、自主补记、分类保存与恢复 |
| 归档后知识整合 | 接收已保存资料，查旧、比较变化与误记，按分项保存并续做；由宿主适配 |
| 找回与实际加载 | 主动查询与可选自动联想共用资料来源；保留原文位置、时间性质、版本与继续阅读入口 |
| MIND 读取指南 | 稳定工作规则与资料导航，由宿主加载；整理结果保存到长期资料与对应账目 |
| 主动陪伴循环（链外选配） | 提供额外唤醒或联系；不承担记忆整理，不是基础链依赖 |
| 兴趣发展系统（选配） | 保存自由发现、真实探索活动和可修订的兴趣认识；默认关闭、可移除 |

日程记忆、外部日历同步与多主体共享按需扩展。用户兴趣不自动等于主体兴趣；兴趣模块关闭不影响读取指南、记忆整理与主动陪伴。语音、硬件与设备控制不在本工程范围内。

**可选 DLC：[自动联想记忆](ASSOCIATIVE_MEMORY.md)。** 默认关闭；开启后，以最新用户原话做一次混合查询，关键词和语义各取首批 3 项，去重后最多 6 个原文片段进入本轮请求。它与主动查询共用[混合记忆检索引擎](HYBRID_RETRIEVAL.md)：BM25＋Qwen 嵌入＋常驻 worker，可替换后端。DLC 提供机制、空配置与宿主协议，由采用者接入现有聊天入口。

**基础运行器 `MemoryRuntime`** 提供记忆流水线、通用关系与订正整合、轻量词法检索和三条持久整理通道。`createMemoryHost` 把一个已有 `runTask` 入口映射为提取、归档、整合三种判断。[完整宿主桥](example/existing-agent.mjs)可直接导入；领域专用合并和混合检索仍按协议扩展。

`runtime.mjs` 的 `CompanionRuntime` 保留为另选的陪伴扩展，使用 `config/companion-extensions.json`。其中动态状态和主动投递的依赖不适用于基础记忆入口。

### 库的资料结构与工程实现

库的结构独立于整理任务：资料有稳定身份、涉及对象、作者、真实来源、时间、认识性质与修订依据。目录、关联、索引和缓存帮助找到正文，不取代正文与来源。

工程提供两种清楚区分的组织方式：

- **可运行快照：** `memory-state.json` 保存通用记忆与来源账目，分类 Markdown 是可重建视图。
- **文件卡片蓝图：** [目录协议](templates/repository-layout.json)和[空白资料卡](templates/repository-card.md)供已有文件工具或领域适配器采用。通用运行器不会据此自动建立完整实体图谱、领域合并规则或业务目录。

工程协议另行展开[消息编号与原文追溯](SOURCE_PROVENANCE.md)、[事实与证据判断](FACT_ASSESSMENT.md)、[归档后知识整合](POST_ARCHIVAL_INTEGRATION.md)。每份协议区分现有代码和宿主扩展；逐句引文、领域订正和下游整合不会因阅读文档自动成为运行器功能。

### 自行实现或接入记忆模块

需要 **Node.js 20 或以上**，无第三方运行依赖。在工程目录执行：

```sh
npm test
npm run example
npm run verify
```

默认示例从零使用明确标记的合成经历，完成自主归档、后来订正、整合、重启、原文读回、请求实际装配及三通道调度；不调用模型或消息通道。预期输出 `memoryOnly: true`、`ownExperience: true`、`correctionLoadedAfterRestart: true`。扩展示例另运行 `npm run example:extensions`。程序与真实语义效果分别验收。

`memory-runtime.mjs` 提供 `recordEvent / extractOnce / archiveOnce / integrateOnce / context / requestParts`；`MemoryScheduler` 只调度提取、归档、整合。宿主用已有 Agent 判断并实际加载返回资料，无需 `reflect / compose / deliver / lookupDelivery / target`。接线、事件格式和恢复见[Agent 配置说明](AGENT_SETUP.md)。

工程仅提供空白身份与资料模板、中立工作预设和明确的合成示例。真实会话、人格内容、记忆正文与运行状态由宿主分开保存；密钥和本地凭据不进入版本库。执行约定见 [数据边界](DATA_BOUNDARY.md)与[安全和密钥纪律](SECURITY.md)。

### 可复用搭建 Skill

附带 **[build-agent-memory](skills/build-agent-memory/SKILL.md)**，把架构设计、现有 Agent 接线、来源与事实判断、独立复现、脱敏打包和版本发布整理成可复用流程。它不含私人记忆、角色内容、运行路径或凭据，也不默认接入 Keepalive 或动态反思。

按你的 Agent 的技能安装约定导入整个 `skills/build-agent-memory/` 目录，保留其中的 `references/`、UI 元数据和 MIT 许可证。支持命名 skill 调用的环境可用：`$build-agent-memory 为我的已有 Agent 搭建或审查长期记忆架构。` 只配置本参考工程时，直接读 [AGENT_SETUP](AGENT_SETUP.md) 即可。

### 阅读索引

独立 Agent 先读 **[配置与接线说明](AGENT_SETUP.md)**，实际可导入的桥接代码见[existing-agent.mjs](example/existing-agent.mjs)。

| 想了解什么 | 文档 |
| --- | --- |
| 分清记忆架构、可运行内核和宿主适配 | **[阅读图与实现范围](IMPLEMENTATION_MAP.md)** |
| 先用通俗解释看懂全部机制 | **[架构导读](GUIDE.md)** |
| 看总图、接口分层与组件职责 | [架构](ARCHITECTURE.md)、[组件索引](COMPONENTS.md) |
| 看库本身的目录、资料单元和关系 | **[长期记忆与知识库](MEMORY_REPOSITORY.md)** |
| 看提取、暂存、回读和入库 | [记忆流水线](MEMORY_PIPELINE.md) |
| 看每条消息的编号、原文和精确引用 | [消息与来源协议](SOURCE_PROVENANCE.md) |
| 看事实怎样判定，矛盾和订正怎样处理 | [事实判断协议](FACT_ASSESSMENT.md) |
| 接入归档后的旧资料整理和关系维护 | [归档后知识整合协议](POST_ARCHIVAL_INTEGRATION.md) |
| 看查找、预取、缓存与上下文 | [记忆服务](MEMORY_SERVICES.md) |
| 看 BM25＋语义向量、常驻 worker 与增量索引 | [混合记忆检索引擎](HYBRID_RETRIEVAL.md) |
| 选装回复前自动想起旧资料的 DLC | [自动联想记忆](ASSOCIATIVE_MEMORY.md)、[空配置](templates/associative-memory.json) |
| 选用独立动态反思与状态写回 | [反思状态扩展参考](MIND_LOOP.md) |
| 写 MIND、配置读取位置与实际加载 | **[MIND 写作与宿主接线](MIND_INTEGRATION.md)** |
| 看兴趣怎样从真实探索形成 | [兴趣发展系统](INTEREST_DEVELOPMENT.md) |
| 看调度、主动联系与可选扩展 | [任务调度](JOBS.md)、[模块选择](MODULE_SELECTION.md) |
| 看代码接口、运行和验收 | [工程说明](ENGINEERING.md)、[验收](ACCEPTANCE.md) |
| 查功能名称和研究参照 | [术语说明](TERMINOLOGY.md) |

### 架构参考

[架构参考与相关工作](REFERENCES.md)列出 **Mem0、Letta / MemGPT、Graphiti、Cognee**，以及 Generative Agents、CoALA 等研究，逐项说明可参考的机制、本工程的对应位置和接入范围。本工程独立提供参考内核；采用者可以按协议选择自己的实现。

采用 [MIT 许可证](LICENSE)。

## English

**Help a companion AI remember its experiences, sustain its own concerns, revise its understanding, and use those memories in later interactions.**

> **This is one piece of a companion agent: a reusable long-term memory architecture, not an entire agent framework that runs out of the box.**
>
> It is for people designing and building their own agent, as well as those adding memory to an existing one. Adopt the mechanisms, implement them your way, or reuse the reference code. Choose and assemble the complete agent's interaction interface, model calls, tool execution, product UI, and deployment yourself.

This repository shares **a memory architecture and runnable reference implementation that you can adopt independently**. It connects stable identity background, a long-term repository, memory formation, post-archival integration, retrieval and request assembly, and MIND reading rules. Use it within an agent system you build yourself or already have. For your own implementation, start with the [architecture walkthrough](GUIDE.md); developers or independent agents embedding the reference code should start with [AGENT_SETUP](AGENT_SETUP.md). The default entrypoint is **MemoryRuntime in memory-runtime.mjs**; the memory-only runtime needs no messaging transport or prior conversation context.

**Origin:** this memory architecture was originally designed and used in a companion agent system built on [Hermes Agent](https://github.com/NousResearch/hermes-agent). The public project extracts reusable mechanisms, blank templates, and an independent reference implementation from that work. It shares a design built on Hermes Agent, rather than presenting it as an official built-in Hermes feature.

**Hermes Agent is not required.** The Node.js reference core has no Hermes runtime dependency. Other hosts can implement the same contracts for original messages with stable IDs, roles and timestamps, structured task judgments, actual memory loading into requests, and durable scheduling. A Node.js host can embed the core; other languages can implement the contracts or provide their own bridge to Node. Portability requires these integration points to be adapted; it does not mean every framework already has a ready-made adapter.

**Reproduce the mechanisms and their connections.** Run the reference core, or implement the same loop in your own language, storage, retrieval service, and scheduler using the input, output, provenance, state, and recovery contracts. Add domain adapters as needed; adopting the architecture does not require copying a particular deployment's paths, platforms, or program stack.

“Self-awareness” here means persistent self-modeling and behavioral continuity: remembering experiences, retaining questions of its own, forming revisable interpretations, and using them later. This is not scientific evidence of subjective consciousness.

### A personal history that grows from lived interaction

The aim is for a companion AI to develop a history of its own through sustained interaction. Initial identity, boundaries, and working rules can be configured. Particular experiences, what the agent chooses to remember, and its later interpretations accumulate through actual conversations and activities. The repository can hold both knowledge about the user and experience records the agent has chosen to preserve.

The project ships no invented shared past. Memory formation follows source records, full replay, self-directed selection, archival, integration, and later retrieval. Experience records separate what happened, the agent's subjective perspective, and what it wants to remember. Factual claims retain their sources; subjective accounts retain authorship and formation time; later interpretations remain revisable. A generated backstory is not a substitute for evidence that an event occurred.

What is shared here is the mechanism, blank templates, and reference implementation. Adopters keep their own private content and build different histories through their own interactions and activities, rather than importing a character profile with a prewritten past or relationship.

### The complete memory loop

```text
Real interaction → source records → candidate extraction → staging
                                  ↓
                full replay, selection, experiences and feelings
                                  ↓
             long-term repository → post-archival integration
                                  ↓
        MIND guides retrieval, source checks and request assembly
                                  ↓
           actual retrieval and use in the next interaction
                                  ↓
                         new real interaction
```

**MIND is a stable guide to mental work and reading.** Loaded with the system background, it explains when to recall, retrieve, verify sources, and continue an interpretation. Extraction, consolidation, and post-archival integration organize and save records.

See **[MIND authoring and host integration](MIND_INTEGRATION.md)** for reading rules, placement, system loading, and archival responsibilities. An independent reflection and state-writeback loop is an [optional reference extension](MIND_LOOP.md), not a prerequisite for the base architecture.

**Experience archival preserves the agent's own subjective perspective.** After replaying both sides of the source conversation, the agent selects what matters and writes what happened, how it feels, and what it wants to remember. Its feelings receive the greatest writing emphasis; factual claims retain their evidence, and new interpretations retain their formation time. See the [consolidation preset](templates/memory-consolidation.md) and [blank experience template](templates/repository-experience.md).

**Keepalive is an optional layer outside the memory chain.** The memory-only runtime needs neither wake, reflective state nor messaging callbacks, and creates no `mind/`, `proactive/` or `interests/` state. External wake tasks can use the same memory interfaces.

| Part | Responsibility |
| --- | --- |
| SOUL / USER / MEMORY / MIND | Separate stable identity, user background, compact notes, and mental operating rules |
| Long-term memory and knowledge repository | Store entities, experiences, subjective reflections, preferences, projects, knowledge, procedures, and lessons with sources and time |
| Memory pipeline | Extract and stage candidates; replay both sides of conversations; allow self-selected memories; archive and recover |
| Post-archival integration | Consume committed records, compare earlier evidence, and save or resume individual results through host adapters |
| Retrieval and request assembly | Share sources across active search and optional associative prefetch; preserve passages, time semantics, revisions, and continuation links |
| MIND reading guide | Stable working rules and source navigation loaded by the host; archival outputs go to long-term records and their ledgers |
| Optional proactive layer | External wake and contact decisions; not required for memory maintenance |
| Interest Development System, optional | Retain discoveries, actual exploratory activities, and revisable interests; disabled by default and removable |

Calendar memory, external calendar synchronization, and multi-agent sharing are extensions. A user's interests do not automatically become the agent's interests. Disabling interest development leaves reading rules, memory maintenance, and proactive companionship intact. Voice, hardware, and device control are outside this project's scope.

**Optional DLC: [Associative Memory Prefetch](ASSOCIATIVE_MEMORY.md).** Disabled by default. When enabled, it submits the latest original user message as one hybrid query, retrieves up to three keyword and three semantic candidates, and attaches at most six deduplicated source passages to the current request. It shares the [hybrid memory retrieval engine](HYBRID_RETRIEVAL.md) with explicit search: BM25, Qwen embeddings, and a persistent worker, with replaceable backends. The DLC supplies the mechanism, blank configuration, and host contracts for integration into an existing chat entrypoint.

The default **MemoryRuntime** provides staged extraction, full archival, generic relationship/correction integration, lexical retrieval, request-part assembly, and three persistent memory scheduler lanes. [The reusable host bridge](example/existing-agent.mjs) maps one existing task runner to `extract / archive / integrate`. Domain merges and hybrid retrieval remain host integrations.

**Delivery scope:** the offline example runs immediately. Integration requires the existing Agent's task runner, source recorder, actual request loading and scheduler. Local npm tarball installation is supported; there is no npm-registry release or native Python implementation. Other languages can reuse the contracts and templates. See [host setup](AGENT_SETUP.md).

**Measure semantics separately:** [the evaluation guide](EVALUATION.md) supplies three synthetic phases, 15 gold-answer probes, a real-model adapter interface and evidence-aware scoring; see the [recorded model measurement](EVALUATION_RESULTS.md) for methods and limits. `npm run evaluate` without an adapter reports `not_run`. Passing deterministic tests does not establish model understanding or superiority over other architectures.

`CompanionRuntime` in `runtime.mjs` is a separate optional companion reference configured by `config/companion-extensions.json`. Its reflective-state and delivery dependencies do not apply to the memory-only entrypoint.

### Repository structure and implementation

The repository has its own data architecture, separate from the jobs that organize it. Records carry stable identity, subjects, authors, original sources, time, epistemic status, and revision context. Directories, links, indexes, and caches help locate content; they do not replace authoritative content and provenance.

Two storage approaches are explicitly distinguished:

- **Runnable snapshot:** `memory-state.json` holds generic records and provenance; category Markdown files are rebuildable views.
- **File-card blueprint:** the [repository layout](templates/repository-layout.json) and [blank card](templates/repository-card.md) can be adopted by existing file tools or domain adapters. The runtime does not automatically create a complete entity graph, domain-specific merge rules, or business directory tree from this blueprint.

Detailed contracts cover [message identity and source tracing](SOURCE_PROVENANCE.md), [evidence-based claim assessment](FACT_ASSESSMENT.md), and [post-archival knowledge integration](POST_ARCHIVAL_INTEGRATION.md). The core implements generic integration links and correction notes. Exact quotation spans, specialized domain merges, and external file updates require explicit host adapters.

### Build your own implementation or embed the memory module

Use **Node.js 20 or later**. There are no third-party runtime dependencies. From the project directory, run:

```sh
npm test
npm run example
npm run verify
```

The default example covers self-selected experience, a later correction, integration, restart, source retrieval, actual consumption by a simulated existing Agent, and three durable memory lanes. Expected output includes `memoryOnly: true`, `ownExperience: true`, and `correctionLoadedAfterRestart: true`. It calls no model or message transport. The separate companion extension example is `npm run example:extensions`. Program behavior and real semantic quality are evaluated separately.

`memory-runtime.mjs` exposes `recordEvent / extractOnce / archiveOnce / integrateOnce / context / requestParts`. `MemoryScheduler` schedules only extraction, archival, and integration. The host supplies source records and one existing task runner, then actually loads the returned instructions and data. No `reflect / compose / deliver / lookupDelivery / target` is required. See [AGENT_SETUP](AGENT_SETUP.md) for the complete reusable bridge; keep the existing chat and model integration.

The project contains blank identity and record templates, neutral operating presets, and explicitly synthetic examples. Real conversations, persona content, memories, and runtime state are stored separately by the host. Keep secrets and local credentials out of version control. Follow the [data boundary](DATA_BOUNDARY.md) and [security and secret-handling rules](SECURITY.md).

### Reusable builder skill

**[build-agent-memory](skills/build-agent-memory/SKILL.md)** distills architecture design, existing-Agent integration, provenance, reproducibility, sanitized packaging, and version publication into a reusable workflow. It includes no private memories, persona text, deployment paths, or credentials. Keepalive and reflective state remain optional.

Import the complete `skills/build-agent-memory/` directory using your Agent's skill installation convention, retaining its references, UI metadata, and MIT license. Where named skill invocation is supported, use `$build-agent-memory` to build or audit an existing Agent's memory architecture. Use [AGENT_SETUP](AGENT_SETUP.md) when you only need to configure this reference implementation.

### Reading map

Start with **[Agent setup](AGENT_SETUP.md)** and the [actual host bridge](example/existing-agent.mjs).

The detailed guides below are in Chinese; this README provides the English overview and reproduction path.

| Topic | Guide |
| --- | --- |
| Related architectures: Mem0, Letta / MemGPT, Graphiti, Cognee, and research | [Architectural references and related work](REFERENCES.md) |
| Separate the memory architecture, runnable core, and host adapters | [Architecture and implementation map](IMPLEMENTATION_MAP.md) |
| Accessible explanation of the memory mechanisms | **[Architecture walkthrough](GUIDE.md)** |
| Overall architecture, interfaces, and components | [Architecture](ARCHITECTURE.md), [components](COMPONENTS.md) |
| Repository layout, record units, and relations | **[Memory and knowledge repository](MEMORY_REPOSITORY.md)** |
| Extraction, staging, replay, and archival | [Memory pipeline](MEMORY_PIPELINE.md) |
| Message identity, original text, and exact citations | [Source provenance](SOURCE_PROVENANCE.md) |
| Evidence, conflicting claims, and corrections | [Claim assessment](FACT_ASSESSMENT.md) |
| Connecting downstream record and relation maintenance | [Post-archival integration](POST_ARCHIVAL_INTEGRATION.md) |
| Retrieval, prefetch, caches, and context | [Memory services](MEMORY_SERVICES.md) |
| BM25, semantic vectors, a persistent worker, and incremental indexes | [Hybrid memory retrieval engine](HYBRID_RETRIEVAL.md) |
| Optional pre-response memory association DLC | [Associative Memory Prefetch](ASSOCIATIVE_MEMORY.md), [blank configuration](templates/associative-memory.json) |
| Optional independent reflection and state writeback | [Reflective state extension](MIND_LOOP.md) |
| Authoring MIND, file placement, and actual request loading | **[MIND authoring and host integration](MIND_INTEGRATION.md)** |
| Interests grounded in real exploratory activity | [Interest development](INTEREST_DEVELOPMENT.md) |
| Scheduling, proactive contact, and extensions | [Jobs](JOBS.md), [module selection](MODULE_SELECTION.md) |
| Code contracts, execution, and acceptance | [Engineering](ENGINEERING.md), [acceptance](ACCEPTANCE.md) |
| Terminology and research references | [Terminology](TERMINOLOGY.md) |

Licensed under [MIT](LICENSE).

小彩蛋 / Optional independent project: [个人阅读 · Personal Reading Archive](extras/personal-reading/README.md).
