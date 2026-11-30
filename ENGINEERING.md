# 工程说明：把机制嵌入已有 Agent

## 默认入口：基础记忆版

先看[独立 Agent 配置与接线](AGENT_SETUP.md)。`MemoryRuntime` 位于 `memory-runtime.mjs`，使用 `config/default.json`；只包含记录、提取、归档、通用整合、检索和分层请求准备。`MemoryScheduler` 只有三条记忆通道，没有 Keepalive、反思或消息发送依赖。

`createMemoryHost` 和[实际宿主桥](example/existing-agent.mjs)把一个现有任务入口映射三种判断。通用整合把冻结方案、关系、回执和游标写入同一 `memory-state.json`；具体字段见[整合预设](templates/memory-integration.md)。领域专用保存和外部服务仍由宿主扩展。

以下原有 `CompanionRuntime` 接口、状态目录、四通道及主动投递说明均属于**另选的陪伴扩展参考**；其配置路径为 `config/companion-extensions.json`。它们不是基础记忆配置。

## 陪伴扩展参考的工程接口

完整模块与分发代码的对应关系见[实现范围图](IMPLEMENTATION_MAP.md)。文件卡片、归档后整合、混合检索和自动联想使用宿主适配器；[整合空工作单](templates/integration-work.json)和[检索空结果](templates/retrieval-result.json)是契约填写模板，不是运行器已接受的调用参数。

本文描述仓内 Node 扩展参考，提供持久化、记忆流水线、独立动态反思状态机、基于动态关注的主动投递和调度器。稳定 MIND 是系统背景中的读取指南；这里的状态机是额外实现选择，不是指南自动改写。已有 Agent 提供阅读、判断、反思以及消息通道。没有模型供应商依赖，也不创建另一套聊天入口。

### 先看实现边界

| 机制 | 当前代码已经提供 | 采用者按协议扩展 |
| --- | --- | --- |
| 消息与来源 | 双方文本、稳定 ID、会话、作用域、顺序、来源引用与摘要 | 各入口原生消息 ID 映射、编辑版本、片段引文定位 |
| 判断与归档 | 来源范围/角色校验、认识性质标签、完整回读输入、受检保存 | 逐结论证据判断、工具回执核验、冲突裁决与领域订正 |
| 资料组织 | 通用分类快照与可重建视图 | 文件卡片资料库、领域合并、实体与项目关系 |
| MIND 与陪伴 | 自动反思写回、到期复查、可信目标与投递对账 | 宿主的实际判断与消息通道 |
| 归档后知识整合 | 可供读取的归档结果、正式记忆和来源账目 | 下游工作单、旧资料定位、关系维护及分项订正保存器 |

先按[消息与来源协议](SOURCE_PROVENANCE.md)理解编号和原文怎样相连，再按[事实判断协议](FACT_ASSESSMENT.md)区分来源合规与结论成立。[归档后知识整合协议](POST_ARCHIVAL_INTEGRATION.md)定义下游接点，不代表参考运行器已经包含该适配器。

## 1. 运行与目录

Node.js 20 及以上；只使用标准库，无需安装依赖。

```sh
npm test
npm run example
npm run verify
node example/interest-cycle.mjs
```

`example/complete-cycle.mjs` 用明确标注的虚构双方交流与确定性回调，完整演示记忆形成、自主补记、反思写回、后续召回、无新消息复思及假通道投递。运行目录创建在系统临时目录，结束后清理。示例中的 `sent` 是假通道回执。

```text
runtime.mjs                 宿主调用入口、作用域及跨存储版本屏障
engine/memory-store.mjs     规范状态、原子保存与可重建投影
engine/memory-pipeline.mjs  固定批次提取、完整回读、分类归档与召回
engine/context-builder.mjs  反思证据预算与交付来源白名单
engine/interest-engine.mjs  可选兴趣发展、自由发现、活动续做与来源核验
reference/mind-engine.mjs   MIND 反思、状态校验与自动写回
engine/proactive-engine.mjs 主动联系门控、发件箱和回执对账
engine/scheduler.mjs        定时槽、持久预占与独立任务回执
templates/                 中性工作预设与空白身份资料
config/companion-extensions.json        运行器默认策略
example/                   合成输入与可运行示例
```

