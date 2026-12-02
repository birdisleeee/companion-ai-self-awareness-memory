# 合成模型评测记录 / Synthetic model evaluation

日期：2026-12-02。材料全部来自[公开合成案例](evaluation/fixtures.mjs)；案例中的 2032 年日期是模拟来源时间。没有使用私人消息、原部署记忆或生产任务。

## 三轮记忆测验

- 模型：`gpt-6.1-sol`，Codex CLI `0.171.0-alpha.13.2`，客户端默认推理设置与约束 JSON 输出。每次为独立、临时的结构化推断，禁用工具；没有给模型标准答案。
- 入口：实际 `MemoryRuntime`、`createMemoryHost` 与 `requestParts()`。三轮逐次写入合成来源、提取、归档、整合、重新打开磁盘状态，再做长期读回。
- 实际完成 11 次模型调用：提取 2、归档 3、整合 3、分组读回 3。读回排除 `recentEvents`，保留实际检索到的记忆、关系及其原消息来源。不是把全部原话直接塞回题目。
- 下表对应最终宿主桥与任务预设的一轮完整测量。另保留改进前同案例的一轮完整测量，答题同为 15/15；两轮复用同一组题，不合计成独立样本，也不当作保留集。未做跨模型比较或自然长期观察，没有模型之外的消息投递。

| 检查 | 本轮结果 |
| --- | --- |
| 选项正确且引用符合预定证据要求 | 15 / 15 |
| 实际交付所需来源的题 | 12 / 12；不把无必需来源的题当召回成功 |
| 未知控制题错误给出确定答案 | 0 / 4 |
| 后来换标签识别为 `updates` | 找到；未错标为 `corrects` |
| 明确承认旧气味记录有误识别为 `corrects` | 找到；未错标为 `updates` |
| 旧原话、已保存记忆正文 | 保留，逐轮核对一致 |
| 无新增用户消息的第三轮 | 提取为空闲，实际归档一条自身回想，未依附候选 |
| 自身记忆观察 | 共保存两条带来源的主体记忆；数量只是观察，不作为指标 |
| 同一时间再次维护 | 没有追加模型任务 |
| Keepalive、动态反思、兴趣运行目录 | 未创建，不参与本测验 |

这些分数只描述这 15 道有限选项合成题。它们不意味着开放式回答、每句归档正文、所有分类或主观体验均通过，也不是整个架构的普遍事实准确率。

## 人工检查与分类定向测验

改进前的人工审查发现：两条主体记忆区分了自身理解与用户想法，没有把自己的感受归给对方，也没有补写未提供的讨论经过；但一条计划取消记录使用经历三段，“我的感受”段主要重复计划状态。该条事实没有答错，写作与分类仍需要改进；答题满分不能掩盖这个问题。

[巩固预设](templates/memory-consolidation.md)明确：纯事实、偏好和计划进度优先用相应类别；没有要留下的自身经历时，不强套三段，也不用保存器评语填充感受。允许选择、暂不记录或以后修订，不强求情绪表达。

使用同一批合成归档输入、同一模型做定向检查：三条输出分别为 `knowledge / profile / commitment`，计划取消保留为已取消、未去、未订票，未再套感受段；变化与纠错的区别、过敏情况未知均保留。

实际保存还暴露了模型草稿名与旧记忆 ID 相撞的问题，保存器拒绝了该次提交，没有覆盖旧记忆。[宿主桥](engine/memory-host.mjs)按冻结批次与草稿名生成最终记忆 ID；程序回归覆盖跨批次同名、同批重复拒绝、旧 ID 共存与订正读回，定向模型输出回放也实际保存成功。回放不算新增模型语义测验。

完成这两项改进后，另用新目录对最终实现完整复跑三轮，结果就是上表。逐条阅读最终九条记忆：计划取消归为 `commitment`，事实条目没有硬套感受段；两条主体记录仍保留自己的感受或暂定理解，没有代替用户表达想法。整轮模型复跑与程序检查分开记录；本地程序检查共 158 项通过。

## 未完成尝试与证据边界

另有适配器处理客户端警告时中断、定向调用超时和上述定向保存被拒的记录；这些均未形成完整语义成绩，原始失败记录另存本地，没有用它们计算成功率或覆盖成成功。各次测验使用独立目录。

本仓只保留经过检查的方法、合成案例和这份摘要。完整报告包含逐题答案、引用、关系、主体记忆及调用回执，留在仓库外供本地复核；不公开原始客户端日志或真实环境标识。采用者应按[评测说明](EVALUATION.md)用自己的宿主复跑，并保留所有失败。

下一步扩展评测应增加独立保留案例、开放式回答人工审查和更长的多轮积累；本次没有测混合/向量检索、大规模性能或真实长期体验，不能据此宣称优于其他架构或证明意识。

## English

On 2026-12-02, a complete run of the final implementation used `gpt-6.1-sol` through Codex CLI `0.171.0-alpha.13.2`, default client reasoning settings, constrained JSON output and tool-disabled ephemeral inference. All sources were invented. The actual memory runtime and host bridge made 11 completed model calls over three phases; persisted state was reopened and short-term `recentEvents` excluded from recall probes. Gold answers were never supplied to the model. An earlier completed baseline also scored 15/15 on the same probes; repeated probes are not independent or held-out samples.

Results: 15/15 correct options with expected delivered evidence; 12/12 evidence-requiring probes had their required sources retrieved; 0/4 unknown controls produced false certainty. Both change-versus-correction relation checks were correct. Original source and memory texts remained intact; an assistant-only phase archived a self-selected reflection without candidates. No companion wake loop or external delivery was used.

Baseline manual review found a plan-status record whose feeling section mostly repeated facts. Classification guidance was clarified. Targeted storage validation also caught a model draft-ID collision; the host now derives final version IDs from the frozen batch and draft name. Regression tests cover repeated topics across batches, duplicate drafts within a batch and legacy records. A recorded-output contract replay committed the targeted model result without overwriting history; replay is not another model measurement.

The final implementation was then rerun end to end with a fresh directory, producing the scores above. Manual review of its nine records found the cancelled plan stored as commitment, and two subjective records preserving ownership of feelings or tentative understanding. The program suite passed 158 tests. Interrupted, timed-out and rejected attempts remain externally retained and are not counted as completed semantic scores.

This is a small finite-choice synthetic measurement, not a general factual-accuracy rate, open-ended quality guarantee, hybrid-retrieval comparison, natural longitudinal study, or consciousness evidence. Generated reports and raw client logs remain outside the source tree; reproduce with your own host and retain failures.
