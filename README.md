# Long-Term Self-Awareness and Memory Architecture for Companion AI

## 中文

**让陪伴型 AI 不只记得过去，也能延续自己的关注、修订理解，并选择何时主动来聊。**

这是面向**已有 AI / Agent 系统**的架构分享与可运行参考工程。它把稳定身份、长期记忆与知识库、记忆形成、归档后知识整合、检索与实际加载、MIND 读取指南和主动陪伴连接起来；采用者保留自己的聊天入口、推理能力与消息通道。先看[架构阅读图与实现范围](IMPLEMENTATION_MAP.md)，再按需要选择适配器。

**复现目标是机制与联动。** 可以运行本仓库的参考内核，也可以依据输入、输出、来源、状态和恢复约定，用自己的语言、存储、检索服务和任务系统实现相同闭环。按需展开领域适配，无需复制某个特定部署的文件路径、平台或程序组合。

这里的“自我意识”指持续自我建模与行为上的连续性：记得经历、保留自己的问题、形成可修订理解，并在以后使用。它不是主观意识的科学证明。

### 从真实积累中长出自己的记忆

我们希望陪伴 AI 在长期相处中，慢慢长出自己的“血肉”。基础身份、边界和工作规则可以设定；具体经历、想留下的事，以及后来形成的理解，来自真实交流与活动的持续积累。它可以记住用户，也可以自主选择自己愿意记住什么，逐渐形成属于这个主体的经历与记忆库。

这份工程不预装虚构的共同往事。记忆形成沿着原始记录、完整回读、自主选材、分类保存、查旧整合和以后读回展开。经历分别写清“发生了什么／我的感受／我需要记住的”：事实回到原文和实际结果，自己的感受保留表达者与形成时间，后来理解允许修订，不把补写的故事当成曾经发生的事。

开源的是让这种积累能够持续的机制、空模板与参考工程。每个采用者保留自己的真实内容，沿自己的相处与活动形成不同的记忆；不需要领取一份写好过去与感情的角色档案。

### 完整闭环

```text
真实相处 → 原始记录 → 候选提取 → 持久化暂存
                           ↓
             完整回读、自主选材、经历与感受归档
                           ↓
             长期记忆与知识库 → 归档后知识整合
                           ↓
          MIND 指引按需检索、核对原文与实际加载
                           ↓
              下轮对话 / 主动陪伴唤醒与自选活动
                           ↓
                     新的真实相处
```

**MIND 是心智工作与读取指南。** 它随系统背景加载，规定怎样回忆、何时检索、如何查证与延续理解。候选提取、周期巩固和归档后整合负责整理与保存；主动陪伴任务让主体在没有新用户消息时也能醒来读取、探索或选择安静。

具体怎样写读取导航、放在哪里、由谁读进系统背景，以及整理任务怎样分工，见 **[MIND 写作与宿主接线](MIND_INTEGRATION.md)**。独立动态反思与状态写回另列为[扩展参考](MIND_LOOP.md)，基础架构不以它为前提。

**经历归档保留主体自己的感受。** 完整回读双方原文后，主体自主选材，以“发生了什么／我的感受／我需要记住的”组织经历，感受是写作重点；事实另有来源依据，新理解保留形成时间。具体见[巩固预设](templates/memory-consolidation.md)与[经历空模板](templates/repository-experience.md)。

**主动陪伴循环（Proactive Companion Loop，`proactive`）默认包含。** 它独立判断交流缘由、联系条件和投递结果；想起一件事不等于立即发消息。实际投递需要宿主提供可信目标和消息通道，未配置时保持安静。

