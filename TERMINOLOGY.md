# 统一术语与概念依据

`MIND.md` 指稳定的心智工作与读取指南；“动态反思状态”是额外参考设计的独立状态，不与指南文件等同。提取、巩固与归档后整合负责整理和保存，主动陪伴负责唤醒及联系判断。

模块按职责命名，运行时间、平台和具体脚本名属于实现配置。中文名称便于阅读，英文名称便于工程交流；职责名称不代表学界规定了唯一标准模块。

## 1. 记录到归档

| 名称 | 英文 | 做什么 |
| --- | --- | --- |
| 原始会话记录 | Source Conversation Log | 保存双方原话、角色、时间和来源 |
| 增量提取 | Incremental Extraction | 对新增记录提出值得回看的线索 |
| 批次与检查点管理 | Batch and Checkpoint Management | 固定范围、分页、提交和恢复 |
| 持久化记忆暂存区 | Durable Memory Staging Area | 保留候选和处理状态 |
| 原文回读与证据准备 | Source Replay and Evidence Preparation | 提供完整双方交流与相关来源 |
| 经历巩固 | Episodic Consolidation | 结合原文、候选和旧资料理解、归档、自主补记 |
| 领域记忆归档 | Domain Memory Archival | 按业务职责保存记忆 |
| 来源与提交凭据 | Provenance and Commit Receipts | 说明来自哪里、实际保存了什么 |
| 持久化完整性与并发控制 | Persistence Integrity and Concurrency Control | 原子保存、锁、版本与恢复 |
| 知识整合 | Post-archival Knowledge Integration | 跨记录关联、卡片补记与导航 |
| 主体档案综合 | Self-profile Synthesis | 跨经历形成带依据、可修订且按主体隔离的认识 |

## 2. 找回与使用

| 名称 | 英文 | 做什么 |
| --- | --- | --- |
| 长期记忆与知识库 | Long-term Memory and Knowledge Repository | 持久保存经历、对象资料、知识与方法，并保留身份、关系、时间和来源 |
| 近期消息线索 | Recent-message Cues | 为查询准备短提示 |
| 时序线索预取 | Temporal Context Prefetch | 提前准备当日或近期材料 |
| 词项权重检索 | Term-weighted Retrieval | 按词项匹配与权重定位资料 |
| 混合记忆检索 | Hybrid Memory Retrieval | 共用资料范围的关键词与向量召回，去重并保留原文位置 |
| 联想记忆预取 | Associative Memory Prefetch | 在实际请求前按开关准备少量相关原文，不改变原始消息 |
| 历史会话全文检索 | Conversation Full-text Search | 从原始记录找原话与上下文 |
| 实体与关系导航 | Entity and Relation Navigation | 沿对象身份与关联找资料 |
| 检索上下文缓存 | Retrieval Context Cache | 暂存可重建、有版本的提示包 |
| 工作上下文 | Working Context | 本轮实际输入的背景与相关材料 |

TF-IDF 表示词频与逆文档频率的权重方法；BM25 是常见文本相关性排序方法。工程的轻量词项查找与外部全文索引、向量检索分别说明，不用一个“语义搜索”统称。

混合记忆检索与联想记忆预取是宿主适配职责，后者可关闭；主动查找仍由主体按需使用。术语描述机制，不绑定某个嵌入模型、供应商、运行钟点或平台。

[自动联想记忆](ASSOCIATIVE_MEMORY.md)是联想记忆预取扩展的对外名称，英文为 Associative Memory Prefetch；作为默认关闭的可选 DLC。它使用[混合记忆检索引擎](HYBRID_RETRIEVAL.md)，与 MIND 自驱和主动陪伴分别配置。

长期记忆与知识库是资料层的职责名称，详见 [库的结构](MEMORY_REPOSITORY.md)。记忆整理、检索服务和当前工作上下文分别围绕这个资料层工作；完整名称不代表一种特定数据库产品或学界唯一标准。

## 3. 身份、自驱与主动陪伴

| 文件或模块 | 名称 | 职责 |
| --- | --- | --- |
| SOUL | 稳定身份与价值背景（Stable Identity and Values） | 稳定底色与边界 |
| USER | 用户背景资料（User Profile） | 有依据的用户资料 |
| MEMORY | 常驻记忆摘要（Resident Memory Summary） | 少量便签、约定和入口 |
| MIND 工作背景 | 心智工作背景（Mental Operating Context） | 回忆、关注、查证与有限探索方式 |
| MIND 动态状态 | 反思性自我状态（Reflective Self-state） | 当前关注、暂定理解、问题与下一步 |
| MIND 自动反思与写回 | Reflective Self-state Update | 新证据或到期时检查并更新动态状态 |
| 主动陪伴循环 | Proactive Companion Loop | 链外可选的联系判断与投递；工程命名为 `proactive` |
| 兴趣发展系统 | Interest Development System | 选配的自由发现、真实探索与兴趣认识延续；工程命名为 `interest` |
| 任务调度 | Task Scheduling | 唤起检查，不代替真正完成 |
| 多身份共享访问控制 | Multi-identity Shared Access Control | 选配的协作访问范围与隔离 |
| 外部日历同步 | External Calendar Synchronization | 选配的外部日历输入，与日程归档分开 |

## 4. 通用研究概念

开源项目及研究与本架构的逐项对应关系见[架构参考与相关工作](REFERENCES.md)，包括 Mem0、Letta / MemGPT、Graphiti 和 Cognee。参考项目不构成当前运行依赖。

**情景记忆（episodic memory）**关注具体经历及情境；**语义记忆（semantic memory）**关注较稳定的知识和概括；**工作记忆（working memory）**关注当前正在使用的材料。工程暂存区是持久工作队列，不直接等同心理学工作记忆。

可进一步阅读 [CoALA](https://arxiv.org/abs/2309.02427) 对语言智能体记忆与内部过程的架构讨论，以及 [Generative Agents](https://arxiv.org/abs/2304.03442) 关于经历、检索、反思和规划的联动研究。[MemoryBank](https://arxiv.org/abs/2305.10250) 提供长期交互记忆的研究参照；本工程不默认采用其中的遗忘策略。

“巩固”在这里指整理、修订、归档和稳定保存的计算流程。完整名称用于讲清工程职责，不宣称复刻生物机制。

兴趣的持续发展与自主探索可进一步参照 Hidi 与 Renninger 的 [The Four-Phase Model of Interest Development](https://doi.org/10.1207/S15326985EP4102_4)，以及 Oudeyer 等的 [Intrinsic Motivation Systems for Autonomous Mental Development](https://www.pyoudeyer.com/ims.pdf)。这些是概念参照；本工程没有实现人类兴趣四阶段模型、内在奖励函数或学习进度优化算法。“兴趣发展系统”是按职责选定的工程名称。
