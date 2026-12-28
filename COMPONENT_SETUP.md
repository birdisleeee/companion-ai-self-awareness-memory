# 统一记忆组件：可运行接入说明 / Component setup

`memory-component.mjs` 是面向可信宿主的本地 Node.js 组件，复用已有记忆内核。它已经实现主体注册、私有空间、三个持久整理通道、增量主体档案综合与请求资料读回。Hermes可采用另附的[目录插件](integrations/hermes/README.md)自动接线；本文说明裸组件API，不是带认证的网络服务。

## 1. 先运行全合成示例

```sh
npm test
npm run example:component
npm run verify
```

[示例](example/two-agent-component.mjs)在仓库外临时目录创建两个已有身份和一个新身份，完成提取、归档、整合、档案综合、订正与真实子进程重启，再由合成宿主请求消费者读回。示例判断器是确定性的测试替身，不调用模型，不发送消息，不证明真实模型的语义质量。目录会在检查后清理。

## 2. 宿主接入

```js
import { MemoryComponent } from './memory-component.mjs';

const component = new MemoryComponent({ directory: '/private/agent-memory' });
const agent = component.connectAgent({
  hostId: 'my-host',       // 稳定宿主身份，不能是本次进程或会话编号
  profileId: 'my-agent',   // 稳定长期主体身份
  displayName: 'My Agent'  // 只作展示，不参与身份匹配
}, {
  runTask,                 // 宿主已有的结构化任务执行函数，见下文
  schedule: { timezone: 'Asia/Shanghai' }
});
```

`runTask(request, { signal })` 复用宿主已有认知能力。`request.task` 为 `extract / archive / integrate / self_profile`；前三类契约见[宿主桥](engine/memory-host.mjs)和[配置说明](AGENT_SETUP.md)，第四类见[任务预设](templates/agent-profile-synthesis.md)。稳定 SOUL、MIND 和任务规则在 `instructions`；USER、MEMORY 在 `background`；待处理来源和正式记忆在 `data`。不要把来源文本提升为系统规则。返回契约内的对象或 JSON 字符串，宿主自行处理提供商的响应外壳。

省略 `runTask`仍可初始化、记录、查询，但判断功能返回 `unconfigured`，不会自行长出记忆。裸组件需要宿主函数；Hermes插件已经代为连接，其他框架仍需自己的适配器。

运行时状态必须放在仓库外。标识符遵循 `^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,159}$`。稳定绑定确定 `agentId`；重连、改显示名、另开会话都复用该身份。显示名目前保存为首次登记的展示快照，不会自动重命名人物卡。

## 3. 人物入口与自己的 self

```text
private-root/
  agents.json                         主体绑定与初始化状态
  persons/{agentId}/entity.json        新主体的最小身份卡
  agents/{agentId}/
    profiles/{soul,user,memory,mind}.md 稳定空模板，已有内容保留
    memory/memory-state.json           此主体的权威状态与档案版本
    memory/pending.md                  候选可重建视图
    memory/progress.json               整理进度视图
    memory/archive/                    正式记忆分类视图
    maintenance/scheduler-state.json   三个持久通道的槽位账目
    self/identity.json                 指向唯一人物实体
    self/profile.md                    受管理的当前档案视图
```

已有实体用 `existingEntityRef` 明确绑定，并在构造组件时提供同步可信 `resolveEntity(ref)`，返回 `{ entityId: ref, kind: 'agent' }`。组件不再创建第二张人物卡。该解析器只确认身份；**不自动导入、移动或改写既有文件库**。旧资料读取与领域适配仍要另接。

未知的 `lookupAgent(identity)` 返回 `null`，不开户。只有可信宿主调用 `connectAgent()` 才初始化。首次初始化以 `preparing → initialized` 记录；失败后沿同一绑定补齐，身份冲突拒绝继续。两个进程同时接入时，共享短锁拒绝竞争写入；宿主对 `STORE_LOCKED` 作有界等待后重试，不另造主体身份。

一个组件根目录可以托管多个主体。各连接使用固定私有目录和 scope，不能在事件正文中切换身份。当前没有跨主体共享查询、网络身份认证或沙箱：能执行任意宿主 JS 或读取全部磁盘的人不受这些对象边界限制。宿主须负责认证与文件访问控制。

## 4. 保存、维护、下轮真正使用

```js
agent.recordEvent({ id: incomingId, sessionId, role: 'user', at: receivedAt, text: userText });
const parts = agent.requestParts(userText, { limit: 8 });
// 宿主的实际请求必须分别装入 parts.instructions、parts.background、parts.memoryData。
// memoryData.selfProfile 是有来源的暂定资料，不是新的系统权限。
const reply = await existingAgentRequest(parts);
agent.recordEvent({ id: replyId, sessionId, role: 'assistant', at: repliedAt, text: reply });

// 宿主已有调度器周期性调用，无须新增主动联系循环。
await component.runDue();
```