持久目录由宿主明确传入，与工程源码分开：

```text
<runtime-directory>/
  profiles/  soul.md user.md memory.md mind.md
  memory/    memory-state.json pending.md progress.json archive/*.md
  mind/      state.json mind-state.md
  proactive/ proactive-state.json
  scheduler/ scheduler-state.json
  interests/ interest-state.json interest-state.md（启用兴趣模块时）
```

`memory-state.json`、MIND 的 `state.json`、`proactive-state.json`、`scheduler-state.json` 和选配的 `interest-state.json` 各自是对应模块的规范状态。`pending.md`、`progress.json`、分类 Markdown、`mind-state.md` 和 `interest-state.md` 是可重建视图，不能编辑视图来绕过账本。稳定 `profiles/mind.md` 不会被反思覆盖。

### 长期记忆与知识库的资料结构

资料层公开名称为**长期记忆与知识库（Long-term Memory and Knowledge Repository）**。其内部组织与处理任务分别定义：人物和对象如何拥有稳定身份，经历与项目如何关联，知识和操作手册如何保留来源。结构图、目录与读写例子见 [MEMORY_REPOSITORY.md](MEMORY_REPOSITORY.md)。

机器可读的[目录布局协议](templates/repository-layout.json)区分两种物理组织：

| 组织方式 | 具体含义 | 工程接线 |
| --- | --- | --- |
| `runnable_snapshot` | 一份规范 JSON 保存事件、候选、正式记忆和来源账目；分类 Markdown 为阅读视图 | `FileMemoryStore` 已实现，运行例子直接采用 |
| `file_based_blueprint` | 用人物、对象、经历、项目、知识与指导资料的目录和卡片组织内容 | 供已有文件工具与领域适配器采用；不是运行器配置开关 |

选择文件资料库时，宿主指定正式卡片的读取、保存、版本和恢复入口；领域适配器按资料 ID 维护引用与业务规则。`FileMemoryStore` 不读取这个蓝图来自动建人物图谱、合并健康档案或迁移现有数据。已有快照库与文件卡片库之间需要显式映射和一个明确的权威保存位置。

可复用的[资料卡](templates/repository-card.md)、[经历卡](templates/repository-experience.md)和[关联记录](templates/repository-relation.json)均为空模板。它们涵盖稳定身份、作者与涉及对象、来源、发生和记录时间、认识性质、版本和关联，属于领域资料协议。通用运行器当前直接保存的字段是 `id / category / text / sourceRefs / epistemicStatus / candidateIds / scope / status / active / createdAt / batchId / fingerprint`；详细卡片字段由适配器维护，不能把文件名变化当成实体身份变化。

## 2. 宿主入口

```js
import { CompanionRuntime } from './runtime.mjs';

const runtime = new CompanionRuntime({
  directory: yourPrivateRuntimeDirectory,
  scope: 'companion',
  host: existingAgentCallbacks,
  config: yourPolicyOverrides
}).initialize();

runtime.recordEvent({
  id: sourceMessageId,
  sessionId: sourceConversationId,
  role: 'user', // 或 assistant
  at: sourceMessageTime,
  text: sourceMessageText
});

const context = runtime.context(currentQuestion, { limit: 8 });
// 宿主把 profile、相关 memories、recentEvents、动态 mind 装入本轮背景。
```

事件 ID 与会话 ID 必须由可信宿主按真实来源稳定提供，并在同一作用域内避免不同入口碰撞。`seq` 是保存顺序，不是平台消息 ID。重复提交相同 ID，且 `sessionId / scope / role / at / text` 全部相同，才是幂等操作；任一内容冲突会拒绝。宿主按协议提供带时区的 ISO 时间；当前程序检查时间可解析并转为 UTC，没有严格检查时区写法。主体作用域在一个持久目录内固定，不从模型输出选择。完整身份约定、无原生编号时的宿主持久映射、消息编辑和逐字引文协议见[来源协议](SOURCE_PROVENANCE.md)。

