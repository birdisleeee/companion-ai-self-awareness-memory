# Companion Memory：Hermes 插件

## 中文

这是一个供已有 Hermes Agent 使用的记忆组件。ZIP 自带 Node 内核、空白模板和四阶段接线，整理时沿用宿主的模型与凭据，可能产生费用。每个私人 profile 拥有独立的库。**同一 profile 中的普通会话跨窗口、跨入口共用记忆。** 多个使用者请分开 profile。

### 安装和第一次验收

**先选可用的宿主。** 接口基准为 Hermes 官方 [固定提交](https://github.com/NousResearch/hermes-agent/tree/838e3ff73f2b39372ab6cbc33a026622c78ab468)。另一个可查的官方源码版本是 [Git 标签 v1.1.2](https://github.com/NousResearch/hermes-agent/tree/v1.1.2)。请遵从所选版本的 Python 要求。PyPI 的 `hermes-agent==0.19.0` 缺少系统分区、卸载和配置接口，即使显示 enabled 也无法加载。版本号本身无法判定兼容性。

1. 使用配套的 `companion-memory-v0.3.1.zip` 和同名 `.sha256`，正式发布包见 [GitHub Releases](https://github.com/birdisleeee/companion-ai-self-awareness-memory/releases)。先用 `sha256sum -c companion-memory-v0.3.1.zip.sha256` 或 PowerShell 的 `Get-FileHash companion-memory-v0.3.1.zip` 核对外部摘要。解压到临时目录。
2. 在解压位置，**用运行 Hermes 的那个 Python** 执行下方预检。检查 Node.js 20+、包内文件和宿主接口。出现 `compatible: false` 时先看 `missing`。若缺整个 Hermes 模块，先核对解释器。只缺部分接口时再查 Git 版本。不会自动升级环境。

```sh
python -B companion-memory/manage.py preflight
```

3. 预检通过后，将整个 `companion-memory` 文件夹放入目标 profile 的 `plugins/`，确认存在 `plugins/companion-memory/plugin.yaml` 和 `core/`。选中同一 profile 执行 `hermes plugins enable companion-memory`，按照宿主提示重载。
4. 新会话输入 `/companion-memory doctor`。检查 `registered` 里有 3 个工具、2 个钩子和 1 个命令。若为 null，宿主没有提供可核验的注册表。命令不存在时检查 profile、预检和加载日志。若能看到命令却不能使用工具，检查当前会话实际暴露的 `companion_memory` 工具集与权限。部分会话会经 `tool_search` 延迟展示工具，可以先按工具名查找，再测试调用。
5. 用一段可丢弃的虚构对话做试验，输入 `/companion-memory maintain`，再看 `/companion-memory status`。选**已实际保存**的一条经历，重启或换窗后用 `companion_memory_browse` 展开，再用 `companion_memory_source` 按 `sourceRefs` 核实原话。无适合的材料时，Agent 可以不写经历或档案。

| 在 `progress` 里看什么 | 能确认什么 |
| --- | --- |
| `sources` | 仍有效的原文数量。另看 `pendingSources` 了解还有几条在等交付 |
| `savedMemories`、`experiences`、`selfRecords` | 正式记忆总数、经历数、自身记录数。后两类可以重叠。草稿另看 `core.counts.pendingCandidates` |
| `profileVersion` | 当前成长档案版本。用 browse 的 profile 集合核对实际条目 |
| `lastContextPrepared` | 最近一次给宿主准备了非空资料。确认模型实际收到的内容，还要核对宿主本次请求中的 `companion_memory_data` |

**启用时提示下载失败。** Hermes 的包管理器首次启用可能还要下载托管 Python 和依赖。预检只检查当前解释器、接口和包内文件。若启用命令失败，先确认宿主安装完整、当前 profile 正确、依赖源可达，或请管理员预先准备运行环境，再重试启用。不要把 enabled 当作加载证明，也不要为排错关闭依赖检查。离线运行 `manage.py doctor` 前，先让宿主在该 profile 成功加载插件并执行一次状态命令。

升级前请停用旧插件并备份私有数据。替换代码目录后在原 profile 重新启用。保留尚待核对的回执，遇到卡住的批次按下文处理。未经来源映射的旧库不会被自动导入。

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

在线和离线 doctor 里的 `sourceHistory` 分别显示输入和回复最近一次错误的原因、发生时间及恢复时间。超过 40000 字、缺少稳定身份和同一编号内容冲突会分别报告 `HOST_SOURCE_BUDGET_EXCEEDED`、`HOST_TURN_ID_REQUIRED` 和 `HOST_SOURCE_ID_CONFLICT`。同方向新的成功采集可以恢复当前状态，之前漏掉的文字不会自动补录。

这里只保存钩子实际交付的用户文字和最终助手文字，不抓取历史数据库、工具结果或整段 `conversation_history`。来源时间是插件接收时间，不冒称平台原始发送时间。图片专有内容、无文字输入、子任务、cron和缺少稳定身份的回调不会被伪装为普通对话来源。完整多媒体、工具事件与细分行动者归属仍需相应来源协议。

MIND作为稳定读取指南加入宿主系统背景分区；记忆和派生档案通过 `pre_llm_call`作为明确标记的数据进入当前请求，不修改过去消息或人格文件。查询工具可以检索自己的记忆、按真实来源ID展开原文。纯搜索只返回命中项，未命中时返回空数组。近期经历与档案通过浏览工具另行查看。

统一核心也支持有主体归属的自身记忆。新助手来源绑定本profile的主体，巩固可保存self条目，当前请求会带有界 `selfMemory`及来源。日记／活动使用可信 `record_own`来源协议；插件尚不自动扫描既有日记目录。可运行源码中的 `npm run example:self`展示流程；将其接入旧库仍需来源与保存适配，不迁走既有资料。

当前宿主的单分区预算为4000字符，插件为附加说明预留空间，将私有MIND限制在3500字符。超限不会截断后冒称已完整加载，`guideStatus`会报告 `budget_exceeded`，需缩短稳定指南后在新会话重载。`prepared`只表示文本已准备，不代替实际请求验收。

### 成长档案和新会话

- 经历巩固可以只存经历，可以在正式 self 或经历上附带 `profile_write`，也可以用 `profile_review: true` 交给后续比较。直接写入绑定同一篇的身份和来源。另行比较只送选中材料、有限上下文和相关修订，允许没有结论。
- 主请求读回当前档案简版、自己的记录、最多六个近期经历入口和相关命中。资料按预算缩减，简版可按编号展开。`companion_memory_browse` 支持 `collection` 取 `moments / self / profile`，按 `query` 搜全文、按 `offset / limit` 翻页、按 `id` 取正文。原始事件另用 `companion_memory_source`。撤回后不会再从本库提供已撤回来源，历史宿主消息按宿主策略处理。
- `profile.md` 是从版本账目生成的可读文件。手改后 `profileViewConflict` 为真，档案更新暂停。先另存修改，再把冲突文件移到私有备份区并重载，待核实内容通过正式来源重新归档。切勿删除整个数据目录。

### 操作与配置

```text
/companion-memory doctor    故障、建议、当前注册和进度
/companion-memory capture-off  停止新采集，保留既有记忆读取和整理
/companion-memory capture-on   恢复此后的采集
/companion-memory status    初始化、待交付来源、未决工作及维护状态
/companion-memory maintain  明确执行一次四阶段维护
/companion-memory due       只执行当前到期工作
/companion-memory flush     补交已经保存的来源
/companion-memory pause     暂停后续维护，保留记录与查询
/companion-memory resume    恢复维护
```

默认每 15 分钟检查一次增量提取，每天 02:00 做经历巩固，每小时检查知识整合。主体档案综合由材料触发。使用 `plugins.entries.companion-memory.settings` 配置各项。

| 设置 | 默认值 | 用途 |
| --- | --- | --- |
| `embedding_model` | 空 | 仅填写可信本机服务已经提供的模型名。留空只使用 BM25 |
| `embedding_port` | 11434 | 本机回环端口，服务需支持 OpenAI 格式的 `POST /v1/embeddings` 和数组输入 |
| `embedding_min_score` | 0.65 | 语义命中最低余弦相似度，取值大于 0 且不超过 1 |
| `monthly_review` | `false` | 可选月度回顾。当日巩固成功且无待处理档案工作时，从新增自身材料中最多选八篇，每个本地月份至多登记一次。允许安静结束 |
| `timezone` | `UTC` | 三通道调度时区，安装者按所在地设置 |
| `auto_maintenance` | `true` | 首次接收有效文字后启动主体自己的维护周期 |
| `maintenance_interval_seconds` | `60` | 每10至3600秒检查到期工作；无新增有效材料不等于必须调用模型 |
| `task_timeout_seconds` | `45` | 宿主单次判断超时，1至120秒 |
| `recall_max_chars` | `8000` | 保留完整JSON及记录的召回预算，1000至16000字符 |
| `allow_other_memory_provider` | `false` | 明确选择与另一外部提供者共存 |

**检索的隐私边界。** BM25 搜索全部有效记忆。显式设置嵌入模型后，每次查询和自动召回会把查询前 2000 字及最近 128 条有效记忆各自前 512 字交给本机服务。只选择可信且不会转发资料的服务。插件不带权重、不使用代理或密钥、不跟随重定向。语义排序与 BM25 采用倒数排名融合，来源变化使旧排名失效。服务异常回退 BM25。宿主内的 `retrieval` 显示最近一次排名状态和覆盖量。关闭采集也停止后续向量请求。

**撤回指定原文。** 先展开来源核实编号，在包目录执行 `python -B manage.py --profile-home PROFILE revoke --source-id ID --confirm`。撤回后原文和依赖它的内容退出后续有效读取。审计记录、宿主历史、已有请求和备份可能仍有原文。以上开关和撤回只作用于这个插件。

配置变动按宿主重载规则生效，不在运行中静默切换主体。暂停是停止下一轮维护，不强行取消已经发出的提供商请求；卸载时停止自有循环与桥进程。

四类判断都有私有持久回执：同一输入已经返回的回答先保存再交付核心，提交重试复用该回答；结果未知时，此主体的后续维护等待对账，来源记录和检索仍可继续。不会因重启或核心重试自动再调用模型。状态给出 `unresolvedTasks`和核心档案工作身份。算力提供商超时不能证明它没有完成任务。

### 出错时按状态处理

看 `doctor` 的 `health`、`issues`、`unresolvedTasks` 和 `nextAction`。在 `core.checkpoints` 核对阶段、检查点和最近成功时间，`core.counts.unarchivedSources` 给出尚未归档的有效原文数。离线命令的 `automaticMaintenance` 来自上次加载配置，首次记录前为 null。离线看不到当前线程，`workerRunning` 为 null。宿主内用 doctor 看当前配置。

**收到回答，内容不合格。** 若 `health` 是 `needs_review` 并带有 `ticket`，本批校验失败，后续整理不会反复使用同一份错误回答。原文和旧回答保留。先检查阶段、错误码与模型输出约束，例如巩固结果每条都需要 `candidateIds` 数组。修正原因后，由可信本地操作员用当前票据授权一次重新判断。重判可能计费，命令本身只改变待处理状态。在同一 profile 运行 `/companion-memory maintain` 处理原批，再运行一次处理积压，核对计数。遇到再次失败需重新检查。旧票据无法重复使用。没有票据的故障应按提示检查来源、档案冲突或存储。

```sh
python -B /path/to/plugin/manage.py --profile-home /path/to/profile doctor
python -B /path/to/plugin/manage.py --profile-home /path/to/profile retry-invalid --ticket TICKET --confirm
```

**不确定模型是否完成。** `outcome_unknown` 会暂停后续判断。按任务编号向提供方查证，每笔分别处理。不要用猜测的结果解除等待，也不要手动删除账本。原调用未结束时先等回执。只有确认完成、取消或未执行后才做对账。



```sh
python -B /path/to/plugin/manage.py --profile-home /path/to/profile status
python -B /path/to/plugin/manage.py --profile-home /path/to/profile reconcile --receipt-file /private/provider-receipt.json
```

私有回执文件包含 `taskId / status / receipt`；`status`为 `completed`时再带原任务实际 `output`，明确未完成或已取消才使用 `not_completed`。`output`是任务契约内的输出，不是整个SDK响应或密钥配置。主体档案会按原任务关联的 `jobId` 对账。另填的编号须与原任务匹配。该入口相信操作员的真实查询凭据，不自动查询提供商，也不能把猜测写成成功。工作结果已知但格式／语义不合格时交人工审阅，不自动发起“修复”生成。

每个安装主体的数据在其自己的 `$HERMES_HOME/companion-memory/`：来源队列、稳定主体身份和 `data/`内的正式记忆、档案及调度账目。它们不在插件代码目录中。不同profile复用的是组件，真实内容各自独立；本插件不自动迁移旧库，不提供跨主体共享服务。

使用宿主的插件禁用／卸载命令移除代码，数据保留在上述私有目录。重新安装后沿原身份恢复；另建真正的新主体应使用新的独立Hermes profile，不通过改显示名认领旧档案。

## English

Use the matching `companion-memory-v0.3.1.zip` and its SHA-256 checksum. See [releases](https://github.com/birdisleeee/companion-ai-self-awareness-memory/releases) for published builds. Extract into a temporary directory. Run `python -B companion-memory/manage.py preflight` with the Python interpreter used by Hermes. Use Node.js 20+ and the Python version required by your Hermes checkout. Reference [official commit](https://github.com/NousResearch/hermes-agent/tree/838e3ff73f2b39372ab6cbc33a026622c78ab468). PyPI `hermes-agent==0.19.0` lacks required APIs.

Copy the folder into your private profile's `plugins/`. Confirm `plugins/companion-memory/plugin.yaml` exists. Run `hermes plugins enable companion-memory` in that profile and reload. Inspect `/companion-memory doctor` in a fresh session for three tools, two hooks and a command. Initial activation can require the official package manager to download a managed Python and dependencies. In an offline setup, have the host environment provisioned before enabling. A passed preflight cannot confirm activation. Check tool exposure on the actual request. Some sessions discover tools through `tool_search`. Online and offline doctor reports include `sourceHistory` with the last error and recovery times per hook. A later success clears that active error without backfilling missed text. Use separate profiles for different users. The existing model may incur charges. Use a disposable conversation, run `/companion-memory maintain`, check `progress` for active sources, memories, experiences and profile version, then reopen a saved record and verify its original source after restart. `lastContextPrepared` shows preparation. Inspect the host request for actual inclusion.

**Operator recovery.** In the plugin folder run `python -B manage.py --profile-home PROFILE doctor`. Offline automatic maintenance reports the last loaded setting and worker activity is unknown. When `needs_review` includes a ticket, check the stage and error first. Use `python -B manage.py --profile-home PROFILE retry-invalid --ticket TICKET --confirm` to authorize a single fresh judgment. Run maintenance and check the backlog again. Old receipts survive. For `outcome_unknown` check the original task with the provider first. Use `reconcile --receipt-file FILE` only with verified taskId, status, receipt and the original output if completed.

**Privacy and retrieval.** `capture-off` stops future recording and optional embeddings. Existing recall and maintenance continue. `pause` stops future maintenance. Use `capture-on` or `resume` independently. Operator command `python -B manage.py --profile-home PROFILE revoke --source-id ID --confirm` withdraws an active source and dependent records from future readback. Private audit history, host logs and backups can remain. Search returns matches only. Default BM25 covers all active memories. Setting `embedding_model` opts into sending the query and up to 128 recent memory excerpts to a trusted loopback embeddings endpoint on `embedding_port` (default 11434). It uses cosine ranking, a configurable `embedding_min_score` and reciprocal rank fusion. Unavailable embeddings fall back to BM25.

A consolidation decision can retain an experience alone, attach `profile_write` for direct publication, or request `profile_review` for bounded comparison. New sessions receive a budgeted brief. Use `companion_memory_browse` to search and page through moments, self records and current profile claims, then expand originals via `companion_memory_source`. The `monthly_review` setting defaults to false. When enabled it selects up to eight new records once per local month after a successful archive slot. A manual profile edit suspends profile publication.

This **general Hermes plugin** adds memory to an existing agent without replacing the agent or silently changing `memory.provider`. Build a self-contained directory with `node tools/build-hermes-plugin.mjs --output <profile-home>/plugins/companion-memory`, then enable `companion-memory` in that same profile. This uses Hermes directory-plugin discovery; a remote install or catalog listing is not provided. Node.js 20+ and the verified Hermes interfaces are required; older hosts are not implicitly supported.

Trusted pre/post-turn hooks durably record delivered text under stable session/turn/role IDs. Readback is bounded data in the current request; the stable MIND guide uses a host system-prompt section. One profile-owned maintenance loop calls the existing extraction, archival, integration and conditional self-profile stages. All judgments use host-owned `ctx.llm`, with no extra model keys or user-written judgment callbacks. Persistent vector indexes, tool/multimedia evidence and legacy-library migration are outside this preview.

Runtime data lives outside the plugin code, under the owning profile's `companion-memory` directory. Hook replay, process restart and source handoff reuse stable IDs. Unknown judgments are held for reconciliation. Disable/uninstall stops plugin-owned work and preserves private data. `pause` stops future maintenance while recording/search continue. Synthetic program and host-wiring checks are distinct from real model semantics and production acceptance.

All four host judgments have durable response receipts. Returned answers are reused after delivery interruption; unresolved work holds that profile's maintenance rather than triggering another model call. A trusted local operator can use `manage.py` with a private provider receipt to reconcile the original task. The plugin never obtains a credential from that receipt, never queries a provider automatically, and does not treat a timeout as proof of non-completion.