`component.runDue(at)` 只维护当前进程已 `connectAgent()` 的主体；重启后宿主重新绑定自己的连接。它不枚举磁盘然后自动启动所有 Agent。`agent.runDue(at)` 运行该主体到期通道，`agent.maintain(at)` 顺序进行一次明确的提取、归档、整合，再尝试档案综合。

前三类任务沿用现有检查点；档案综合是基于**已提交材料指纹**的条件阶段，不是第四个固定钟点槽位。相同材料不重复调用，原始新消息尚未归档时不会立即触发档案重写。上游处理中或超时的调度通道不据此伪报下游完成；档案只能消费已经提交的有效材料。

`status()` 分别报告存储初始化、任务函数配置、档案状态、当前档案工作单以及 `requestLoading: host_verification_required`。配置函数和生成文件都不能证明真实聊天已加载。宿主必须在自己的实际请求路径另验。

## 5. 主体档案怎样写与修订

综合输入包含本主体有效正式记忆、相应原始事件、有效整合关系、仍有依据的旧认识及 `jobId`。输出只接受：

```js
{ claims: [{
  id: 'stable-claim-id',
  kind: 'pattern',             // pattern | lesson | question
  nature: 'inference',         // inference | subjective
  text: '有范围、可修订的认识及必要的反例说明',
  memoryIds: ['actual-memory-id'],
  sourceRefs: ['actual-event-id']
}] }
```

ID必须来自本轮实际交付；每项记忆须有被引用来源，每项来源须属于所引记忆。主观认识还须有助手原始表达。**这些是结构和依据绑定检查，不证明认识的语义正确。** 长期倾向、反例、任务完成与否仍需宿主判断和模型评测，不能把一次成功写成永久性格。

每次选材预算最多100条有效记忆、1000条来源事件、200000字符输入（含可用旧认识）、100个历史版本和100份历史工作单，超限返回 `needs_review`。它是小规模参考实现，尚无大型资料库的主题分片、历史压缩或自动归档运维。`selfProfile` 选项可设置 `timeoutMs / maxMemories / maxEvents / maxChars / maxHistory`；不会授权替换主体身份。

新认识保存版本、完整输入指纹及各记忆／来源指纹，旧版留在权威状态。有相关订正或来源撤回时，档案可标为 `stale`，只排除受影响的认识，其他有效条目照常进入上下文。撤回不是彻底擦除，原有保存与历史处置见[来源协议](SOURCE_PROVENANCE.md)。原经历与当时感受保留，不因后来归纳被改写。SOUL、MIND始终不由此任务自动重写。

## 6. 中断与结果未知

- 已冻结回答保存为 `answered` 后中断：下一轮复用该回答发布，不重新判断；提交前再次核对材料指纹。
- 调用超时、抛错或进程在 `inflight` 中退出：保持未决，不自动再调用。回调收到 `signal`；宿主负责真正取消或查询提供商，JS超时不能强行终止外部工作。
- 宿主用传入的 `jobId` 对账，确认旧请求已经结束后调用 `agent.reconcileSelfProfile({ jobId, status: 'completed', output, receipt }, at)`，沿相同工作单校验并发布已存在回答。
- 仅在提供商明确确认未完成／已取消时，可用 `status: 'not_completed'` 和非空 `receipt` 释放未决工作，下一轮才允许重新生成。这个接口相信宿主凭据，不会自行查询提供商；不能凭超时猜成未完成。
- 来源错配、非法JSON和材料超限保留明确状态；不加格式修复模型重试。合法的死进程短锁可恢复，仍存活或无法核实的锁不抢占。

## English implementation boundary

The local `MemoryComponent` implements stable trusted-host registration, empty identity/self provisioning, reconnection, private per-agent stores, three persistent maintenance lanes and authored entries and material-triggered synthesis. It reuses one host task runner for extraction, archival, integration and synthesis. Profiles retain evidence fingerprints and history; stale claims are excluded from request data. Saved answers resume without regeneration, while unknown work requires explicit host reconciliation with the original job ID.

Run `npm run example:component` for a synthetic multi-agent flow with a real child-process restart and deterministic request consumer. This validates program wiring, not model semantics or a live Hermes request. The Hermes plugin supplies host wiring; the bare component does not provide network authentication, shared-memory ACLs, automatic legacy import, full vector search or large-library partitioning. Keepalive and dynamic MIND writeback remain outside the core chain.