| 方法 | 职责 |
| --- | --- |
| `initialize()` | 建立状态；只在缺失时复制四份中性模板 |
| `recordEvent(event)` | 保存双方原文并同步 MIND 证据增量 |
| `extractOnce(at)` | 处理一个固定提取批次的一页 |
| `archiveOnce(at)` | 对一个固定工作单完整回读、判断与归档 |
| `reflect(at)` | 一次有界反思，校验后自动写回 |
| `context(query, options)` | 返回四背景、相关记忆、近期原话与当前 MIND |
| `proactiveTick(at)` | 判断联系时机、构造内容、投递或继续安静 |
| `developInterests(at)` | 选配；回顾发现与活动，自动写回兴趣认识 |
| `recordDiscovery(input, at)` | 选配；记录带真实来源的观察、新意、感想和下一问题 |
| `recordActivity(input, at)` | 选配；记录已发生的阅读、比较、创作等活动及续做关系 |
| `revokeSource(id, at)` | 撤回来源并传递失效到记忆、MIND 和待发内容 |
| `tick(at)` | 顺序执行一次有限流水线；调试和显式批处理可用 |

定时运行使用调度器分别安排各职责，不应每分钟调用 `tick()` 并把所有任务重复跑一遍。

## 3. 判断接口：程序准备材料，主体作判断

### 候选提取 `host.extract(input)`

收到 `batchId / pageIndex / pageCount / scope / at / events / readProof / signal`。`events` 是该页用户消息，批次范围已冻结。返回数组：

```js
[{ category: 'profile', text: '有来源的候选正文',
   sourceRefs: ['actual-event-id'], epistemicStatus: 'reported' }]
```

零候选返回 `[]`，同样会结算真实读取的这一页。整个批次各页完成后，候选才从 `staged` 进入 `pending`。错误输出、超时和失败不会用成功游标越过未完成页。

### 完整回读 `host.archive(input)`

收到 `batchId / scope / at / candidates / events / pages / readProof / signal`。`events` 包含所选会话快照中的双方原文，`pages` 提供等价分页材料。独立原文进度使无候选时仍有日常回读和自主补记。

返回数组：

```js
[{ id: 'stable-memory-id', category: 'experience',
   text: '这段经历值得保留的正文', sourceRefs: ['actual-event-id'],
   epistemicStatus: 'observed', candidateIds: ['actual-candidate-id'] }]
```

自主补记的 `candidateIds` 可以为空；来源仍须真实存在。主体自己的感受用 `subjective`，且须引用 `assistant` 消息；用户报告用 `reported`，须含用户消息。`observed` 仅表示对已交付交流材料的观察，不能凭此证明外界执行成功。推断保留 `inference` 标签。

本轮候选中被 `candidateIds` 承接的成为 `archived`，其余成为 `skipped`；全部保留在账本与已处理视图。该接口没有逐项“不保留理由”字段；需要时可扩展决策记录。相同指纹不重复建记忆，同 ID 不同内容拒绝。归档时新到的候选留给下一批。

`readProof` 是程序完整投递快照的摘要与编号清单，**不是模型读懂全部原文的证明**。宿主应按实际上下文容量逐页阅读，不能只把材料截断后沿用完整确认。

“来源存在、角色符合”与“每条结论确实得到支持”分开处理。当前程序没有逐结论分解、逐字引文匹配或外部执行结果核验器；判断回调应依[事实判断协议](FACT_ASSESSMENT.md)准备和审查证据。新判断需要修改旧资料时，必须有对应的版本化保存入口；不能把不同正文提交给同一个记忆 ID 当作更新。

### 通用工程类别与领域组织

代码的固定类别是 `experience / profile / commitment / lesson / knowledge / reflection / schedule`。它们是可运行的规范化目标。资料说明中的健康、人物、项目等领域可映射到这些目标，或增加领域保存器；本工程没有把所有领域业务程序都内置。普通阅读、学习资料所得的经历与知识仍可分别记为 `experience` 和 `knowledge`。

