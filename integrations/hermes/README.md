# Companion Memory：Hermes 插件

## 中文

这是已有 Hermes Agent 的长期记忆插件，采用通用插件接口，不替换整个 Agent，也不自动选择或替换 `memory.provider`。插件附带同一份 Node 记忆内核，不要求安装者手写提取、归档、整合或档案综合回调。

本插件面向经过核对的官方源码接口。它依赖 `ctx.llm.complete_structured`、稳定 `turn_id`、系统背景分区、通用插件钩子及卸载清理；较旧 Hermes 缺少这些接口时不能直接安装。具体验证版本与证据见仓库的 `HERMES_PLUGIN_ACCEPTANCE.md`；缺少相应接口的版本需要适配。Node.js需要20或更新版本。

### 安装发布包

1. 为一个可信使用者选择独立的 Hermes profile。确认现有模型可用，且运行 Hermes 的环境能执行 `node --version`，版本至少 20。同一 profile 内所有纳入的普通会话共用该库，包括来自不同聊天入口的会话。不要把一个私人库挂在多人共用的 profile 上。
2. 从 [GitHub Release](https://github.com/birdisleeee/companion-ai-self-awareness-memory/releases/tag/v0.3.0) 下载 `companion-memory-v0.3.0.zip` 和同名 `.sha256` 文件，校验后解压。把整个 `companion-memory` 文件夹放进目标 profile 的 `plugins/`。确认第一层能看到 `plugin.yaml`、`__init__.py` 和 `core/`。
3. 在同一 profile 中执行 `hermes plugins enable companion-memory`。按 Hermes 提示完成依赖准备和重载。新会话输入 `/companion-memory status`。首次应看到独立主体、空档案和四个检查点。模型整理沿用现有账户，可能产生调用费用。
4. 正常交流后等待到期整理，或输入 `/companion-memory maintain` 主动完成一轮。查看 `status` 中各阶段结果、`pendingProfileWork` 和 `unresolvedTasks`。只要没有合适材料，成长档案就可以保持空白。换窗后用 `companion_memory_browse` 查看已保存的经历或当前档案，沿 `sourceRefs` 展开实际原话。

升级前先停用旧插件，保留私有数据并结清未决工作，换入新代码目录后再启用。未经来源映射的旧库不会被自动导入。

### 从源码构建（可选）

从完整参考工程构建一个自包含的插件目录，输出位置必须在源码之外且为空：

```sh
node tools/build-hermes-plugin.mjs --output /path/to/your/profile/plugins/companion-memory
hermes plugins enable companion-memory
```

输出路径选该主体实际 `$HERMES_HOME/plugins/companion-memory`，启用命令也在同一profile执行。这是官方支持的目录插件安装方式；当前不提供远端目录安装或插件目录上架。按 Hermes 提示重载或重启后，在新会话使用；系统规则按宿主缓存约定随新会话加载。不要把源码中的 `integrations/hermes` 子目录直接安装，因为内核在上级目录；先构建，把内核一并纳入包。构建器拒绝覆盖非空目录，升级前保留旧包，不覆盖私人数据。

不需要新的模型密钥。维护任务通过官方 `ctx.llm`使用该主体已有模型与宿主管理的凭据；一次任务可能包含多个物理请求，费用遵从宿主实际调用，不承诺“一次维护只调用一次模型”。本地测试使用合成回答替身，未产生真实模型调用。

其他外部 `memory.provider`已启用时，默认拒绝同时激活，以免出现两套不明职责的写入与召回。确实需要共存时，安装者在本插件设置中明确启用 `allow_other_memory_provider: true`，并自行划定权威保存与重复注入范围。原生 Hermes 便签仍由宿主管理。

### 自动运行的链路

```text
Hermes pre_llm_call（本轮原始文字、稳定会话与turn_id）
  → 私有持久来源队列 → 核心原始事件 → 有预算的记忆召回
  → 宿主把资料临时装入本轮请求
Hermes post_llm_call（实际最终回复）
  → 同一工作身份的助手原文保存

主体自己的后台维护周期
  → 已到期的提取 / 完整回读归档 / 归档后整合
  → 依据变化时综合主体档案 → 后续请求读取
```

来源按宿主的会话、turn_id及角色确定稳定编号；相同回调重放不会重复保存，同样文字出现在另一次真实turn仍是新事件。队列先持久化再交给核心；进程在交付和确认之间退出后，可以沿原身份补交。

单条文字来源限40000字符，不静默截断。超限、身份缺失或来源冲突时保留明确的状态错误，当前回调不入库；Hermes自己的原会话不被改写，需按相应来源适配流程处理。不要把这种失败说成已经完成记忆保存。

这里只保存钩子实际交付的用户文字和最终助手文字，不抓取历史数据库、工具结果或整段 `conversation_history`。来源时间是插件接收时间，不冒称平台原始发送时间。图片专有内容、无文字输入、子任务、cron和缺少稳定身份的回调不会被伪装为普通对话来源。完整多媒体、工具事件与细分行动者归属仍需相应来源协议。

MIND作为稳定读取指南加入宿主系统背景分区；记忆和派生档案通过 `pre_llm_call`作为明确标记的数据进入当前请求，不修改过去消息或人格文件。查询工具可以检索自己的记忆、按真实来源ID展开原文。召回仍为参考内核的词法机制，不等于已经打包BM25或嵌入服务。

统一核心也支持有主体归属的自身记忆。新助手来源绑定本profile的主体，巩固可保存self条目，当前请求会带有界 `selfMemory`及来源。日记／活动使用可信 `record_own`来源协议；插件尚不自动扫描既有日记目录。可运行源码中的 `npm run example:self`展示流程；将其接入旧库仍需来源与保存适配，不迁走既有资料。

当前宿主的单分区预算为4000字符，插件为附加说明预留空间，将私有MIND限制在3500字符。超限不会截断后冒称已完整加载，`guideStatus`会报告 `budget_exceeded`，需缩短稳定指南后在新会话重载。`prepared`只表示文本已准备，不代替实际请求验收。

### 成长档案和新会话

- 经历巩固可以只存经历，可以在正式 self 或经历上附带 `profile_write`，也可以用 `profile_review: true` 交给后续比较。直接写入绑定同一篇的身份和来源。另行比较只送选中材料、有限上下文和相关修订，允许没有结论。
- 主请求读回当前档案简版、自己的记录、最多六个近期经历入口和词法命中。资料按预算缩减，简版可按编号展开。`companion_memory_browse` 支持 `collection` 取 `moments / self / profile`，按 `query` 搜全文、按 `offset / limit` 翻页、按 `id` 取正文。原始事件另用 `companion_memory_source`。撤回后不会再从本库提供已撤回来源，历史宿主消息按宿主策略处理。
- `profile.md` 是从版本账目生成的可读文件。手改后 `profileViewConflict` 为真，档案更新暂停。先另存修改，再把冲突文件移到私有备份区并重载，待核实内容通过正式来源重新归档。切勿删除整个数据目录。

### 操作与配置

```text
/companion-memory status    初始化、待交付来源、未决工作及维护状态
/companion-memory maintain  明确执行一次四阶段维护
/companion-memory due       只执行当前到期工作
/companion-memory flush     补交已经保存的来源
/companion-memory pause     暂停后续维护，保留记录与查询
/companion-memory resume    恢复维护
```

在 `plugins.entries.companion-memory.settings` 配置：

| 设置 | 默认值 | 用途 |
| --- | --- | --- |
| `monthly_review` | `false` | 可选月度回顾。当日巩固成功且无待处理档案工作时，从新增自身材料中最多选八篇，每个本地月份至多登记一次。允许安静结束 |
| `timezone` | `UTC` | 三通道调度时区，安装者按所在地设置 |
| `auto_maintenance` | `true` | 首次接收有效文字后启动主体自己的维护周期 |
| `maintenance_interval_seconds` | `60` | 每10至3600秒检查到期工作；无新增有效材料不等于必须调用模型 |
| `task_timeout_seconds` | `45` | 宿主单次判断超时，1至120秒 |
| `recall_max_chars` | `8000` | 保留完整JSON及记录的召回预算，1000至16000字符 |
| `allow_other_memory_provider` | `false` | 明确选择与另一外部提供者共存 |

配置变动按宿主重载规则生效，不在运行中静默切换主体。暂停是停止下一轮维护，不强行取消已经发出的提供商请求；卸载时停止自有循环与桥进程。

四类判断都有私有持久回执：同一输入已经返回的回答先保存再交付核心，提交重试复用该回答；结果未知时，此主体的后续维护等待对账，来源记录和检索仍可继续。不会因重启或核心重试自动再调用模型。状态给出 `unresolvedTasks`和核心档案工作身份。算力提供商超时不能证明它没有完成任务。

可信本地操作员核对原任务后，可使用包内管理入口，不通过记忆文本或模型工具授权：

```sh
python -B /path/to/plugin/manage.py --profile-home /path/to/profile status
python -B /path/to/plugin/manage.py --profile-home /path/to/profile reconcile --receipt-file /private/provider-receipt.json
```

私有回执文件包含 `taskId / status / receipt`；`status`为 `completed`时再带原任务实际 `output`，明确未完成或已取消才使用 `not_completed`。`output`是任务契约内的输出，不是整个SDK响应或密钥配置。主体档案可再带 `jobId`立即完成核心对账；仅有宿主任务回执时，下轮会恢复已保存的档案回答。该入口相信操作员的真实查询凭据，不自动查询提供商，也不能把猜测写成成功。工作结果已知但格式／语义不合格时交人工审阅，不自动发起“修复”生成。

每个安装主体的数据在其自己的 `$HERMES_HOME/companion-memory/`：来源队列、稳定主体身份和 `data/`内的正式记忆、档案及调度账目。它们不在插件代码目录中。不同profile复用的是组件，真实内容各自独立；本插件不自动迁移旧库，不提供跨主体共享服务。

使用宿主的插件禁用／卸载命令移除代码，数据保留在上述私有目录。重新安装后沿原身份恢复；另建真正的新主体应使用新的独立Hermes profile，不通过改显示名认领旧档案。

## English

Download `companion-memory-v0.3.0.zip` from the [release](https://github.com/birdisleeee/companion-ai-self-awareness-memory/releases/tag/v0.3.0), verify the SHA-256 file, then extract the single folder into your private Hermes profile's `plugins/`. Confirm `plugins/companion-memory/plugin.yaml` exists. Run `hermes plugins enable companion-memory` in that profile, reload as directed, and check `/companion-memory status` in a new session. Sessions share a profile's memory. Use separate profiles for different users. The host model may incur charges. Use `maintain` to run one cycle, or leave the host running for scheduled checks.

A consolidation decision can retain an experience alone, attach `profile_write` for direct publication, or request `profile_review` for bounded comparison. New sessions receive a budgeted brief. Use `companion_memory_browse` to search and page through moments, self records and current profile claims, then expand originals via `companion_memory_source`. The `monthly_review` setting defaults to false. When enabled it selects up to eight new records once per local month after a successful archive slot. A manual profile edit suspends profile publication.

This **general Hermes plugin** adds memory to an existing agent without replacing the agent or silently changing `memory.provider`. Build a self-contained directory with `node tools/build-hermes-plugin.mjs --output <profile-home>/plugins/companion-memory`, then enable `companion-memory` in that same profile. This uses Hermes directory-plugin discovery; a remote install or catalog listing is not provided. Node.js 20+ and the verified Hermes interfaces are required; older hosts are not implicitly supported.

Trusted pre/post-turn hooks durably record delivered text under stable session/turn/role IDs. Readback is bounded data in the current request; the stable MIND guide uses a host system-prompt section. One profile-owned maintenance loop calls the existing extraction, archival, integration and conditional self-profile stages. All judgments use host-owned `ctx.llm`, with no extra model keys or user-written judgment callbacks. The bundled core remains lexical retrieval; full vector search, tool/multimedia evidence and legacy-library migration are outside this preview.

Runtime data lives outside the plugin code, under the owning profile's `companion-memory` directory. Hook replay, process restart and source handoff reuse stable IDs. Unknown judgments are held for reconciliation. Disable/uninstall stops plugin-owned work and preserves private data. `pause` stops future maintenance while recording/search continue. Synthetic program and host-wiring checks are distinct from real model semantics and production acceptance.

All four host judgments have durable response receipts. Returned answers are reused after delivery interruption; unresolved work holds that profile's maintenance rather than triggering another model call. A trusted local operator can use `manage.py` with a private provider receipt to reconcile the original task. The plugin never obtains a credential from that receipt, never queries a provider automatically, and does not treat a timeout as proof of non-completion.
