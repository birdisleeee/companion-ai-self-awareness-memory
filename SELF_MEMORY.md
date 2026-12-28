# 自身记忆入口 / Authored self memory

## 中文

本入口让当前Agent把自己的表达、日记和实际活动整理成有依据的自身记忆。它沿用统一服务中的增量提取、经历巩固、知识整合与主体档案综合，各阶段保持原检查点，不新增定时器、模型服务或独立的self数据库。

初次采用先连接一个明确的主要Agent。协作读取、临时维护和工具调用不因此注册新主体，也不自动建立其他Agent的self。多主体扩展不是本流程的前置要求。

```text
本主体的对话、日记、活动记录
           ↓ 实际原文与来源身份
增量提取 → 原候选区 → 经历巩固
                           ↓
              正式记忆中的self条目
                           ↓
              知识整合：关联、变化、订正
                           ↓
              主体档案综合：带依据的暂定概括
                           ↓
              下轮实际请求读回自己的记录
```

### 三层内容

| 内容 | 用途 | 保存位置 |
| --- | --- | --- |
| 原始来源 | 当时说了什么、写了什么、有哪些活动记录 | 原 `events`及可信来源入口；保留日记／活动来源类别 |
| 自身记忆 | 主体选择保留的立场、变化、自述或跨经历认识 | 原 `memories`中的可选 `self`元数据与正文，和归档一起原子提交 |
| 主体派生档案 | 从正式资料综合出的暂定模式、经验和问题 | 原 `selfProfile`，按依据变化失效、修订并保留历史 |

`self/memories.md`是自身记忆的可重建投影，`self/profile.md`是派生档案投影。它们的规范数据仍在原 `memory/memory-state.json`。单独修改投影不能更改规范记录；程序拒绝覆盖同名手写文件。

兴趣认识继续由兴趣模块维护；本入口不复制整套兴趣系统。Keepalive可以产生原始日记，但唤醒、主动联系和投递仍在记忆链外。自我认识不回写SOUL、MIND或用户资料。

### 可信来源与主体归属

统一组件为新助手记录绑定当前 `speakerRef`。自身记忆须引用至少一条身份匹配的实际助手来源，只有用户陈述不能被直接标成自己的表达。旧来源缺作者时保留未知，重交付不会悄悄补署名。

可信宿主可用 `agent.recordOwnEvent({id, sessionId, at, text, kind, reference})`导入实际日记或活动。`kind`为 `diary / activity`，`reference`是稳定、可核对的来源引用；字段不能来自模型选择的作者或任意文件路径。源码不主动扫描私有文件，也不把未执行计划转换成工具成功回执。文件读取范围、身份映射及真实执行证明由来源适配器验证。

私有进程协议使用 `record_own`，`params.events`为上述记录数组；`self_memory`返回当前主体的有界记录及原文、时间和关联。`context`返回 `memoryData.selfMemory`，宿主必须把它作为标明归属的数据装入实际请求。

### 同一归档里怎样保存self

候选或归档输出可选 `selfKind: preference | stance | change | identity`，类别须为 `profile / reflection`，性质为 `subjective / inference`。程序绑定规范记录的 `self.subjectRef / self.authorRef`，输出不能指定另一作者或主体。具体输入输出见[巩固预设](templates/memory-consolidation.md)。

这是有来源的自述或暂定认识，字段和引用通过不代表语义已经证明。一次试验、情绪或计划不能自动成为稳定偏好、永久身份或已经完成的能力；必要时不保留，不要求每轮生成self条目。

与moments一样，自身记忆由主体在框架内自主选材，以自己的角度书写。框架组织身份、时间、来源和认识性质；正文的取舍、标题、叙述顺序和表达方式由主体决定。可以保留感受、愿望、犹豫、矛盾和未定认识，不要求每篇填满“认识、原因、范围、反例、变化”等固定栏目，不预写人格台词，也不以篇幅、情绪强度或成长速度评分。有关范围、反例和不确定如实说明，不为凑结构编造内容。派生档案的综合也保持这一写作原则，现有机器字段与来源校验继续保留。

新的认识新增一条正式记录，再沿原知识整合建立 `updates / corrects`关系。旧文、当时表达和原始来源保持，后来的理解不伪装成过去已经说过的话。源记录撤回时，关联的self条目停止使用，派生档案变为过期；历史文本仍留在原账目。

### 范围与恢复

`MemoryComponent / MemoryService`默认允许用户与本主体助手来源进入增量提取；底层 `MemoryRuntime`继续默认只提取用户来源。自身记忆归属由可信组件绑定，单独给底层运行器填写一个字符串不能代替身份验证。

已准备的旧批次不被追加新的主体输入字段；交付范围保持原状；如果旧模型回执绑定了旧任务预设，升级后会因输入指纹变化停住，须先沿原版本结清或可信对账，不能换工作身份重问。已保存正文后投影失败，可重建投影，不重新调用模型。真实升级前仍须核对已有工作、回执与适配器版本，不能以更换身份跳过未决执行。

读取默认展示最近12条，标记完整／部分覆盖和总量；不是全文库已被完整读取的证明。Hermes预算不足时移除完整条目及其来源，不截断原话，并标记预算限制。真实自身记忆的选材与理解质量需要另外验收。

运行 `npm run example:self`，可在一个全新合成主体中走完日记／活动、self归档、认识修订、跨进程读回和撤回失效，不调用真实模型、不使用任何私人内容。

## English

Authored self records use the existing extraction, consolidation, integration and profile-synthesis chain. They are ordinary committed memories with trusted owner/author metadata, not another database or a timer. Start with one explicitly admitted primary agent; collaboration alone does not create another self.

Own utterances, diaries and activity records keep their source identity and origin. A self record requires an actual assistant source whose trusted speaker matches the current owner. Legacy events without that metadata remain unassigned. User reports and plans do not automatically become the agent's own experience or verified execution results.

The optional `selfKind` describes a preference, stance, change or identity self-report, with subjective or inferential status. Existing knowledge integration relates later records with updates/corrections while preserving earlier prose. Profile synthesis produces a separate, evidence-backed derived view. Withdrawal suppresses active self use and stales the derived profile without erasing history.

As with moments, the agent chooses what to preserve and writes from its own viewpoint within the framework. Identity, time, source and epistemic metadata remain required by the relevant contract; prose, headings and narrative order are the agent's own. Feelings, wishes, hesitation, contradictions and unresolved understanding can remain. Do not require every record to fill a personality questionnaire or score it by length, emotional intensity or growth rate. State relevant limits and uncertainty without inventing material to fill sections. The same authorship principle applies to derived profile synthesis.

Use the trusted `recordOwnEvent` API or private `record_own` pipe method; read through `self_memory` or `memoryData.selfMemory`. The host must verify the external source and actually load the bounded result as data. This reference does not import a legacy repository or silently replace domain writers and hybrid retrieval. `npm run example:self` demonstrates the entire single-primary path with invented records and no model calls.
