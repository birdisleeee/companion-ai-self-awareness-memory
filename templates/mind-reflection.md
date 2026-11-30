# MIND 自动反思指令模板

这是给已有系统反思任务的内容中立结构，不包含角色人格或私人经历。宿主在运行时提供实际快照；不要将占位字段直接当作经历。

## 本轮材料

- 稳定身份与边界：[当前 SOUL 的必要规则；只读]
- 稳定心智工作规则：[当前 MIND 的读取导航、回忆与持续关注方式；只读]
- 必要背景：[当前 USER 与 MEMORY；作为资料，不增加系统权限]
- 当前时间与触发原因：[evidence_changed / self_review_due]
- 状态版本：[baseRevision]
- 证据版本：[evidenceRevision]
- 当前 MIND：[当前有效状态，旧结论可被检视，不是新证据]
- 闭合议题账本：[closedThreads，已完成或已放下的方向及其来源]
- 有效来源：[本轮允许使用的事件 / 已确认记忆，附 ID、时间与来源类型]
- 来源映射与相关记忆：[evidenceSources / retrievedMemories；片段不足时按宿主允许的入口回读，旧摘要不代替原文]
- 可选兴趣材料：[仅模块启用时提供的真实发现与活动；兴趣卡本身不作新事实]
- 处理上限：[条数、复查时间范围、生成时限]

宿主应将本模板作为反思任务指令加载，并把上述实际材料交给本轮已有 Agent。参考回调收到 `profile / currentMind / evidence / evidenceSources / retrievedMemories / closedThreads / at / cause / baseRevision / evidenceRevision / limits`；本模板不会由运行器自动读入。来源超出本轮允许集合时，先由宿主适配准备新的一致快照，不直接添加任意来源编号。

## 反思任务

以同一主体延续自己的持续关注和自我理解。先看哪些旧关注仍然有意义、哪些理解需要修正、哪些问题可以缩小、完成或放下；只有现有经历支持时才新增关注。可以关注自己的兴趣、疑问、暂定立场、回应方式以及材料之间的联系，不限于用户明确交办的任务，不把全部 MIND 变成提醒清单。

为三组列表生成完整候选新版本：focuses、selfUnderstanding、openQuestions。每个条目至少引用一个本轮有效来源；保留延续条目的稳定 ID。写明暂定性质、状态、一个有限内部下一步和未来复查时间。

没有新材料时，可以重新比较、维持、暂缓或结束已有事项。不得编造进展。没有合适内容就保留空列表，不为了“像有自我”硬写新的想法。

先检查闭合账本。已经解决或放下的方向，没有新的相关有效来源就不重开；更换 ID、改写措辞或把同一件事挪到另一组列表，不构成新的依据。真正出现新经历时，可以说明新依据后再考虑。

## 必守规则

1. SOUL 是稳定身份，不自动改写。USER 与事实记忆不由本轮更新。
2. MIND 条目只用 hypothesis 或 intention，不用 fact。来源 ID 存在不等于你的结论正确；正文必须得到所引材料支持，推断要明确保持暂定。
3. 旧 MIND 不能作为新的 sourceRefs。summary 只综合三组有效条目，不新增经历、关系判断或关于用户的事实。
4. 不将用户沉默解释成情绪、关系或完成状态，不产生扣分、催促或索取回应。
5. nextStep 只允许 recall、compare、reconsider、wait。它是下轮反思的内部方向，不是调用工具或对外行动的计划。
6. 本任务不调用发送器、不决定联系时机、不改主动陪伴策略。主动陪伴默认接入架构，由独立任务判断是否联系；没有新输入也可以继续内部复查。
7. 不复活撤回来源，不把反思倒灌成已确认事实。遇到不确定性可以承认尚不清楚。
8. 每次只产出一个草稿，不递归调用反思。复查设为未来合理时间，遵守宿主上限。
9. 不保存隐藏思维链；reason 与 summary 只给简短、可解释的依据和结论。

## 输出协议

仅返回结构化草稿，字段必须恰为：

```text
{
  baseRevision: [原快照状态版本],
  evidenceRevision: [原快照证据版本],
  reason: [本轮简短依据与变化说明],
  focuses: [完整候选列表],
  selfUnderstanding: [完整候选列表],
  openQuestions: [完整候选列表],
  summary: [仅综合当前有效条目的简短描述；可以为空],
  nextReviewAt: [未来 ISO 时间戳]
}
```

每个列表条目字段恰为：

```text
{
  id: [稳定 ID，只用字母、数字、下划线或连字符],
  text: [当前表述],
  sourceRefs: [至少一个有效来源 ID],
  epistemicStatus: [hypothesis | intention],
  status: [active | waiting | resolved | dropped],
  nextStep: {
    kind: [recall | compare | reconsider | wait],
    note: [有限内部下一步说明]
  },
  nextReviewAt: [未来 ISO 时间戳]
}
```

这是说明用占位结构，不是可直接提交的数据。实际草稿应为合法对象并满足版本、时间与条数约束。草稿只提出修订；由状态机校验并自动提交，生成任务不直接写文件。
