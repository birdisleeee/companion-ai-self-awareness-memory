# 统一记忆组件与服务 / Unified memory service

新接入优先使用一个主体和一个私有目录。[Hermes 插件](integrations/hermes/README.md)已接好宿主判断，以下接口供其他宿主使用。归档根据[写入约定](AGENT_SELF_PROFILE.md)选用 `profile_write` 或 `profile_review`。服务将随正式记忆一起提交请求，下次执行主体档案阶段时处理。用 `agent.status()` 独立核对 `profileVersion`、`pendingProfileWork`、`profileViewConflict` 和 `profileJob`。

- 在 `connectAgent` 第三个参数或 stdio 的单主体配置中选配 `monthlyReview: true`。日常调用 `runDue`，显式 `maintain` 不会增加月度邀请。
- `agent.browse({collection: 'moments', query: '', offset: 0, limit: 6})` 对应 stdio 的 `browse`。可选 `moments / self / profile`。以 `next` 翻页，传 `id` 取完整有效条目和可见关联，再沿 `sourceRefs` 调 `readSource` 或 `source`。预览和原始发言分开。


## 中文

建议先接入一个明确的主要Agent，完善它自己的[来源与self记忆闭环](SELF_MEMORY.md)。下文多Agent配置只是可选能力，协作调用不需要额外注册主体。新增 `record_own / self_memory`方法沿同一阶段和账目运行，不另起self任务。

`MemoryService`把来源、调度、保存和恢复收在同一入口，沿用 `MemoryComponent`、`MemoryRuntime`和原来的阶段账目。可嵌入Node宿主，也可通过私有标准输入／输出管道供其他语言调用。Hermes桥现在也是该服务的薄适配器。服务不提供模型、聊天产品或主动联系。

| 统一阶段 | 英文ID | 宿主任务回调 | 独立检查点 |
| --- | --- | --- | --- |
| 增量提取 | `incremental_extraction` | `extract` | 来源游标、冻结批次、页进度及候选 |
| 经历巩固 | `episodic_consolidation` | `archive` | 完整回读范围、候选结算及已保存记忆 |
| 知识整合 | `knowledge_integration` | `integrate` | 已提交增量、冻结关联方案及整合游标 |
| 主体档案综合 | `self_profile_synthesis` | `self_profile` | 输入依据、工作单、版本和失效状态 |

任务回调短名保留为兼容字段。日常说明和阶段入口使用上表的统一名称；运行时间由宿主策略决定。三个持久调度通道后按依据变化检查档案综合，档案不是第四个固定钟点任务。

### 同一服务，不同self

可信宿主用稳定的 `hostId + profileId`接入Agent；会话、临时整理工作和显示名称不成为新主体。每个主体拥有独立来源、记忆、self、调度和恢复记录。

已有 `persons`／实体身份通过可信解析器核实后引用，正文可以保持原位；新Agent创建最小身份与空self。共享服务不默认共享记忆。读别人的经历不获得其第一人称身份。参见[主体接入](AGENT_ONBOARDING.md)。

```js
import { MemoryService } from './memory-service.mjs';

const service = new MemoryService({ directory: '/private/agent-memory' });
const agent = service.connectAgent('assistant', {
  hostId: 'your-host', profileId: 'stable-profile-id'
}, { runTask: existingAgent.runStructuredTask,
  schedule: { timezone: 'Asia/Shanghai' } });

agent.recordEvent(actualUserEvent);
const parts = agent.requestParts(actualUserEvent.text);
// 宿主必须把instructions装入可信规则层、background/memoryData装入资料层。
const reply = await existingAgent.respondWithMemory(parts);
agent.recordEvent(actualAssistantEvent(reply));
await agent.runDue(); // 宿主已有调度器调用；导入模块不启动定时器。
```

`existingAgent`等是已有宿主接口的示意名，不是本仓库提供的模型客户端。可直接运行的全合成样例：`npm run example:service`。新手应先运行该样例，再映射自己的接口。

### 其他语言的进程接口

在源码目录之外创建私有 `service.json`，路径由操作员选定：

```json
{
  "directory": "/private/agent-memory",
  "agents": [
    { "key": "alpha", "identity": { "hostId": "your-host", "profileId": "stable-alpha" }, "timezone": "Asia/Shanghai" },
    { "key": "beta", "identity": { "hostId": "your-host", "profileId": "stable-beta" }, "timezone": "Asia/Shanghai" }
  ]
}
```

启动 `node service/stdio.mjs --config /private/settings/service.json`，由宿主独占该进程的输入输出。发送一行JSON并等待对应结果：

```json
{"type":"command","id":"initialize-1","method":"initialize"}
{"type":"command","id":"status-1","agentKey":"alpha","method":"status"}
{"type":"command","id":"stage-1","agentKey":"alpha","method":"stage","params":{"stage":"knowledge_integration"}}
```

一次只按顺序发送依赖命令。常用方法是 `record / context / source / revoke / status / checkpoints / maintain / due / stage`。`record`接收 `params.events`数组，单批最多100条，来源事件格式见[接线说明](AGENT_SETUP.md)。`context`返回分层请求资料；返回数据本身不等于已经装入模型请求。`status`和 `checkpoints`不返回原文。

