# 资料卡标题：[留空]

用于长期记忆与知识库中的人物、实体、主题、项目或知识资料。空字段是填写位置，不是可直接提交的有效资料。

```yaml
stableId: ""
kind: ""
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

`stableId` 不随标题或文件路径改变。`subjectRefs` 指向这份资料涉及的对象，`author` 指向记录作者，二者可以不同。`author.type` 填 `agent` 或 `person`。

`sourceRefs` 只填真实原始来源身份；引用其他资料卡放在 `links`，每项注明 `relation` 与 `targetId`。认识性质填 `reported / observed / subjective / inference`；资料状态填 `active / superseded / withdrawn / archived`。这些标签不证明外部行为已完成。

## 这份资料描述什么

[留空；对象、范围与适用情境]

## 有依据的内容

[留空；具体内容对应原始来源，区分来源报告、材料观察与推断]

## 时间与变化

[留空；发生时间、记录时间与适用时间分开，注明变化或订正所承接的旧资料身份]

## 相关资料

[留空；人物、实体、项目或经历的稳定引用；需要时再读实际正文]

## 不确定与待核实处

[留空；不凭摘要补全未知事实]

## 保存凭据

[留空；由保存程序写入或关联真实提交结果，不由生成文本宣称成功]
