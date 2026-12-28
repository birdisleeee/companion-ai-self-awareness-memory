# 给独立 Agent 的配置与接线说明

新接入统一组件与服务时，从 [SERVICE_SETUP.md](SERVICE_SETUP.md) 开始：固定Agent/self、四阶段检查点、私有进程协议和未知结果恢复。下文保留底层兼容接线。For new unified integrations, start with the service guide; lower-level wiring remains available.

当前推荐的最小采用是一个主要Agent及其[自身记忆入口](SELF_MEMORY.md)：自己的日记／活动也进入同一提取与巩固流程，self条目和跨经历派生档案分开。先运行 `npm run example:self`。多Agent协作不是启动前置条件。

**交付定位：外部记忆库构建与治理。** Hermes 用户可先采用[目录插件](integrations/hermes/README.md)，无需自行编写四类判断回调，先核[兼容与验收范围](HERMES_PLUGIN_ACCEPTANCE.md)。下文是其他宿主或直接嵌入 `MemoryRuntime` 的接线说明；需要注册及主体档案时，采用[统一组件](COMPONENT_SETUP.md)。

默认每个Agent绑定独立私有存储与固定作用域。主体实体入口和 `self`导航见[主体与视角](MEMORY_SUBJECTS.md)；注册参数属于 `MemoryComponent.connectAgent()`，不是 `MemoryRuntime` 构造器的新参数。不同Agent不要共用同一快照再仅靠正文中的自称区分“我”。

统一组件托管多个主体时，首次接入与重连按[初始化协议](AGENT_ONBOARDING.md)路由到各自逻辑实例。组件可以创建最小人物卡与空self；基础 `MemoryRuntime` 保持单作用域行为。生成目录不代表真实来源、模型任务和请求加载已经接通。

从这里开始即可，不需要了解任何原部署、角色或聊天历史。目标是在你已有的 Agent 中接入记忆积累机制，保留你自己的交互入口和认知能力。

本方案最初在基于 Hermes Agent 的系统中设计和实践；来源框架与运行依赖分开。本仓库的 Node.js 参考内核不依赖 Hermes，也不要求采用者使用它。自行搭建或使用其他框架的 Agent，可沿下文接口接入；跨框架适配不等于现成插件，其他语言的实现边界见“分发与语言选择”。

## 框架适配边界

公共机制和权威数据契约由通用内核承担，框架差异放在适配器。接入另一个Agent框架时，映射可信主体身份、实际来源与编号、已有判断入口、请求资料装配和维护生命周期；保留同一套来源、记忆版本、主体档案与恢复规则。不要把Hermes的类、配置结构或钩子名称变成其他宿主必须实现的接口。当前Hermes桥是一个可复用案例，其他框架的现成适配器与兼容验收仍需分别补齐。

需要搭建自己的实现、审查架构或整理可发布工程时，可另用[build-agent-memory skill](skills/build-agent-memory/SKILL.md)；仅接入本工程不要求先安装 skill。

## 1. 先选对入口

| 项目 | 基础记忆版 |
| --- | --- |
| 入口 | `memory-runtime.mjs` 的 `MemoryRuntime` |
| 默认配置 | `config/default.json` |
| 宿主桥 | [example/existing-agent.mjs](example/existing-agent.mjs) 的 `attachMemory` |
| 判断适配 | `createMemoryHost({ directory, runTask })` 将一个已有任务入口映射为三种判断 |
| 调度 | `MemoryScheduler`：`extract / archive / integrate` 三通道 |
| 稳定 MIND | 私有目录 `profiles/mind.md`，由宿主实际加载 |
| 数据 | 仓库外的私有运行目录，不提交 Git |
| 不需要的接口 | `reflect / compose / deliver / lookupDelivery / target` 均不是基础记忆版的必需项 |

Keepalive 是主动唤醒或陪伴层，位于记忆链之外。基础版可在没有它、没有独立动态反思、没有任何对外消息通道时完成保存和读回。`runtime.mjs` 是另选的陪伴扩展参考，不要用它替代上述默认入口。

## 2. 先运行不联网的完整样例

需要 Node.js 20 或以上，在本仓库执行：

```sh
npm run example
```

这会从零创建临时私有目录，使用明确标记的合成消息和确定性判断替身，完成：

