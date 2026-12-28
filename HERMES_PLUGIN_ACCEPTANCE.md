# Hermes 插件：交付与验收边界

## 中文

插件版本：`0.3.1`。这是给**已有且可正常运行的Hermes Agent**增加记忆的通用目录插件，安装说明见[插件手册](integrations/hermes/README.md)。它不重建聊天产品，不改变现有模型接入，也不包含任何采用者的私人资料。

### 自行验收

在宿主实际使用的解释器里先运行 `python -B companion-memory/manage.py preflight`。公开 PyPI 包 `hermes-agent==0.19.0` 缺少系统分区、卸载和配置接口。建议按官方 Git 版本和实测接口选择环境。插件启用后务必从新会话运行 `/companion-memory doctor`，核查 3 个工具、2 个对话钩子和命令。模型能否使用工具还取决于当前会话工具集。可以查看宿主实际请求的工具列表，再用一条合成经历测试浏览和展开。单看回复或启用状态无法验证请求内容。

测试覆盖四阶段无效结果的单次重判、超时后暂停下游调用、单独控制采集和维护、无命中查询、撤回来源以及本机向量服务不可用时回退。语义测试用合成向量验证排序协议，真实相关性由所选模型和实际资料决定。

### 已实现

| 职责 | 实际路径 |
| --- | --- |
| 安装目录 | 构建器只复制明确列出的插件与同一份Node内核，扫描后写入空的仓库外目录；附MIT和公共源码文件校验清单 |
| 主体初始化 | 当前Hermes profile的私有目录内持久分配身份，复用已有self和来源账目；不凭会话或显示名称新增主体 |
| 可信来源 | `pre_llm_call / post_llm_call`交付的本轮文字，沿会话、turn_id、角色固定编号，先入持久队列再确认核心保存 |
| 请求读回 | MIND是有预算的稳定系统背景；相关记忆与当前档案作为当前请求数据，保留来源入口，不修改原消息 |
| 判断接线 | 四类任务都复用 `ctx.llm.complete_structured`，SOUL/MIND/任务规则放系统层，来源放资料层；不要求安装者写判断回调 |
| 统一维护 | 主体自己的有界维护周期复用三个持久通道和条件档案阶段；状态、补交、明确维护及暂停入口可用 |
| 中断与未知结果 | 四类宿主判断均先保存回执再交付；相同工作复用回答，未知结果等待可信对账，禁止盲目重新生成 |
| 卸载 | 注册自有清理函数，停止桥与后续维护；核心与来源队列在插件代码目录外保留 |

### 经过核实的宿主范围

- 官方仓库：[NousResearch/hermes-agent](https://github.com/NousResearch/hermes-agent)。
- 固定源码：[838e3ff73f2b39372ab6cbc33a026622c78ab468](https://github.com/NousResearch/hermes-agent/tree/838e3ff73f2b39372ab6cbc33a026622c78ab468)。
- 另在官方 [Git 标签 v1.1.2](https://github.com/NousResearch/hermes-agent/tree/v1.1.2) 的源码上验证加载、保存、重启后读回与卸载保留数据。仅限所测接口和场景。
- 本地加载测试使用 Windows、Node.js 24、Python 3.12.14 的开发依赖环境和 `plugins.isolation: in_process` 模式。实际新装按所选 Hermes 源码的 Python 版本要求准备。
- 接口依据：[通用插件](https://github.com/NousResearch/hermes-agent/blob/838e3ff73f2b39372ab6cbc33a026622c78ab468/apps/docs/content/en/developer-guide/plugins/index.md)、[宿主模型调用](https://github.com/NousResearch/hermes-agent/blob/838e3ff73f2b39372ab6cbc33a026622c78ab468/apps/docs/content/en/developer-guide/plugin-llm-access.md)。不由一个源码快照推断所有旧版或将来版本兼容。

**程序测试与宿主路径分开：**

1. `npm test`：205项Node内核、组件、调度、扩展及扫描器回归。
2. `npm run test:hermes`：Python适配测试，包含实际Node保存与重启、两profile、来源补交、包脱离源码运行、规则分层、回答冻结、未知结果、过期任务及本地操作员对账。
3. `tools/verify-hermes-host.py`：使用固定官方源码的真实发现器、加载器、系统背景分区、pre/post turn触发函数、`PluginLlm`门控及解析、`build_api_messages`和卸载函数。四次判断都使用合成回答，宿主对话测试期间禁止网络，不调用真实模型或消息通道。

第三项实际验证了：四阶段有内容保存 → 下一轮API消息副本带记忆与档案 → 原会话数组不被改写 → 两个原生profile管理器不串来源 → 另起Python和Node进程沿原身份读回 → 官方卸载后私人数据仍在。它使用小型宿主对象驱动上述官方路径，没有把真实模型或一个完整交互Agent回合冒称已经验收。

### 不扩大本轮结论

- 离线验收把解压后的插件目录交给官方加载器。另有可选的安装验收，在一次性的官方源码副本、临时 profile 和空启用列表上调用官方启用命令，允许包管理器下载依赖。使用者应已有可用的 Hermes，完整初装和交互式安装向导不在测试范围。
- 未验收 `plugins.isolation: host` 子进程模式、Linux/macOS、上述快照外的其他 Hermes 版本或长期真实对话。没有自动升级任何现有Hermes实例。
- 原始工具事件、多媒体、独立行动者映射、跨主体共享、既有领域库迁移和完整混合向量检索仍属适配工作；随包 BM25 和可选本机向量检索的范围见插件手册。
- 回执证明接口状态和原始依据绑定，不能证明模型选材、感受表达、反例理解和归纳语义正确。新档案阶段需要单独的真实模型评测，不能套用既有评测成绩。

### 重现检查

```sh
npm test
npm run test:hermes
npm run verify
npm run audit -- --git
python -B tools/verify-hermes-host.py --upstream /path/to/official/hermes-checkout
```

测试发布包时，在最后一条命令加 `--bundle /path/to/unpacked/companion-memory`。另测启用和依赖准备时，加 `--with-pm` 并使用可丢弃的完整官方源码副本，包管理器可能下载工具并生成依赖环境。请勿指向正在使用的安装目录。

最后一项使用兼容的官方开发／测试Python环境与固定源码，不读取采用者现有的Hermes home；自行创建合成临时profile并在结束后清理。`COMPANION_PYTHON`只用于本项目测试启动器选择Python，不是插件运行配置。安装和升级仍遵循宿主的PM及权限机制。

## English

`0.3.1` is a general directory plugin for an existing Hermes agent. It bundles the same Node core, wires delivered text sources and current-request memory, borrows host-owned structured judgments, maintains private per-profile identity/self state and preserves data on uninstall. Durable judgment receipts reuse answered work and hold unknown outcomes for trusted operator reconciliation.

Acceptance uses official commit `838e3ff73f2b39372ab6cbc33a026622c78ab468`, Windows/Node.js 24/Python 3.12.14 and in-process plugin mode. The 205 Node tests and Python adapter tests are separate from the official-host scenario. That scenario exercises real discovery/loading, system sections, pre/post-turn fire sites, the `PluginLlm` facade, API-message assembly, two native profile managers, a fresh-process readback and official uninstall, using four synthetic provider responses with network blocked.

Use `--bundle /path/to/unpacked/companion-memory` to check the ZIP. The separate `--with-pm` path calls the official enable command on a disposable checkout and permits dependency downloads before the offline scenario. Use a fresh copy. Full Hermes bootstrap, real model quality, interactive use, host-process isolation, other versions or platforms, legacy import, tool and multimedia sources and full vector retrieval need separate verification.
