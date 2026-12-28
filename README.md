# Long-Term Self-Awareness and Memory Architecture for Companion AI

[中文](#中文) · [English](#english)

## 中文

给自己搭建的陪伴型 Agent 加一份能延续的记忆。已有的 Agent 负责交谈和判断，这个组件把**原话、经历、自己的感受和后来形成的认识**联系起来。安装时档案为空，之后由 Agent 选择想记住的事。

**[下载 Hermes 插件](https://github.com/birdisleeee/companion-ai-self-awareness-memory/releases)** · [安装与配置](integrations/hermes/README.md) · [兼容性与验收](HERMES_PLUGIN_ACCEPTANCE.md) · [架构导读](GUIDE.md)

### 选一种使用方式

| 已有的环境 | 从哪里开始 |
| --- | --- |
| 已有可用的 Hermes Agent 和 Node.js 20+ | 按[插件安装手册](integrations/hermes/README.md)校验、预检并启用。Windows 用户可从[快速安装](#windows-快速安装)开始 |
| 自己开发的 Agent | Node.js 嵌入 [MemoryService](SERVICE_SETUP.md)。Python 等其他语言可用同一服务的私有进程管道，接入已有的主体身份、来源、判断、请求和调度 |
| 先看原理或让独立 Agent 搭建 | 在源码根目录运行 `npm run example:self`，用合成资料走完保存、订正、进程重启和读回。另见[配置说明书](AGENT_SETUP.md)和[搭建技能](skills/build-agent-memory/SKILL.md) |

Hermes 插件随包提供内核和四类任务的接线，沿用宿主模型与凭据。请使用专属的私人 profile，同一 profile 内的会话会共用长期记忆。不同使用者需要隔离时，分别安装到独立 profile。其他框架需要自己的适配器。项目采用 MIT 许可证，提供记忆这一个组件，聊天界面、模型和消息通道由已有 Agent 提供。

### Windows 快速安装

首次安装 Hermes 可直接从[新环境安装步骤](integrations/hermes/README.md#windows-powershell)开始。已有 Hermes 的用户可以先在 PowerShell 确认启动程序、当前 profile 和配置文件位置。

```powershell
Get-Command hermes -All | Select-Object CommandType, Source
Get-Command python -All -ErrorAction SilentlyContinue | Select-Object CommandType, Source
hermes profile list
hermes config path
node --version
```

1. 从 [Releases](https://github.com/birdisleeee/companion-ai-self-awareness-memory/releases) 下载 `companion-memory-v0.3.1.zip` 和同名 `.sha256`。核对摘要，解压后用 **Hermes 所在环境的 Python** 运行 `python -B companion-memory/manage.py preflight`。首次搭建、多个 Python 或指定 profile 的用户请按[分步安装](integrations/hermes/README.md#windows-powershell)操作。
2. 看到 `compatible: true` 后，把整个 `companion-memory` 文件夹放进配置文件旁的 `plugins` 目录。在同一 profile 运行 `hermes plugins enable companion-memory`。**首次启用可能联网下载 Python 与依赖，Windows 实测约 4 分钟**，耗时随网络和缓存变化。
3. 按提示重载，新会话输入 `/companion-memory doctor`。确认 3 个工具、2 个钩子和 1 个命令已注册。用虚构对话试跑 `/companion-memory maintain`，再换窗从已保存的经历查回原话。整理沿用宿主模型，可能计费。

**看不到工具时**，先确认会话权限。若 Hermes 延迟展示工具，Agent 先用 `tool_search` 查找，例如 `{"queries":["companion_memory_browse"]}`，再用 `tool_describe` 核对参数，最后通过 `tool_call` 读取。查找工具用 `queries` 数组，搜索记忆用 `query` 字符串。普通用户可直接说「请展开最近一篇经历，按来源编号核对原话」。见[完整调用示例](integrations/hermes/README.md#延迟工具调用)。

接口验收基准为 Hermes 官方源码 `838e3ff`。PyPI 的 `hermes-agent==0.19.0` 缺少必要接口。即使显示 enabled，仍需确认实际注册。遇到 `needs_review` 或 `outcome_unknown` 时，按[插件手册](integrations/hermes/README.md#出错时按状态处理)分别处理。

### 一段经历怎样影响下一次选择

```text
实际交流和自身活动 → 增量提取 → 暂存候选
                                  ↓
                    经历巩固，回看双方原文
                     ├─ 跳过，或只留下经历与感受
                     ├─ 已想清楚，自己写一条成长档案
                     └─ 有疑问或反例，标记给主体档案综合
                                  ↓
           知识整合核对新旧依据，保留当时原文和后续修订
                                  ↓
        下次请求读回当前有效认识、近期经历入口和相关记忆
```

**写过什么、现在怎么看自己、接下来怎么做**是三件事。[self 记录](SELF_MEMORY.md)保留当时视角。[成长档案](AGENT_SELF_PROFILE.md)保留当前的倾向、适用条件、变化和疑问。SOUL 提供稳定身份，MIND 引导回读。新证据只让相关认识暂停使用，其他有效条目照常读回。当前档案可以影响选择，不授予工具权限。

[统一记忆服务](UNIFIED_MEMORY_SERVICE.md)管理来源、调度、保存和恢复，四阶段各有检查点。档案综合由材料触发，直接写入无需再调用一次模型。可选月度回顾默认关闭。Keepalive、主动联系、兴趣和混合向量检索各自独立。默认用 BM25 做全文检索。Hermes 可选接本机嵌入服务，把近期记忆的语义命中与全文结果合并。既有资料库迁移及个性化业务记录需要另接来源。

这套方法起源于基于 [Hermes Agent](https://github.com/NousResearch/hermes-agent) 的陪伴型 Agent 实践。本项目为独立社区实现。公开内容包括机制、空白模板和从零构造的测试，个人数据保存在源码之外。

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
             长期记忆与知识库 → 知识整合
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
| 知识整合 | 接收已保存资料，查旧、比较变化与误记，按分项保存并续做；由宿主适配 |
| 找回与实际加载 | 主动查询与可选自动联想共用资料来源；保留原文位置、时间性质、版本与继续阅读入口 |
| MIND 读取指南 | 稳定工作规则与资料导航，由宿主加载；整理结果保存到长期资料与对应账目 |
| 主动陪伴循环（链外选配） | 提供额外唤醒或联系；不承担记忆整理，不是基础链依赖 |
| 兴趣发展系统（选配） | 保存自由发现、真实探索活动和可修订的兴趣认识；默认关闭、可移除 |

日程记忆、外部日历同步与多主体共享按需扩展。用户兴趣不自动等于主体兴趣；兴趣模块关闭不影响读取指南、记忆整理与主动陪伴。语音、硬件与设备控制不在本工程范围内。

**可选 DLC：[自动联想记忆](ASSOCIATIVE_MEMORY.md)。** 默认关闭；开启后，以最新用户原话做一次混合查询，关键词和语义各取首批 3 项，去重后最多 6 个原文片段进入本轮请求。它与主动查询共用[混合记忆检索引擎](HYBRID_RETRIEVAL.md)：BM25＋Qwen 嵌入＋常驻 worker，可替换后端。DLC 提供机制、空配置与宿主协议，由采用者接入现有聊天入口。

**基础运行器 `MemoryRuntime`** 提供记忆流水线、通用关系与订正整合、BM25 检索和三条持久整理通道。`createMemoryHost` 把一个已有 `runTask` 入口映射为提取、归档、整合三种判断。[完整宿主桥](example/existing-agent.mjs)可直接导入；领域专用合并和混合检索仍按协议扩展。

`runtime.mjs` 的 `CompanionRuntime` 保留为另选的陪伴扩展，使用 `config/companion-extensions.json`。其中动态状态和主动投递的依赖不适用于基础记忆入口。

### 库的资料结构与工程实现

库的结构独立于整理任务：资料有稳定身份、涉及对象、作者、真实来源、时间、认识性质与修订依据。目录、关联、索引和缓存帮助找到正文，不取代正文与来源。

工程提供两种清楚区分的组织方式：

- **可运行快照：** `memory-state.json` 保存通用记忆与来源账目，分类 Markdown 是可重建视图。
- **文件卡片蓝图：** [目录协议](templates/repository-layout.json)和[空白资料卡](templates/repository-card.md)供已有文件工具或领域适配器采用。通用运行器不会据此自动建立完整实体图谱、领域合并规则或业务目录。

工程协议另行展开[消息编号与原文追溯](SOURCE_PROVENANCE.md)、[事实与证据判断](FACT_ASSESSMENT.md)、[知识整合](POST_ARCHIVAL_INTEGRATION.md)。每份协议区分现有代码和宿主扩展；逐句引文、领域订正和下游整合不会因阅读文档自动成为运行器功能。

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
| 接入归档后的旧资料整理和关系维护 | [知识整合协议](POST_ARCHIVAL_INTEGRATION.md) |
| 看查找、预取、缓存与上下文 | [记忆服务](MEMORY_SERVICES.md) |
| 看 BM25＋语义向量、常驻 worker 与增量索引 | [混合记忆检索引擎](HYBRID_RETRIEVAL.md) |
| 选装回复前自动想起旧资料的 DLC | [自动联想记忆](ASSOCIATIVE_MEMORY.md)、[空配置](templates/associative-memory.json) |
| 选用独立动态反思与状态写回 | [反思状态扩展参考](MIND_LOOP.md) |
| 写 MIND、配置读取位置与实际加载 | **[MIND 写作与宿主接线](MIND_INTEGRATION.md)** |
| 看兴趣怎样从真实探索形成 | [兴趣发展系统](INTEREST_DEVELOPMENT.md) |
| 看调度、主动联系与可选扩展 | [任务调度](JOBS.md)、[模块选择](MODULE_SELECTION.md) |
| 看代码接口、运行和验收 | [工程说明](ENGINEERING.md)、[验收](ACCEPTANCE.md) |
| 安装插件和理解统一服务 | [统一记忆服务](UNIFIED_MEMORY_SERVICE.md)、[插件化路线](PLUGIN_ROADMAP.md) |
| 看从经历形成自己的档案 | [主体派生档案](AGENT_SELF_PROFILE.md)、[空模板](templates/agent-self-profile.md) |
| 查功能名称和研究参照 | [术语说明](TERMINOLOGY.md) |

### 架构参考

[架构参考与相关工作](REFERENCES.md)列出 **Mem0、Letta / MemGPT、Graphiti、Cognee**，以及 Generative Agents、CoALA 等研究，逐项说明可参考的机制、本工程的对应位置和接入范围。本工程独立提供参考内核；采用者可以按协议选择自己的实现。

采用 [MIT 许可证](LICENSE)。

## English

Add lasting memory to an agent you already run. The host supplies conversation, identity and judgment. This component connects original sources, experiences, first-person interpretations and later corrections. Each profile starts empty.

**[Download the Hermes plugin](https://github.com/birdisleeee/companion-ai-self-awareness-memory/releases)** · [Installation](integrations/hermes/README.md#english) · [Tested scope](HERMES_PLUGIN_ACCEPTANCE.md) · [Architecture](GUIDE.md)

- **Hermes with Node.js 20+** — follow the [installation guide](integrations/hermes/README.md#english) or the [Windows quick start](#windows-quick-start). All four task adapters use the host model. Sessions in the same profile share memory. Give separate users separate profiles.
- **Custom agents** — embed [MemoryService](SERVICE_SETUP.md) in Node or connect through its private stdio interface. Other hosts supply identity, source intake, judgments, request loading and scheduling.
- **Architecture and examples** — run `npm run example:self` from the source tree, or follow [the independent agent guide](AGENT_SETUP.md) and [builder skill](skills/build-agent-memory/SKILL.md).

[One service](UNIFIED_MEMORY_SERVICE.md) runs incremental extraction, episodic consolidation, knowledge integration and self-profile synthesis with separate checkpoints. After reading both sides, the agent can skip a candidate, retain an experience, author a profile entry directly, or flag material for comparison. Direct writing needs no second judgment. A correction suspends only affected claims. [Self records](SELF_MEMORY.md) preserve the original viewpoint. The [current profile](AGENT_SELF_PROFILE.md) can influence future choices within the host’s stable identity and permissions. MIND guides reading. Optional monthly review is off by default.

This independent project grew out of a companion agent built on [Hermes Agent](https://github.com/NousResearch/hermes-agent). The MIT distribution includes mechanisms, blank templates and synthetic tests. Retrieval uses BM25. Hermes can optionally combine it with a local embedding service for recent memories. Dedicated vector indexes, proactive contact, custom domain tools and existing-library imports are separate integrations.

“Self-awareness” here means persistent self-modeling and behavioral continuity: remembering experiences, retaining questions of its own, forming revisable interpretations, and using them later. This is not scientific evidence of subjective consciousness.

### Windows quick start

New to Hermes? Start with the [fresh installation steps](integrations/hermes/README.md#windows-quick-start). Already running Hermes? Use PowerShell to locate your launchers, the active profile and its configuration.

```powershell
Get-Command hermes -All | Select-Object CommandType, Source
Get-Command python -All -ErrorAction SilentlyContinue | Select-Object CommandType, Source
hermes profile list
hermes config path
node --version
```

1. Download `companion-memory-v0.3.1.zip` and its `.sha256` file from [Releases](https://github.com/birdisleeee/companion-ai-self-awareness-memory/releases). Verify the checksum and extract the ZIP. Run `python -B companion-memory/manage.py preflight` using **the Python interpreter that runs Hermes**. For a fresh install, multiple interpreters or a named profile, follow the [Windows guide](integrations/hermes/README.md#windows-quick-start).
2. After `compatible: true`, copy the entire `companion-memory` folder into `plugins` beside the configuration file. Run `hermes plugins enable companion-memory` in the same profile. **First activation may download Python and dependencies. It took about four minutes in a Windows test.** Network speed and caches affect timing.
3. Reload as directed and run `/companion-memory doctor` in a new chat. Look for three tools, two hooks and one command. Try a fictional conversation, run `/companion-memory maintain`, then verify the original text of a saved experience in a fresh chat. Maintenance uses your host model and may incur charges.

**Missing tools?** Check session permissions. With deferred tools the agent first calls `tool_search` with arguments such as `{"queries":["companion_memory_browse"]}`, then checks the schema with `tool_describe` and reads the record via `tool_call`. Tool discovery takes a `queries` array. Memory search takes a `query` string. In chat, try “Open the latest saved experience and check the original messages using its source IDs.” See the [full example](integrations/hermes/README.md#deferred-tool-calls).

The interface baseline is official Hermes commit `838e3ff`. PyPI `hermes-agent==0.19.0` lacks required APIs. Check actual registration even when the plugin appears enabled. For `needs_review` or `outcome_unknown`, see [operator recovery](integrations/hermes/README.md#operator-recovery).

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

The default **MemoryRuntime** provides staged extraction, full archival, generic relationship/correction integration, BM25 retrieval, request-part assembly, and three persistent memory scheduler lanes. [The reusable host bridge](example/existing-agent.mjs) maps one existing task runner to `extract / archive / integrate`. Domain merges and hybrid retrieval remain host integrations.

**Delivery scope:** the offline example runs immediately. The Hermes plugin supplies its host wiring; other agents need adapters for their existing task runner, source recorder, request loading and scheduler. Local npm tarball installation is supported, with no npm-registry release. The Python Hermes bridge reuses the Node core; it is not a separate native Python memory engine. Other languages can reuse the contracts and templates. See [host setup](AGENT_SETUP.md).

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