```text
双方原话 → 候选提取 → 完整回读、自主经历归档
        → 整合已保存资料 → 后来订正 → 关系和来源保存
        → 重启 → 读回旧记录及新订正 → 实际装入模拟宿主请求
```

预期输出包含 `memoryOnly: true`、`ownExperience: true`、`correctionLoadedAfterRestart: true`、三个记忆通道，以及反思/投递目录均未创建。它不调用模型或消息通道，结束后清理其合成临时目录。

这证明工程链路，不代表真实模型的理解质量。不要把合成材料导入你自己的正式记忆。

### 分发与语言选择

| 用法 | 交付边界 |
| --- | --- |
| 下载仓库运行 | 可直接执行程序检查和离线示例；模型语义另行验收 |
| 已有 Node Agent | 导入宿主桥，接已有 `runTask`、来源记录、请求加载与调度 |
| 本地 npm 安装 | 可用 `npm pack --ignore-scripts` 生成包，再在已有项目执行 `npm install /your-package.tgz`；在仓库外生成包并检查打包清单 |
| 从 npm 注册表按包名安装 | 当前未发布；`private: true` 防止意外注册表发布，不禁止本地包安装 |
| Python 等其他语言 | Hermes已提供Python到Node的本地桥，其他Python宿主可参考其有界协议；未提供独立的原生Python记忆引擎或网络服务，JS模块不能直接导入Python |

导入库不等于已接通认知和资料入口。采用者保留已有模型服务，实际接线后按[语义评测](EVALUATION.md)分别报告检索遗漏、错误确定、引用和整合类型；不可把示例替身当作自己的真实判断器。

## 3. 你只需准备这些已有能力

1. 仓库外的私有 `directory`，以及固定 `scope`。不要把两者交给模型决定。
2. 能取得双方实际消息原文、稳定消息ID、会话ID和来源时间的记录入口。
3. 一个已有的结构化任务执行函数 `runTask(request, { signal })`，用于阅读材料和给出判断。
4. 将记忆资料实际装入聊天请求的钩子，以及已有的定时任务入口。

不需要另开一套聊天应用。这里不规定模型供应商或要求重新接入模型。

## 4. 一个任务入口，三种判断

`createMemoryHost` 会读取私有四背景和对应任务预设，向 `runTask` 提交：

```text
request.task         extract | archive | integrate
request.instructions SOUL、MIND、当前任务指令
request.background   USER、MEMORY，作为背景资料
request.data         本轮真实输入、来源、范围和进度
options.signal       取消信号，转交已有 Agent 的调用链
```

`runTask` 返回解析后的对象或纯 JSON 字符串。不要返回 Markdown 代码围栏；结构和来源错误会被拒绝。

| task | 真实输入 | 返回与预设 |
| --- | --- | --- |
| `extract` | 固定页的用户原话和真实身份 | 候选数组；[提取预设](templates/memory-extraction.md) |
| `archive` | 完整双方原文、候选、相关旧资料入口 | 正式记忆数组，可无候选自主补记；[巩固预设](templates/memory-consolidation.md) |
| `integrate` | 已保存的新记忆、相关旧记忆及双方原文 | `{"links": []}`，保存相关、变化或订正说明；[整合预设](templates/memory-integration.md) |

最小提取归档可只提供前两种判断；要运行完整三段整理链，就实现 `integrate`。三个任务可复用同一个已有 Agent，不等于建立三个新模型。没有依据时可返回空数组或空关系，不为完成任务编故事。

使用 `createMemoryHost` 时，`archive` 返回的 `id` 是本批草稿名，宿主桥依据冻结批次和草稿名生成最终记忆 ID：同批重试稳定，不同批次同名不撞旧版本。同批重复名仍会被拒绝。整合必须引用输入中已经保存的最终 ID，不能从主题名猜 ID。直接实现 `host.archive` 时，采用者自行提供这个版本身份保证；原消息 `sourceRefs` 始终保持原身份，不随记忆 ID 变换。

## 5. 接上已有宿主

[attachMemory](example/existing-agent.mjs) 是可导入的实际桥接函数，不会启动后台或网络请求：

```js
import { attachMemory } from './example/existing-agent.mjs';

const bridge = attachMemory({
  directory: yourPrivateDataDirectory,
  scope: 'companion',
  // 这里适配你已存在的任务接口；不是仓库新增的供应商API。
  runTask: (request, { signal }) => yourExistingAgent.runStructuredTask(request, { signal }),
  schedulePolicy: { timezone: yourHostTimezone }
});
```