需要判断时，进程输出 `type: task`，带随机传输ID、`agentKey`、稳定 `deliveryTaskId`、`expiresAt`和 `request`。宿主沿该可信Agent的既有任务路径执行一次，返回 `type: task_result`、同一 `id`、同一 `agentKey`及 `result`。禁止让模型输出决定Agent、模型账号、目录或发送对象。错误归属结果被拒绝，迟到或未知传输ID不挂到其他任务。各Agent命令独立排队，任务结果在队列外处理，避免等待自身回答的死锁。

这是**可信宿主私有管道**，不是可直接暴露到公网的多租户API。配置中的Agent和实体列表是操作员信任声明；真实部署应从已有身份目录核实。可用 `entities: [{"entityId":"existing-agent","kind":"agent"}]`与 `identity.existingEntityRef`引用经核实身份。配置不导入该实体正文，不授予文件库权限。网络鉴权、跨用户共享与远程管理另行适配。

### 保存与恢复

服务默认在每个主体的 `maintenance/task-receipts.json`记录判断交付状态。它保存任务身份、输入指纹和冻结回答，不额外复制输入原文；正式来源仍由原记忆账目管理。得到回答后先落盘，再由原核心做来源核对和提交。相同任务重交付直接复用回答。

生成超时、断开或进程中断时，该阶段停在 `unknown / inflight`，不自动重问模型。已经保存的其他阶段成果保留。可信操作员查明原执行后调用 `reconcile_task`，传 `params.result = {taskId, status, output, receipt}`：`status`为 `completed`时须附原回答；只有确认旧请求没有完成且已停止，才用 `not_completed`允许后续新尝试。`receipt`为非空审计凭据。来源变更、格式错误和保存校验仍由原核心拒绝，冻结回答不是绕过校验的许可。

**已答但未通过校验。** `agent.status().issues` 会列出失败阶段、批次、错误码和可用的 `ticket`。已持久保存且确认不合格的模型结果可由可信操作员调用 `agent.retryInvalid(ticket)`，私有管道对应 `retry_invalid`。这会授权一次新的判断，下一轮照常验证原始依据。旧回答和审计记录保留，过期票据失效。宿主管理回执时，必须额外核实原任务已有确切回答，仍有未知任务时不要重判。操作员接口不可注册为模型工具。纯检索用 `search`，未命中返回空数组。浏览档案或近期经历用 `browse`。

服务复用原批次的重试等待和次数上限；对账成功不表示立刻越过旧租约或已满的上限。原提取／巩固批次确需重新开放时，由可信宿主先核实未有执行，再沿原 `pipeline.retryBatch`能力处理。不能反复重建身份绕过限制。

默认最多1000份交付记录，每份回答最多1000000字符；到上限停住，不暗删凭据。主体档案仍有100条记忆／1000条来源／200000字符的小库输入预算。大库需要覆盖分片和归档策略。此处不声明已经适配任意规模。

如果宿主已有经验证的持久交付账本，可显式选择 `receipts: 'host_managed'`。Hermes 插件使用该模式：Python Journal冻结实际SDK输入与回答，服务沿同一调度和阶段账目运行，不再建立重复交付账本。单独使用 `MemoryRuntime / MemoryComponent`的旧入口不自动获得新增服务回执保护。

### 接已有外部库

随包后端采用 JSON 快照和 BM25 检索。Hermes 可选在本机生成近期记忆的向量排序。私有管道让其他语言复用同一核心；它不自动把现有文件库、工具事件、混合检索器或领域保存器变成该快照。现用系统采用时，须明确这些权威点及适配边界，保留原文实际交付、分类、感受和保存回读，不能用样例后端覆盖成熟能力。参见[统一架构](UNIFIED_MEMORY_SERVICE.md)。

## English

`MemoryService` unifies source intake, scheduling, persistence and recovery over the same component and runtime. The four public stages are incremental extraction, episodic consolidation, knowledge integration and self-profile synthesis. Each keeps its own authoritative checkpoints. The first three use existing persistent slots; synthesis is conditional on evidence changes.

Embed `memory-service.mjs` in Node, or launch `service/stdio.mjs --config <private external file>` from another language. Trusted configuration admits stable host/profile bindings; every owner has isolated sources, self, schedule and receipts. Existing entity references require trusted verification; newcomers start empty. The Hermes bridge uses this same service, with its existing Python receipt journal.

The private pipe accepts JSON-line commands and emits bounded host-task requests. Return the same transport ID and owner key. No provider, network listener, remote authentication or message sender is installed. Treat this as a host-owned pipe, not a public multi-tenant endpoint. The host must execute structured judgments and actually load returned rules and memory data into its requests.

A confirmed invalid model response can be reviewed using `status().issues`. A trusted operator may authorize one fresh judgment with `retryInvalid(ticket)` or the private `retry_invalid` command. Uncertain outcomes require reconciliation. Host-managed receipts require the host to check the original answered record before accepting any ticket. Never expose this operation as a model tool.

Service-managed receipts freeze answers before publication and stop unknown outcomes for explicit reconciliation. Reuse saved answers; never regenerate merely because delivery failed. Trusted reconciliation requires a receipt and either the original completed answer or confirmation that the old request did not complete and has stopped. Existing retry waits/limits still apply. Capacity exhaustion stops work rather than silently deleting receipts.

Run `npm run example:service` for an executable two-owner, four-stage, correction, request-consumer and fresh-process restart example with entirely synthetic records and no model calls. The implementation is a bounded JSON/lexical reference backend. Legacy repositories, domain writers, tool sources, vector search, large-library partitioning, remote authorization and model-quality acceptance remain separate adapter work.