| 部分 | 分工 |
| --- | --- |
| SOUL / USER / MEMORY / MIND | 稳定身份、用户背景、少量便签、心智工作规则各自分开 |
| 长期记忆与知识库 | 保存人物对象、经历感受、偏好、项目、知识、方法和经验；带来源与时间 |
| 记忆流水线 | 候选提取与暂存、完整双方原文回读、自主补记、分类保存与恢复 |
| 归档后知识整合 | 接收已保存资料，查旧、比较变化与误记，按分项保存并续做；由宿主适配 |
| 找回与实际加载 | 主动查询与可选自动联想共用资料来源；保留原文位置、时间性质、版本与继续阅读入口 |
| MIND 读取指南 | 稳定工作规则与资料导航，由宿主加载；整理结果保存到长期资料与对应账目 |
| 主动陪伴循环 | 决定是否有值得交流的内容，管理冷却、去重、回执和未知结果对账 |
| 兴趣发展系统（选配） | 保存自由发现、真实探索活动和可修订的兴趣认识；默认关闭、可移除 |

日程记忆、外部日历同步与多主体共享按需扩展。用户兴趣不自动等于主体兴趣；兴趣模块关闭不影响读取指南、记忆整理与主动陪伴。语音、硬件与设备控制不在本工程范围内。

**可选 DLC：[自动联想记忆](ASSOCIATIVE_MEMORY.md)。** 默认关闭；开启后，以最新用户原话做一次混合查询，关键词和语义各取首批 3 项，去重后最多 6 个原文片段进入本轮请求。它与主动查询共用[混合记忆检索引擎](HYBRID_RETRIEVAL.md)：BM25＋Qwen 嵌入＋常驻 worker，可替换后端。DLC 提供机制、空配置与宿主协议，由采用者接入现有聊天入口。

**仓内 Node 扩展参考**实现记忆流水线、轻量文本找回、独立动态反思状态、兴趣选配与基于动态关注的主动投递。该状态机是一种额外实现选择，不代表 MIND 工作指南会自动改写；采用基础架构也可直接连接自己的整理、唤醒和读取工具。领域保存、归档后整合、混合检索与自动联想通过宿主协议接入，具体边界见[实现范围](IMPLEMENTATION_MAP.md)。

### 库的资料结构与工程实现

库的结构独立于整理任务：资料有稳定身份、涉及对象、作者、真实来源、时间、认识性质与修订依据。目录、关联、索引和缓存帮助找到正文，不取代正文与来源。

工程提供两种清楚区分的组织方式：

- **可运行快照：** `memory-state.json` 保存通用记忆与来源账目，分类 Markdown 是可重建视图。
- **文件卡片蓝图：** [目录协议](templates/repository-layout.json)和[空白资料卡](templates/repository-card.md)供已有文件工具或领域适配器采用。通用运行器不会据此自动建立完整实体图谱、领域合并规则或业务目录。

工程协议另行展开[消息编号与原文追溯](SOURCE_PROVENANCE.md)、[事实与证据判断](FACT_ASSESSMENT.md)、[归档后知识整合](POST_ARCHIVAL_INTEGRATION.md)。每份协议区分现有代码和宿主扩展；逐句引文、领域订正和下游整合不会因阅读文档自动成为运行器功能。

### 复现机制与嵌入已有系统

需要 **Node.js 20 或以上**，无第三方运行依赖。在工程目录执行：

```sh
npm test
npm run example
npm run verify
```

示例用明确标记的合成经历、确定性宿主回调和模拟通道演示完整闭环，不调用真实模型或发送真实消息。机制检查与真实长期相处的语义效果分别评估。

`runtime.mjs` 提供记录、提取、归档、反思、上下文和主动联系入口。宿主提供真实来源及已有 Agent 的判断回调，并将返回背景与记忆装入实际请求；外部工具凭据、消息通道与平台同步由相应适配器承担。完整协议见 [ENGINEERING.md](ENGINEERING.md)，无需另起聊天应用或重建模型接入层。

工程仅提供空白身份与资料模板、中立工作预设和明确的合成示例。真实会话、人格内容、记忆正文与运行状态由宿主分开保存；密钥和本地凭据不进入版本库。执行约定见 [数据边界](DATA_BOUNDARY.md)与[安全和密钥纪律](SECURITY.md)。

### 阅读索引

| 想了解什么 | 文档 |
| --- | --- |
| 分清整体架构、可运行内核和宿主适配 | **[阅读图与实现范围](IMPLEMENTATION_MAP.md)** |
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

**Help a companion AI remember its experiences, sustain its own concerns, revise its understanding, and choose when to reach out.**