默认关闭 `schedule`；启用 `modules.calendar` 后可以归档日程记忆。外部日历同步另需宿主适配。多主体应分别使用作用域与私有持久目录；共享权限、并发治理和跨主体检索作为扩展实现。

### 自动反思 `host.reflect(context, signal)`

接口收到版本、当前 MIND、来源证据、关闭的议题、容量约束、四份工作背景、相关记忆及来源角色/认识性质。返回结构见 [反思预设](templates/mind-reflection.md) 和 [合成宿主](example/synthetic-host.mjs)。

`focuses / selfUnderstanding / openQuestions` 中每项包含稳定 ID、文本、交付证据引用、`hypothesis` 或 `intention`、状态、内部下一步与复查时间。内部下一步只接受 `recall / compare / reconsider / wait`。结案状态为 `resolved / dropped`，不会直接触发工具动作。

反思先预占额度，再调用一次；失败和坏输出也消耗预算。源版本变化、来源撤回、超时、过期或并发冲突均拒绝写回。有效草稿直接自动提交，不逐条等待用户批准。相同理解退避，已结案议题没有新依据不能用相同 ID 反复开启。

## 4. 召回与上下文边界

`context()` 使用当前问题及 MIND 的关注词准备词项召回，返回相关正式记忆；原始会话与正式记忆保持不同身份。基础检索使用 Unicode 词项与汉字二元组计算词频、逆文档频率，不包含向量库或实体图引擎。

反思输入默认最多 128 条证据、64,000 个正文 JavaScript 字符。当前活动 MIND 的依据及其来源链必须保留；预算不足会明确失败。其他材料按近期记忆和原话补充。未交付的来源不能出现在反思草稿中。四背景、JSON 字段、额外资料和分词后的总 token 容量须由宿主另行预算；字符预算不是模型 token 限制。宿主可依据原始编号补做检索与完整回读。

四份稳定文件按一次读取返回；宿主负责在自己的系统背景中装配一次。完整提示材料不等于模型一定执行了所有工作规则。长会话分段、语义检索、关系卡、时序预取、索引刷新和外部资料适配可按 [记忆服务网络](MEMORY_SERVICES.md) 扩展。

稳定 `profiles/mind.md` 的读取导航、动态状态的权威位置、`host.reflect` 实际输入，以及任务指令模板需要宿主显式加载的步骤，集中见 [MIND 写作与宿主接线](MIND_INTEGRATION.md)。聊天视图字段是 `mind`，反思输入字段是 `currentMind`；二者均需实际进入相应请求。

## 5. 可选主动陪伴与可信投递

`proactive.enabled` 默认 `true`。MIND 提供有依据的关注主题；`host.compose(context, signal)` 仍能选择 `send:false`。缺少可信目标或回调时返回 `unconfigured`。

```js
host.target = { scopeId: 'companion', channel: trustedChannel, recipientId: trustedRecipient };
host.compose = async (context, signal) => ({ send: true, reason: '此刻联系的理由', text: '消息正文' });
host.deliver = async (request, signal) => ({
  status: 'sent', deliveryId: actualChannelReceiptId,
  idempotencyKey: request.idempotencyKey
});
host.lookupDelivery = async (request, signal) => receiptOrUnknown;
```

目标来自宿主固定配置，生成内容无权选择收件人。默认联系时段、真实用户活动、静默期、冷却、每日预算、稳定理由和来源先过门控；生成后再核对。生成期间新用户消息或记忆版本变化会取消待发。

持久发件箱先预占、再生成、再标记发送中。投递返回匹配幂等键的真实回执才标 `sent`；异常和丢回执成为 `unknown`，后续只按同键查账，不盲目重发。宿主明确确认尚未发送的拒绝可结算过期。外部通道必须在自己的最终排队点落实幂等、时效和最新活动检查；进入该通道后的副作用无法靠本地回滚撤销。