`yourPrivateDataDirectory / yourExistingAgent / yourHostTimezone` 是宿主已有变量。具体请求角色格式由宿主适配；保留指令与资料层次，并遵守取消信号。

### 每轮真实交互的顺序

```js
bridge.recordEvent(incomingEvent); // 先保存本轮实际 user 原话
const parts = bridge.requestParts(incomingEvent.text);
// 宿主把 parts 实际加载后，用自己的正常聊天入口生成回复。
// 随后保存真实发出的 assistant 原话：
bridge.recordEvent(actualAssistantEvent);
```

事件字段为 `id / sessionId / role / at / text`。`id / sessionId` 符合 `^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,159}$`；时间使用带时区的来源时间。重复导入保持同一身份与同一内容；不要每次随机换ID，也不要用入库时间冒充旧消息时间。没有平台ID时使用宿主持久映射，见[来源协议](SOURCE_PROVENANCE.md)。

### 实际加载哪些部分

- `parts.instructions`：稳定 SOUL、MIND，进入宿主可信工作规则层，保持单份。
- `parts.background`：USER、MEMORY，作为明确背景资料。
- `parts.memoryData`：相关记忆、整合关系、原文来源与近期交互，作为资料进入当前请求，不升级为系统权限。

`requestParts()` 只准备数据。你必须验证实际请求确实收到它；仅返回、打印或缓存不算完成加载。MIND 指引按需查询与查证，不是自动改写的心智状态文件。

## 6. 调度三条整理通道

已有定时器周期调用 `await bridge.runDue(now)`，例如每分钟检查一次。策略见[基础调度配置](templates/memory-scheduler-policy.json)。

```text
extract → archive → integrate
```

各通道有自己的时槽、租约和回执，同槽不重复执行。`bridge.maintain(at)` 用于手动跑一次有界整理，不用无状态 `setInterval(runtime.tick)` 代替持久调度。

默认时区 UTC、提取每15分钟、归档每日02:00、整合每小时检查；这是公开参考节奏，可按宿主调整。整合只接收真实保存的增量，无新工作不会调用判断。宿主定时器是整理任务调度，不是 Keepalive 或对外联系循环。

## 7. 归档后整合做到什么

基础实现把工作单、冻结判断、关系、回执和游标保存在同一权威文件 `memory/memory-state.json` 的 `integration` 中。保存中断后复用已经冻结的判断；原文或依据失效时拒绝旧方案。关系方向为新记录指向旧记录，类别是 `related / updates / corrects`。

查询旧记忆时会带出有效的相关更新及来源。原经历和当时感受保留，不整篇覆盖；关系类型和来源编号有效不证明语义判断正确。当前实现服务小型资料库，提供关系与订正说明；健康同日融合、项目业务字段合并、外部文件写回和大规模混合检索仍按[领域协议](POST_ARCHIVAL_INTEGRATION.md)接入。

## 8. 你应交付的验收结果

- 真实输入、助手原话和正式记忆能沿稳定编号回读。
- 没有候选承接时，主体仍能自主保留有来源的经历与感受。
- 新旧记忆经整合可一起找到；重启后订正仍在，旧原文保留。
- 冻结保存重试不重新调用判断；来源撤回后无效关系不继续使用。
- 实际请求加载稳定 MIND 与记忆资料，原始消息未被预取附文污染。
- 基础运行目录没有 `mind/ / proactive/ / interests/`，不需要发送目标或反思回调。
- 相同调度槽重复执行不重复调用工作，正文和来源不进入公开仓库。

最后运行 `npm test`、`npm run example`、`npm run verify` 和发布扫描。记录“程序通过”“实际交付”“实际使用”“语义质量”各自的证据，不能互相代替。

## 9. 按需接扩展

[混合检索](HYBRID_RETRIEVAL.md)、[自动联想记忆](ASSOCIATIVE_MEMORY.md)、[动态反思](MIND_LOOP.md)、兴趣和主动陪伴分别选择。基础链不依赖它们。另选 `CompanionRuntime` 时使用 `config/companion-extensions.json` 及其扩展调度策略；它的投递缘由依赖动态关注，不能据此反推基础版也需要该模型。
