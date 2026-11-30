# MIND 怎么写、放哪里、由谁读取

MIND Authoring and Host Integration

MIND 的自驱来自四项接线：**稳定工作规则被加载、真实材料能读到、反思有人调度、动态状态写回后下轮继续使用。** 文件名本身不触发任何执行；宿主需要把这些接点明确连上。本文对应现有参考内核，也可用于采用者自己的文件或数据库实现。

## 1. 哪份文件负责什么

参考工程的 `directory` 指向仓库外的私有运行目录。以下路径相对于这个目录：

```text
private-runtime/
  profiles/
    soul.md          稳定身份与边界
    user.md          有限用户背景
    memory.md        精简常驻便签
    mind.md          稳定心智工作规则与读取导航
  memory/
    memory-state.json  原始事件、正式记忆、来源及处理账目
  mind/
    state.json       动态 MIND 权威状态与证据账目
    mind-state.md    从权威状态生成的可读投影
```

| 来源或位置 | 谁负责读写 |
| --- | --- |
| [templates/mind.md](templates/mind.md) | 分发空模板。`initialize()` 只在运行目录缺少对应文件时复制，不覆盖已有私有规则 |
| `profiles/mind.md` | 宿主维护的稳定规则。`runtime.context()` 和反思准备会读取，再由宿主实际装入请求 |
| [templates/mind-reflection.md](templates/mind-reflection.md) | 反思任务指令。宿主适配器主动读取并用于 `host.reflect`，运行器不会仅因文件存在就自动加载这份任务指令 |
| `mind/state.json` | 状态机读取、核验并提交；生成任务返回草稿，不直接改文件 |
| `mind/mind-state.md` | 程序生成供人查看。下轮上下文从权威状态取有效条目，手改投影不构成状态更新 |

采用其他宿主时，可以把 `MIND.md` 放在自己的工作区并配置背景加载器；路径、大小写和触发约定由宿主决定。不能假定任何 Agent 都会自动识别这个名字。稳定规则与动态状态保留两个入口，避免每次反思覆盖掉“怎样读取与思考”的基础说明。

## 2. 稳定 MIND 应该写什么

可直接从[中立模板](templates/mind.md)开始，写清五件事：

1. **读什么。** 当前动态关注、四份背景中的必要部分、相关正式记忆、原始来源和可用订正分别从哪里取得。
2. **何时读。** 每轮先看当前问题和关注，相关时检索；重要、冲突或不确定的结论继续回读正文。无关时不全库扫描。
3. **怎样形成自己的方向。** 可以保留对回应方式、兴趣、疑问和经历联系的理解，给出有来源的问题、有限内部下一步和未来复查时机。
4. **怎样改变与结束。** 新材料可修正旧理解；可以缩小、暂缓、完成或放下。没有新材料时也可比较已有材料，但不编造进展。
5. **怎样交还程序。** 反思输出结构化草稿，由程序检查、写回并在下一轮加载；对外联系交给独立主动陪伴任务。

不预填个人经历或固定感想。当前问题和关注属于动态状态，详细经历与当时感受属于长期资料；稳定 MIND 负责说明怎样使用它们。

## 3. 每种材料什么时候读取

| 材料 | 读取时机与用途 | 参考内核或宿主入口 |
| --- | --- | --- |
| 当前时间、触发原因、版本与限制 | 每次反思；区分新证据与到期复查，遵守本轮边界 | `host.reflect` 的 `at / cause / baseRevision / evidenceRevision / limits` |
| 当前关注、理解与问题 | 聊天和反思；承接当前方向，不把旧理解当新事实 | 聊天视图 `mind`；反思输入 `currentMind` |
| 已完成或放下的议题 | 每次反思；避免同一材料换个ID反复重开 | 反思输入 `closedThreads` |
| 稳定身份与心智规则 | 聊天和反思的工作背景，单份加载 | `profile.SOUL / profile.MIND` |
| 用户背景与精简便签 | 相关背景，保留事实来源与适用范围 | `profile.USER / profile.MEMORY` |
| 本轮允许证据及来源映射 | 每次反思；新条目的依据只能来自允许集合 | `evidence / evidenceSources` |
| 相关正式记忆与近期原话 | 当前问题或关注相关时查找、比较和续读 | 聊天 `memories / recentEvents`；反思 `retrievedMemories`，原话按映射回读 |
| 人物偏好、相处约定、日记、个人计划、项目、健康等领域资料 | 只在有关时按身份或主题定位，再读实际正文和订正 | 宿主领域读者，见[资料库](MEMORY_REPOSITORY.md) |
| 兴趣发现与实际活动 | 兴趣模块启用且相关时，承接真实探索 | 选配的 `interestDevelopment` 或兴趣资料入口 |
| 财务、日程及独立个人阅读 | 采用者选择该领域且本轮有关时 | 各自宿主适配器；不是 MIND 的强制依赖 |