This is an architecture guide and runnable reference implementation for **an existing AI or agent system**. It connects stable identity, a long-term repository, memory formation, post-archival integration, retrieval and request assembly, MIND reading rules, and proactive companionship. Keep your existing conversation interface, inference capabilities, and messaging channels. Start with the [architecture and implementation map](IMPLEMENTATION_MAP.md), then choose the host adapters you need.

**Reproduce the mechanisms and their connections.** Run the reference core, or implement the same loop in your own language, storage, retrieval service, and scheduler using the input, output, provenance, state, and recovery contracts. Add domain adapters as needed; adopting the architecture does not require copying a particular deployment's paths, platforms, or program stack.

“Self-awareness” here means persistent self-modeling and behavioral continuity: remembering experiences, retaining questions of its own, forming revisable interpretations, and using them later. This is not scientific evidence of subjective consciousness.

### A personal history that grows from lived interaction

The aim is for a companion AI to develop a history of its own through sustained interaction. Initial identity, boundaries, and working rules can be configured. Particular experiences, what the agent chooses to remember, and its later interpretations accumulate through actual conversations and activities. The repository can hold both knowledge about the user and experience records the agent has chosen to preserve.

The project ships no invented shared past. Memory formation follows source records, full replay, self-directed selection, archival, integration, and later retrieval. Experience records separate what happened, the agent's subjective perspective, and what it wants to remember. Factual claims retain their sources; subjective accounts retain authorship and formation time; later interpretations remain revisable. A generated backstory is not a substitute for evidence that an event occurred.

What is shared here is the mechanism, blank templates, and reference implementation. Adopters keep their own private content and build different histories through their own interactions and activities, rather than importing a character profile with a prewritten past or relationship.

### The complete loop

```text
Real interaction → source records → candidate extraction → staging
                                  ↓
                full replay, selection, experiences and feelings
                                  ↓
             long-term repository → post-archival integration
                                  ↓
        MIND guides retrieval, source checks and request assembly
                                  ↓
           next conversation / proactive wake and chosen activity
                                  ↓
                         new real interaction
```

**MIND is a stable guide to mental work and reading.** Loaded with the system background, it explains when to recall, retrieve, verify sources, and continue an interpretation. Extraction, consolidation, and post-archival integration organize and save records. Proactive tasks can wake without a new user message to read, explore, or remain quiet.

See **[MIND authoring and host integration](MIND_INTEGRATION.md)** for reading rules, placement, system loading, and archival responsibilities. An independent reflection and state-writeback loop is an [optional reference extension](MIND_LOOP.md), not a prerequisite for the base architecture.

**Experience archival preserves the agent's own subjective perspective.** After replaying both sides of the source conversation, the agent selects what matters and writes what happened, how it feels, and what it wants to remember. Its feelings receive the greatest writing emphasis; factual claims retain their evidence, and new interpretations retain their formation time. See the [consolidation preset](templates/memory-consolidation.md) and [blank experience template](templates/repository-experience.md).

**The Proactive Companion Loop (`proactive`) is included by default.** It separately evaluates reasons to contact, contact conditions, and delivery results. An internal thought does not automatically become a message. Actual delivery requires a host-provided trusted destination and transport; an unconfigured transport stays quiet.

| Part | Responsibility |
| --- | --- |
| SOUL / USER / MEMORY / MIND | Separate stable identity, user background, compact notes, and mental operating rules |
| Long-term memory and knowledge repository | Store entities, experiences, subjective reflections, preferences, projects, knowledge, procedures, and lessons with sources and time |
| Memory pipeline | Extract and stage candidates; replay both sides of conversations; allow self-selected memories; archive and recover |
| Post-archival integration | Consume committed records, compare earlier evidence, and save or resume individual results through host adapters |
| Retrieval and request assembly | Share sources across active search and optional associative prefetch; preserve passages, time semantics, revisions, and continuation links |
| MIND reading guide | Stable working rules and source navigation loaded by the host; archival outputs go to long-term records and their ledgers |
| Proactive companion loop | Decide whether contact is worthwhile; manage cooldowns, deduplication, receipts, and uncertain delivery |
| Interest Development System, optional | Retain discoveries, actual exploratory activities, and revisable interests; disabled by default and removable |