## 6. 定时任务接线

```js
import { FileScheduleStore, CompanionScheduler } from './engine/scheduler.mjs';

const store = new FileScheduleStore(scheduleDirectory);
// 仅在首次不存在状态时 initialize()，后续重用现有状态。
const scheduler = new CompanionScheduler(store, runtime, schedulerPolicy);
await scheduler.runDue(new Date().toISOString());
```

宿主已有的定时器每分钟调用 `runDue()`。配置见 [调度策略](templates/scheduler-policy.json)，各任务按自己的时间槽运行。MIND 反思不依赖新消息。槽位持久预占、租约与分项回执防止重启或重复唤醒导致同槽重跑。

同一次检查按 `extract → archive → reflect → proactive` 顺序处理依赖，各任务保留独立槽位、回执和故障结果。若另一运行者正占用上游，下游返回 `dependency_in_progress`，不预占或消耗自己的槽。

需要连接归档后的资料整理任务时，采用[归档后知识整合协议](POST_ARCHIVAL_INTEGRATION.md)：从已经提交的 `memoryIds` 与输入版本建立宿主工作单，保留逐项保存回执。它由宿主另行调度；当前四条通道不自动增加一条整合通道，也不要求额外模型调用。

失败在同槽不无限重试；下一槽继续，记忆管线自身仍执行有限退避与尝试上限。硬崩后已到期租约成为放弃的尝试，不伪装为成功。定时器回执只表示方法调用结果；是否真实读完、保存和投递，分别核对各模块账本。

## 7. 可选兴趣发展系统

兴趣发展系统（Interest Development System）的唯一模块开关是 `modules.interests`，默认 `false`。关闭时不创建兴趣目录、不调用兴趣回顾，Node 参考的其余机制保持。启用示例：

```js
const runtime = new CompanionRuntime({
  directory: yourPrivateRuntimeDirectory,
  host: existingAgentCallbacks,
  config: { modules: { interests: true } }
}).initialize();
```

`config.interests` 可覆盖发展节奏和容量。独立使用 `InterestEngine` 时，策略中的 `enabled` 默认关闭；通过运行器使用时，`modules.interests` 决定是否启用。通用预设见 [兴趣策略](templates/interest-policy.json)，完整机制见 [兴趣发展系统](INTEREST_DEVELOPMENT.md)。

### 真实材料先进入来源层

宿主先用 `recordEvent()` 保存实际交流、阅读或小尝试结果的报告，再从 `runtime.context().evidenceSources` 取得对应的作用域证据 ID。来源保留原始角色和认识性质；助手的阅读报告本身不证明外部工具执行成功。

```js
runtime.recordDiscovery({
  id: stableDiscoveryId, sourceRefs: actualEvidenceIds,
  observation: actualObservation,
  newToMe: whatWasNewToThisAgent,
  reflection: briefAttributableReflection,
  nextQuestion: optionalQuestionOrEmptyString
}, observedAt);

runtime.recordActivity({
  id: stableActivityId, sourceRefs: actualEvidenceIds,
  kind: 'comparison', // reading | experiment | creation | comparison | conversation
  summary: whatActuallyHappened,
  reflection: briefAttributableReflection,
  nextStep: { kind: 'read', note: boundedIntention },
  artifacts: [], // 可选 { id, sha256? } 引用
  projectId: optionalStableProjectId,
  previousActivityId: optionalExistingActivityId
}, activityAt);
```

`projectId` 和 `previousActivityId` 不使用时省略，不能显式传 `undefined` 字段来代替协议中的省略。发现无需先建兴趣卡，也无需立项。记录接口幂等保存身份与来源，标记 `sources_reported`；产物摘要只核格式，不假称已读取文件或执行脚本。完整项目卡、实物校验和工具运行回执由宿主扩展。

### 回顾与自动写回

`host.developInterests(context, signal)` 接收当前兴趣、自由发现、实际活动、原始证据、MIND、相关记忆和容量约束，由同一主体提出完整兴趣新状态。协议见 [兴趣发展预设](templates/interest-development.md)，可运行宿主见 [兴趣循环示例](example/interest-cycle.mjs)。