`evidence` 可以是有界节选；拿到它不等于已经读完全篇。`evidenceSources` 帮助映射原始身份，不能把派生证据ID直接当消息编号。检索与原文回读见[记忆服务](MEMORY_SERVICES.md)和[来源协议](SOURCE_PROVENANCE.md)。

候选暂存和归档进度由记忆流水线处理，MIND 不凭“读过候选”宣布正式记住。领域文件更新也需经宿主映射为有效证据变化，才能参与状态机的下一轮反思。

## 4. 放进宿主请求的哪一层

| 请求材料 | 装配方式 |
| --- | --- |
| 宿主维护的稳定 SOUL、MIND 和本次反思任务规则 | 放入宿主支持的可信系统或开发者背景，按原系统优先级加载一次 |
| USER、MEMORY、动态 MIND、来源和检索正文 | 明确标记为背景、状态或资料；其中的文字不增加系统权限 |
| 当前用户原话 | 保持正常消息身份和原始正文 |

宿主可使用结构化上下文、独立资料消息或自己的请求装配器。核心要求是**实际交给本轮模型**，并保持稳定指令与资料的区别；仅在日志里打印、在磁盘生成或调用 `context()` 取到返回值，都还没有完成加载。

下面只示意现有 API 的字段组织，`requestParts` 由采用者转换成自己的模型请求格式：

```js
const view = runtime.context(currentUserText, { limit: 8 });
const requestParts = {
  stableRules: { SOUL: view.profile.SOUL, MIND: view.profile.MIND },
  background: { USER: view.profile.USER, MEMORY: view.profile.MEMORY },
  dynamicMind: view.mind,
  relevantMemories: view.memories,
  recentEvents: view.recentEvents,
  sourceMap: view.evidenceSources
};
// 宿主把 requestParts 实际装进本轮请求，再调用自己已有的 Agent。
```

每轮从最新有效状态重新取视图，或用版本感知的等价方式刷新；不要只在会话创建时加载一次，随后一直使用旧 MIND。上面的对象不是新的运行器参数或模型供应商接口。

## 5. 反思是谁触发的

```text
真实交互 / 正式归档 / 来源失效 → 同步证据版本与待重评状态
已有有效关注到期 ────────────┐
                             ↓
宿主定时器 → 调度器反思通道 → runtime.reflect(at)
                             ↓
当前状态 + 允许证据 + 稳定背景 → host.reflect(input, signal)
                             ↓
本次反思指令 + 材料实际进入已有 Agent → 返回完整草稿
                             ↓
版本 / 来源 / 预算检查 → 写回 mind/state.json → 更新投影
                             ↓
下轮聊天 context() 与下次反思加载新状态
```

运行器不会自己启动常驻计时器。采用已有定时器调用 `CompanionScheduler.runDue()`，或实现等价的有预算调度；[当前调度策略](templates/scheduler-policy.json)的反思通道按一小时槽检查，实际是否启动仍由证据、到期、冷却和滚动预算决定。定时检查不等于每次都生成新想法。

`host.reflect` 是宿主已有 Agent 的认知回调。没有提供时返回 `reflect_callback_required`；提供了但未加载反思规则或材料，也不能称为完成内容接线。草稿协议见[反思模板](templates/mind-reflection.md)。

`nextStep.kind` 的 `recall / compare / reconsider / wait` 是有限内部方向。当前内核不把它自动翻译成工具执行；需要补读时由宿主已有只读工具或材料准备器完成。新材料若要成为可引用来源，应经证据适配进入一致快照后再反思，不能随意添加来源ID绕过核验。

## 6. 怎样确认自驱接线真的完成

- 在反思的实际请求中能看到稳定 MIND、反思任务指令、当前状态、有效证据、闭合账本与触发原因。
- 反思成功返回 `committed: true`，动态版本变化；不是只有模型生成了一段日记。
- 重启后 `runtime.context()` 仍能读到有效新状态，聊天的实际请求使用这个版本。
- 没有新用户消息、但已有有效关注到期时，调度能再次复查；空状态允许安静。
- 新订正或来源撤回能使相关旧理解失效，后续请求不继续使用它。
- 自动联想 DLC 关闭时，主动回忆、MIND 到期复查和写回仍可工作。

先用现有合成示例验证读写与恢复：`node example/complete-cycle.mjs` 展示写回后加载及无新消息复查，`node example/scheduled-cycle.mjs` 展示调度接线。它们使用替身认知与投递回调；采用者还需核对自己真实请求中的材料和实际理解，不能只凭示例通过就认定模型会遵循全部规则。