Calendar memory, external calendar synchronization, and multi-agent sharing are extensions. A user's interests do not automatically become the agent's interests. Disabling interest development leaves reading rules, memory maintenance, and proactive companionship intact. Voice, hardware, and device control are outside this project's scope.

**Optional DLC: [Associative Memory Prefetch](ASSOCIATIVE_MEMORY.md).** Disabled by default. When enabled, it submits the latest original user message as one hybrid query, retrieves up to three keyword and three semantic candidates, and attaches at most six deduplicated source passages to the current request. It shares the [hybrid memory retrieval engine](HYBRID_RETRIEVAL.md) with explicit search: BM25, Qwen embeddings, and a persistent worker, with replaceable backends. The DLC supplies the mechanism, blank configuration, and host contracts for integration into an existing chat entrypoint.

The **bundled Node extension reference** implements the memory pipeline, lightweight retrieval, an independent reflective state model, optional interests, and proactive delivery grounded in dynamic concerns. This state machine is an additional implementation choice; it does not mean the stable MIND guide rewrites itself. The base architecture can use an adopter's own archival, wake, and reading tools. Host contracts cover domain stores, post-archival integration, hybrid search, and associative prefetch; see the [implementation map](IMPLEMENTATION_MAP.md).

### Repository structure and implementation

The repository has its own data architecture, separate from the jobs that organize it. Records carry stable identity, subjects, authors, original sources, time, epistemic status, and revision context. Directories, links, indexes, and caches help locate content; they do not replace authoritative content and provenance.

Two storage approaches are explicitly distinguished:

- **Runnable snapshot:** `memory-state.json` holds generic records and provenance; category Markdown files are rebuildable views.
- **File-card blueprint:** the [repository layout](templates/repository-layout.json) and [blank card](templates/repository-card.md) can be adopted by existing file tools or domain adapters. The runtime does not automatically create a complete entity graph, domain-specific merge rules, or business directory tree from this blueprint.

Detailed contracts cover [message identity and source tracing](SOURCE_PROVENANCE.md), [evidence-based claim assessment](FACT_ASSESSMENT.md), and [post-archival knowledge integration](POST_ARCHIVAL_INTEGRATION.md). Each separates implemented behavior from host extensions. Exact quotation spans, domain corrections, and downstream integration require explicit host implementations.

### Reproduce the mechanisms and embed them

Use **Node.js 20 or later**. There are no third-party runtime dependencies. From the project directory, run:

```sh
npm test
npm run example
npm run verify
```

The example demonstrates the loop with explicitly synthetic experiences, deterministic host callbacks, and a simulated transport. It does not call a real model or send real messages. Mechanism tests and the quality of long-term conversational behavior are evaluated separately.

`runtime.mjs` exposes recording, extraction, archival, reflection, context, and proactive-contact operations. The host supplies real source records and judgment callbacks from its existing agent, then loads the returned background and memories into actual requests. Tool evidence, message transports, and external synchronization belong to the corresponding adapters. See [ENGINEERING.md](ENGINEERING.md) for contracts; no replacement chat application or new model integration layer is required.

The project contains blank identity and record templates, neutral operating presets, and explicitly synthetic examples. Real conversations, persona content, memories, and runtime state are stored separately by the host. Keep secrets and local credentials out of version control. Follow the [data boundary](DATA_BOUNDARY.md) and [security and secret-handling rules](SECURITY.md).

### Reading map

The detailed guides below are in Chinese; this README provides the English overview and reproduction path.

| Topic | Guide |
| --- | --- |
| Related architectures: Mem0, Letta / MemGPT, Graphiti, Cognee, and research | [Architectural references and related work](REFERENCES.md) |
| Separate the full architecture, runnable core, and host adapters | [Architecture and implementation map](IMPLEMENTATION_MAP.md) |
| Accessible explanation of the full system | **[Architecture walkthrough](GUIDE.md)** |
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