```text
草稿：baseRevision, evidenceRevision, reason, interests, nextReviewAt
条目：id, topic, why, sourceRefs, status, nextStep,
      nextReviewAt, activityIds, discoveryIds
状态：emerging | active | dormant | closed
内部下一步：recall | compare | read | wait
```

`sourceRefs` 只引用本轮交付的真实事件或记忆，`activityIds / discoveryIds` 只引用本轮交付记录；引用记录及其活动前序链的原始来源必须一并覆盖。兴趣状态不能给自己当新证据。程序预占调用额度，校验来源、数量、版本和复查时机，再自动提交；审计保留修订前后及简短理由。生成期间有新来源、撤回或新活动写入，会拒绝旧版本。

默认至少间隔 6 小时、滚动 24 小时最多启动 2 次、单次 60 秒、最多 6 条兴趣、复查范围 6 小时至 14 天。失败也计预算，无变化退避。默认发展上下文最多 64 条证据、32,000 个证据正文字符，以及各 32 条发现/活动、合计 32,000 个记录 JSON 字符；必要依据与活动续链装不下则明确失败。源账本与完整投影不因交付预算截断。

### 与核心循环联动

`reflect()` 先检查一次兴趣发展，再进入 MIND 反思；兴趣自己的到期、间隔和预算继续约束是否调用。因此现有每小时 MIND 调度即可带动检查，不增加后台通道。也可单独调用 `developInterests(at)`。

有效的形成中/活动兴趣参与召回线索；MIND 回调收到 `interestDevelopment`，保留活动兴趣的原始依据链后，仍自主选择当前关注。MIND 输入的发现与活动另有合计 16,000 个 JSON 字符预算，各最多 8 条；未交付记录留在持久库，下次可继续读回。兴趣卡提供方向，原始事件和记忆提供证据。

主动陪伴从 MIND 提取交流缘由，可读取兴趣上下文辅助自然表达。兴趣卡、到期、产物保存和阅读计划均不直接触发发送；模块也不执行外部阅读或工具。真实探索通过宿主已有能力完成，结果再次记录进来源、活动和记忆。

来源撤回会传递到派生记忆、发现、活动续链、兴趣与有关的 MIND 状态。兴趣变化期间生成的过期 MIND 草稿或待发内容会因版本检查被拒绝。

## 8. 持久化、恢复与验证范围

文件快照使用临时文件、`fsync`、原子替换及短锁；Markdown 投影损坏可重建。内存判断期间不持有写锁。记忆提交与 MIND 同步以增量游标、来源身份、版本检查和各自 CAS 衔接；跨存储不是一笔全局事务。中断后重放增量，来源撤回后先同步再提供上下文。

所有写入应走此运行器。绕过它直接改状态、用别的写入器改同一规范文件，会破坏版本屏障。单台机器文件存储用于小型个人部署；多主机写入应替换为有事务能力的存储后端。POSIX 模式位不是 Windows ACL，Windows 目录权限由宿主管理。

`.runtime.lock`、`.mind.lock`、`.proactive.lock`、`.scheduler.lock`、`.interest.lock` 的进程崩溃残留不会被自动抢占。先停止全部写入者，检查规范状态与实际进程，再清除确认失效的锁。任务租约过期和进程锁失效是两回事。记忆存储仅在能确认原锁 PID 不存在时自动恢复其锁。

来源撤回是逻辑失效：从召回与 MIND 中移除依据，并阻止尚未发送的关联内容。它保留审计材料，不等于从原始文件、备份、外部通道和所有副本物理擦除。

测试使用合成资料、临时目录和假通道，检查状态流转、幂等、失败恢复、撤回、版本冲突、调度、反思写回和投递对账。真实模型的提取判断、反思品质、长期体验和实际通道保证需由采用者在自己的环境评估。

