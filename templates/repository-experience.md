# 经历标题：[留空]

用于保存一次有来处的经历。主体自己的感受、理解与愿望是写作重点；“发生了什么／我的感受／我需要记住的”分别写清，不预填固定感想。原始事实、作者感受和暂定理解分别表述。空字段是填写位置，不表示已经发生或已被确认。

```yaml
stableId: ""
kind: "experience"
subjectRefs: []
author:
  id: ""
  type: ""
sourceRefs: []
epistemicStatus: ""
occurredAt: null
recordedAt: ""
validFrom: null
validTo: null
revision: 0
supersedes: []
status: ""
links: []
```

`subjectRefs` 表示经历涉及谁或什么；`author` 表示谁在记录与表达感受。认识性质填 `reported / observed / subjective / inference`，作者自己的感受标为 `subjective`，不替其他对象断言内心状态。若一份记录包含不同认识性质，应分段标明或拆为相互引用的记录。

`sourceRefs` 必须回到真实原话、材料或实际回执。稳定资料间的关联放在 `links`（`relation / targetId`），不以旧摘要或主观状态替代原始来源。状态填 `active / superseded / withdrawn / archived`。

## 发生了什么

[留空；真实情境、角色、经过与时间。无法确定发生时刻时注明，不用归档时刻补成事实]

## 我的感受

[留空；这是写作重点。作者自己的感受、理解或愿望，保持主体归属与暂定性质；可以是回读后新形成的理解，不要求先有同样的原话]

## 我需要记住的

[留空；愿意留下的具体内容、理由，以及与其他资料的关联]

## 后来怎样理解

[留空；新的真实来源、新的理解时间、被修订的结论。不要把后来才知道的事改写成当时已知]

## 来源与保存凭据

[留空；原始来源入口、范围和真实提交结果；来源撤回后同步失效相关摘要、引用和索引]
