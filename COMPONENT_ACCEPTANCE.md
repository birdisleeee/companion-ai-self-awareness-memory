# 本地统一组件验收 / Local component acceptance

本页覆盖 `MemoryComponent` 的本地参考实现，不代表 Hermes 插件或任何生产迁移验收。全部资料从零合成；不使用私人消息、真实人物档案、工具回执或服务凭据。

## 程序与接线验收

| 检查 | 已验证范围 |
| --- | --- |
| 完整测试 `npm test` | 205项，包括20项组件测试及原内核、调度、可选扩展和发布扫描器回归 |
| 多主体示例 `npm run example:component` | 两个已有实体引用、第三个空的新主体；四阶段保存、订正、版本2及真实子进程重启 |
| 主体路由 | 重连与同名不同身份、初始化中断、未知读取不开户、两个真实进程竞争注册收敛为一个身份 |
| 来源和版本 | 外来来源拒收、生成期间来源变化拒收、订正后受影响的旧认识暂停使用、撤回不继续注入、旧版本和当时感受保留 |
| 判断与恢复 | 相同材料不重做、已保存回答继续发布、超时保持未知、同工作单宿主对账、确认未完成后允许新生成、非法JSON不作模型重试 |
| 实际请求资料 | 合成宿主消费者实际接收规则／背景／记忆数据及档案，另一主体标记未进入该请求 |
| 统一服务 `npm run example:service` | 私有进程管道的双Agent四阶段、各自self、订正及重启；9项服务检查另覆盖强停恢复、跨主体回答拒收、冻结回答复用、阶段检查点和同调度账目 |
| 主要主体self `npm run example:self` | 自身日记／活动进入同一提取和巩固，正式self记录、修订、原话保留、真实重启与实际请求消费；18项self程序检查，另有Hermes自身记录读回与预算裁剪检查 |
| 基础路径兼容 `npm run example` | 三段整理、订正后重启读回、同槽去重；不创建动态MIND或主动联系状态 |

以上在 Windows、Node.js 24 的本地环境验证；未据此声明 Linux/macOS 或所有文件系统、并发规模都已验收。小规模快照和文件短锁的预算、停止条件及宿主职责见[组件说明](COMPONENT_SETUP.md)。

## 交付检查

发布检查覆盖显式文件白名单、本地链接、JSON、凭据与私人路径模式，以及暂存文件和可达Git内容。实际源码包包含组件入口、综合预设、示例和手册；仓库外解压后运行多主体示例通过。Hermes适配另见[插件验收](HERMES_PLUGIN_ACCEPTANCE.md)。模式扫描不等于对任意隐私的数学证明，仍须审阅新增材料的来源；示例和测试均为新造合成内容。

## 仍须分别验收

- **真实模型语义**：本轮组件判断器为确定性替身，不证明模型能正确理解反例、区分行动归属或形成恰当的长期认识；既有模型评测也不能自动算作新档案阶段的成绩。
- **真实宿主接线**：实际模型任务、双方消息／工具来源、自然聊天上下文、安装／启用／卸载与版本兼容须由宿主插件另验。合成请求消费者不是实际 Hermes 请求。
- **领域与规模**：细分作者／行动者、原生工具事件、跨主体共享策略、既有文件库迁移、大库分片、历史压缩和真实混合向量检索仍需相应适配。

## English

The local suite covers 205 tests, including 20 component tests. Synthetic examples exercise isolated owners, identity reuse, an empty newcomer, all four stages, correction, source withdrawal, revision history, a real child-process restart and a deterministic host request consumer. Unknown synthesis outcomes are held for trusted reconciliation rather than blindly regenerated. No external model, message transport or production data is involved in these new checks. This is program-level acceptance on Windows/Node.js 24. See the [Hermes plugin checks](HERMES_PLUGIN_ACCEPTANCE.md) for host integration and the limits of the synthetic tests.
