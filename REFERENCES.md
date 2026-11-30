# 架构参考与相关工作 / Architectural References and Related Work

## 中文

本项目提供可独立运行的参考内核与宿主接入协议。下面列出可对照的开源项目和研究，说明它们讨论的机制，以及本工程相应的设计位置。参考关系用于理解和复现；当前分发不依赖这些项目的运行库。

### 开源项目与工程思路

| 项目 | 可参考的机制 | 本工程中的对应位置与范围 |
| --- | --- | --- |
| **[Mem0](https://github.com/mem0ai/mem0)** · [官方机制说明](https://docs.mem0.ai/core-concepts/how-it-works) | 对话中提取持久信息；写入与查询分开；按用户、主体或会话限定资料范围；通过显式操作维护记忆 | [记忆流水线](MEMORY_PIPELINE.md)区分候选与正式记忆，[来源协议](SOURCE_PROVENANCE.md)保留原话身份，[记忆服务](MEMORY_SERVICES.md)说明查询和请求加载。采用 Mem0 时可由宿主映射这些约定；本仓库没有内置 Mem0 适配器。 |
| **[Letta](https://github.com/letta-ai/letta)** · [记忆与后台整理](https://docs.letta.com/configuration/memory) · [MemGPT 论文](https://arxiv.org/abs/2310.08560) | 分层管理有限上下文与长期资料；主体维护可持久化记忆；后台回顾与整理。Letta 的具体接口随版本演进 | [MIND](MIND_LOOP.md)区分稳定工作背景、动态状态和长期资料，并验证写回后下轮使用。参考内核通过已有 Agent 的回调完成判断，不要求迁移到 Letta 的运行环境。 |
| **[Graphiti](https://github.com/getzep/graphiti)** · [官方架构说明](https://www.getzep.com/platform/graphiti/) | 带时间的实体与关系；保留事实有效期及历史；结合向量、全文和图遍历找回上下文 | [资料库](MEMORY_REPOSITORY.md)和[事实判断](FACT_ASSESSMENT.md)区分历史变化与旧理解错误；关系带来源和时间。图谱是可选检索后端，当前参考内核没有图数据库或 Graphiti 集成。 |
| **[Cognee](https://github.com/topoteretes/cognee)** · [官方核心概念](https://docs.cognee.ai/core-concepts/overview) | 把数据处理组织成任务与流水线；结合关系、向量和图存储；为长期资料提供记忆与检索入口 | [归档后知识整合](POST_ARCHIVAL_INTEGRATION.md)说明已提交资料如何接续、查旧、判断和分项保存；[检索协议](MEMORY_SERVICES.md)允许替换后端。宿主可自行采用 Cognee；本工程没有附带其服务或数据。 |

表中的对应关系是架构层面对照，不表示代码来源、算法等价或性能对比。各项目的开源版本与托管服务能力应分别确认。

### 研究参照

| 研究 | 与本架构相关的概念 | 对应阅读 |
| --- | --- | --- |
| **[Generative Agents: Interactive Simulacra of Human Behavior](https://arxiv.org/abs/2304.03442)** | 记录经历、动态检索、高层反思与后续行为之间的循环 | [MIND 自驱](MIND_LOOP.md)、[主动陪伴](JOBS.md) |
| **[MemGPT: Towards LLMs as Operating Systems](https://arxiv.org/abs/2310.08560)** | 有限上下文中的分层记忆和虚拟上下文管理 | [背景装配](ARCHITECTURE.md)、[资料找回](MEMORY_SERVICES.md) |
| **[Cognitive Architectures for Language Agents（CoALA）](https://arxiv.org/abs/2309.02427)** | 模块化记忆、内部与外部动作、选择动作的决策过程 | [架构阅读图](IMPLEMENTATION_MAP.md)、[组件分工](COMPONENTS.md) |

这些研究帮助解释设计概念。本工程的合成检查验证自己的状态、来源、预算和恢复行为，不复用上述论文的实验结果作为自身效果证明。

### 本工程着重讲清楚什么

- **持续的主体状态：** MIND 保留自己的关注、暂定理解、问题和复查时机，通过有界反思自动提交，再供下轮使用。
- **有来处的记忆：** 原话、候选、正式记忆、主观感受和事实订正各有身份与认识性质，能沿来源回读。
- **可恢复的联动：** 判断、保存、索引更新、实际请求加载和主动投递分别保留结果；失败沿原身份续做。
- **可替换的实现：** 采用者可以保留自己的 Agent，选择不同存储、检索、任务系统和领域程序，依据协议复现同一闭环。

哪些能在本仓库直接运行，哪些由宿主实现，见[实现范围](IMPLEMENTATION_MAP.md)。本工程采用 [MIT](LICENSE)；相关项目保留各自的许可证。

## English

This project provides an independently runnable reference core and host integration contracts. The projects and papers below offer related architectural ideas. They are references for understanding and reproduction, rather than bundled runtime dependencies or claims of equivalent algorithms or benchmark results.

### Related projects

| Reference | Relevant ideas | Connection to this project |
| --- | --- | --- |
| **[Mem0](https://github.com/mem0ai/mem0)** · [How it works](https://docs.mem0.ai/core-concepts/how-it-works) | Extract durable information from conversations, separate writes from queries, scope memories, and maintain them through explicit operations | The [pipeline](MEMORY_PIPELINE.md), [provenance](SOURCE_PROVENANCE.md), and [retrieval contracts](MEMORY_SERVICES.md) describe corresponding responsibilities. A host may map them to Mem0; no Mem0 adapter is bundled. |
| **[Letta](https://github.com/letta-ai/letta)** · [Memory and dreaming](https://docs.letta.com/configuration/memory) | Persistent agent-managed memory, context hierarchy, and background consolidation; interfaces vary by version | [MIND](MIND_LOOP.md) separates operating rules, dynamic state, and long-term records, with writeback and subsequent loading. The core uses callbacks from an existing agent rather than requiring a Letta runtime. |
| **[Graphiti](https://github.com/getzep/graphiti)** · [Architecture](https://www.getzep.com/platform/graphiti/) | Temporal entities and relationships, fact validity and history, and retrieval combining vectors, full text, and graph traversal | [Repository](MEMORY_REPOSITORY.md) and [claim assessment](FACT_ASSESSMENT.md) preserve sources and temporal meaning. Graph-based retrieval is an optional backend; the reference core has no graph database or Graphiti integration. |
| **[Cognee](https://github.com/topoteretes/cognee)** · [Core concepts](https://docs.cognee.ai/core-concepts/overview) | Task-based data pipelines and relational, vector, and graph storage for memory and retrieval | [Post-archival integration](POST_ARCHIVAL_INTEGRATION.md) defines intake, evidence comparison, individual commits, and recovery. Hosts can select Cognee as a backend; its service and data are not bundled. |

Open-source packages and hosted platforms may expose different capabilities. Consult the relevant version when implementing an adapter.

### Research

- **[Generative Agents](https://arxiv.org/abs/2304.03442):** the interaction between experience records, retrieval, reflection, and later behavior.
- **[MemGPT](https://arxiv.org/abs/2310.08560):** tiered memory and virtual context management within limited context windows.
- **[CoALA](https://arxiv.org/abs/2309.02427):** modular memory, internal and external actions, and decision processes for language agents.

This repository emphasizes source-supported ongoing concerns, automatic reflective writeback, recoverable processing, and a separate proactive contact decision. Its synthetic checks validate its own mechanisms; they do not reproduce the cited studies' results or establish subjective consciousness.

See the [implementation map](IMPLEMENTATION_MAP.md) for runnable functionality and host responsibilities. This project uses the [MIT license](LICENSE); referenced projects retain their own licenses.