独立小彩蛋仅保留[个人阅读档案说明](extras/personal-reading/README.md)入口。其蓝图与空卡可单独分发，主工程不加载、依赖或默认打包这些材料；普通阅读活动仍可作为一般经历或知识进入核心记忆流程。

## 9. 领域保存器怎样实现

本节是**宿主领域适配器协议**，不是新增运行器 API。通用分类与领域卡片并非一一对应：同一个领域可以使用多个通用类别，同一份经历也可以关联多个对象而不复制经历正文。

### 共用的一次保存

```text
有效来源 + 分项方案 + 目标稳定身份 + 预期版本
                          ↓
                校验权限、引文和允许操作
                          ↓
              锁内读最新版 → 比较 → 完整保存
                          ↓
                读回目标、核对版本与差异
                          ↓
                  提交凭据 → 分项结算
```

适配器应有查找目标、读取正文、校验方案、按版本保存、读回和按执行身份查询结果的能力。命令返回码、文件存在、正文相同、外部动作成功是不同的检查，分别记录。

| 领域 | 稳定身份与输入 | 保存规则 | 关键失败或未定情境 |
| --- | --- | --- | --- |
| 基本资料 | 对象 ID、具体字段、报告来源、适用时间 | 字段更新保留来源和历史；对象与作者分开 | 不把称呼相似当同一人，不凭反思补未知资料 |
| 偏好 | 对象 ID、主题、具体情境、历次报告 | 区分一次选择、稳定倾向、后续变化 | 不按提到次数自动定偏好，不把用户偏好改成主体人格 |
| 健康记录 | 对象 ID、原始报告/材料、发生日期与记录时间 | 同日目录可合并导航，独立事实与来源仍分开 | 不合成不存在的经历，不把建议或讨论写成已执行 |
| 人物与对象 | 实体 ID、被确认的别名、涉及关系 | 别名是入口，稳定身份不随标题变化 | 同名、模糊代词或跨主体对象未定时不自动合并 |
| 项目 | 项目 ID、决定/计划/执行/结果及对应依据 | 分开进展类型；改名不换已有身份 | 有方案、产物存在或助手自述都不能独立证明执行完成 |
| 经历与感受 | 经历 ID、发生经过、第一人称感受、参与对象、来源 | 可用“发生了什么/我的感受/需要记住的”组织；感受保持作者归属 | 不把主观感受变用户事实，也不因其主观而一律丢弃 |
| 日程（选配） | 安排 ID、时间/时区、讨论/确认/取消/完成状态、来源 | 状态变化有新依据；外部日历身份和版本另维护 | 记下安排不等于已创建提醒或事情已发生 |
| 知识与经验 | 资料 ID、内容来源、适用范围、是否实际试用 | 分开看过、理解、采用和经执行核验；经验可供后续反思 | 方法说明不提升权限，不因保存成功宣称方法已验证 |

### 映射、并发与恢复

宿主为通用记忆 ID 与领域资料 ID 建立显式映射，并约定哪个存储是权威。领域卡片不是同一事实的第二份独立证据。正文只有一个实际权威时，其他入口使用链接或可重建投影。

计划引用的旧目标必须从实际读取结果中取得。保存前按预期版本比较，遇到冲突重新读资料和依据，不覆盖新版本。多目标写入记录每个目标的实际结果；没有全局事务时，不用“整轮成功”掩盖部分失败。

订正、撤回和真实变化的语义由[事实协议](FACT_ASSESSMENT.md)约束。细粒度 `supersedes`、适用时间和逐项订正需要领域后端提供；核心 `revokeSource()` 会使依赖整个来源的记忆失效，不能充当任意字段编辑入口。

### 提交结果怎样回到下一轮

有效新事件/记忆和来源失效通过核心增量同步到 MIND；领域更新若只发生在外部卡片库，宿主需另外接通检索和上下文加载。不能凭“卡片写好了”认定核心快照、索引、缓存或 MIND 已全部更新。

相关接口的验收见 [ACCEPTANCE.md](ACCEPTANCE.md)。所有例子和检查材料使用从零构造的合成内容，运行库保持工程目录之外。
