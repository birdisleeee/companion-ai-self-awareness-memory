# Companion Memory：Hermes 插件

[中文](#中文) · [English](#english)

## 中文

**[Windows 分步安装](#windows-powershell)** · [延迟工具调用](#延迟工具调用) · [出错时按状态处理](#出错时按状态处理)

这是一个供已有 Hermes Agent 使用的记忆组件。ZIP 自带 Node 内核、空白模板和四阶段接线，整理时沿用宿主的模型与凭据，可能产生费用。每个私人 profile 拥有独立的库。**同一 profile 中的普通会话跨窗口、跨入口共用记忆。** 多个使用者请分开 profile。

### 安装和第一次验收

**先选可用的宿主。** 接口基准为 Hermes 官方 [固定提交](https://github.com/NousResearch/hermes-agent/tree/838e3ff73f2b39372ab6cbc33a026622c78ab468)。另一个可查的官方源码版本是 [Git 标签 v1.1.2](https://github.com/NousResearch/hermes-agent/tree/v1.1.2)。请遵从所选版本的 Python 要求。PyPI 的 `hermes-agent==0.19.0` 缺少系统分区、卸载和配置接口，即使显示 enabled 也无法加载。版本号本身无法判定兼容性。

1. 使用配套的 `companion-memory-v0.3.1.zip` 和同名 `.sha256`，正式发布包见 [GitHub Releases](https://github.com/birdisleeee/companion-ai-self-awareness-memory/releases)。先用 `sha256sum -c companion-memory-v0.3.1.zip.sha256` 或 PowerShell 的 `Get-FileHash companion-memory-v0.3.1.zip` 核对外部摘要。解压到临时目录。
2. 在解压位置，**用运行 Hermes 的那个 Python** 执行下方预检。检查 Node.js 20+、包内文件和宿主接口。出现 `compatible: false` 时先看 `missing`。若缺整个 Hermes 模块，先核对解释器。只缺部分接口时再查 Git 版本。不会自动升级环境。

```sh
python -B companion-memory/manage.py preflight
```

3. 预检通过后，将整个 `companion-memory` 文件夹放入目标 profile 的 `plugins/`，确认存在 `plugins/companion-memory/plugin.yaml` 和 `core/`。选中同一 profile 执行 `hermes plugins enable companion-memory`，按照宿主提示重载。
4. 新会话输入 `/companion-memory doctor`。检查 `registered` 里有 3 个工具、2 个钩子和 1 个命令。若为 null，宿主没有提供可核验的注册表。命令不存在时检查 profile、预检和加载日志。若能看到命令却不能使用工具，检查当前会话实际暴露的 `companion_memory` 工具集与权限。部分会话会延迟展示工具，见[完整调用示例](#延迟工具调用)。
5. 用一段可丢弃的虚构对话做试验，输入 `/companion-memory maintain`，再看 `/companion-memory status`。选**已实际保存**的一条经历，重启或换窗后用 `companion_memory_browse` 展开，再用 `companion_memory_source` 按 `sourceRefs` 核实原话。无适合的材料时，Agent 可以不写经历或档案。

| 在 `progress` 里看什么 | 能确认什么 |
| --- | --- |
| `sources` | 仍有效的原文数量。另看 `pendingSources` 了解还有几条在等交付 |
| `savedMemories`、`experiences`、`selfRecords` | 正式记忆总数、经历数、自身记录数。后两类可以重叠。草稿另看 `core.counts.pendingCandidates` |
| `profileVersion` | 当前成长档案版本。用 browse 的 profile 集合核对实际条目 |
| `lastContextPrepared` | 最近一次给宿主准备了非空资料。确认模型实际收到的内容，还要核对宿主本次请求中的 `companion_memory_data` |

**启用时提示下载失败。** Hermes 的包管理器首次启用可能还要下载托管 Python 和依赖。预检只检查当前解释器、接口和包内文件。若启用命令失败，先确认宿主安装完整、当前 profile 正确、依赖源可达，或请管理员预先准备运行环境，再重试启用。不要把 enabled 当作加载证明，也不要为排错关闭依赖检查。离线运行 `manage.py doctor` 前，先让宿主在该 profile 成功加载插件并执行一次状态命令。

升级前请停用旧插件并备份私有数据。只替换 `plugins/companion-memory/` 代码目录，保留 profile 下独立的 `companion-memory/` 数据目录，在原 profile 重新启用。保留尚待核对的回执，遇到卡住的批次按下文处理。未经来源映射的旧库不会被自动导入。

### Windows PowerShell

先准备 [Node.js](https://nodejs.org/en/download) 20 或以上版本。**已有 Hermes 选 A，首次安装选 B**，然后从第 2 步继续。在同一个 PowerShell 窗口按块执行，遇到错误先停下来检查。示例使用专属的私人 profile。

#### 1A. 已有 Hermes

在平时启动 Hermes 的环境中运行。下面的自动定位适用于 `hermes.exe` 与 `python.exe` 同在一个虚拟环境的 `Scripts` 目录的安装方式。

```powershell
Get-Command hermes -All | Select-Object CommandType, Source
Get-Command python -All -ErrorAction SilentlyContinue | Select-Object CommandType, Source
$Hermes = (Get-Command hermes.exe -ErrorAction Stop).Source
$Python = Join-Path (Split-Path -Parent $Hermes) 'python.exe'
```

如果有多个结果，或者平时通过启动脚本打开 Hermes，请按实际安装位置指定 `$Hermes` 和 `$Python`。例如，在宿主源码目录里使用 `.venv` 时，可以直接取第 1B 步中的两条 `Resolve-Path` 赋值语句。已有环境无需重装。

#### 1B. 首次安装 Hermes

这是一条在 Windows 上验证过的源码安装路径。先安装 [uv](https://docs.astral.sh/uv/getting-started/installation/)，下载 [Hermes 官方 v1.1.2 源码 ZIP](https://github.com/NousResearch/hermes-agent/archive/refs/tags/v1.1.2.zip)，解压到短路径。进入含 `pyproject.toml` 的新目录，确认没有要保留的 `.venv`，再创建[独立 Python 环境](https://docs.astral.sh/uv/pip/environments/)。

```powershell
uv venv --python 3.14 .venv
if ($LASTEXITCODE -ne 0) { throw 'Could not create the Hermes environment.' }
$Python = (Resolve-Path .\.venv\Scripts\python.exe).Path
uv pip install --python $Python -e .
if ($LASTEXITCODE -ne 0) { throw 'Hermes installation failed.' }
$Hermes = (Resolve-Path .\.venv\Scripts\hermes.exe).Path
& $Hermes setup
```

按 Hermes 向导完成模型配置。插件沿用宿主凭据，密钥不要写进插件文件。这里采用可编辑安装，请保留解压的源码目录。官方 Git 标签 `v1.1.2` 的包元数据可能显示 `1.0.6`，请以接口预检和实际注册为准。

#### 2. 确认解释器和目标 profile

`$ProfileArgs = @()` 使用当前 profile。要指定其他已有 [profile](https://hermes-agent.nousresearch.com/docs/user-guide/profiles/)，把该行换成 `$ProfileArgs = @('-p', 'demo')`，将 `demo` 替换为列表中的名称。后面的命令沿用这个选择。

```powershell
node --version
& $Python -B -c "import sys, hermes_cli; print(sys.executable); print(hermes_cli.__file__)"
if ($LASTEXITCODE -ne 0) { throw 'Check your Hermes interpreter.' }
& $Hermes profile list
$ProfileArgs = @()
$ConfigPath = & $Hermes @ProfileArgs config path
if ($LASTEXITCODE -ne 0 -or @($ConfigPath).Count -ne 1) { throw 'Check the profile path.' }
$ProfileDir = Split-Path -Parent $ConfigPath
$ConfigPath
```

核对输出的 Python、Hermes 模块和 `config.yaml` 路径。插件将写入该配置文件旁的 `plugins\companion-memory`，运行数据则保存在旁边独立的 `companion-memory` 目录。若路径不符，先修正解释器或 profile。

如果看到 `install out of sync`，先核对 Hermes 提示的依赖和版本，尤其是当前窗口的 `node --version`。这条提示来自宿主环境检查。用第 3 步的预检判断插件兼容性，用第 4 步的 `doctor` 核对实际注册。

#### 3. 校验安装包并预检

从 [v0.3.1 发布页](https://github.com/birdisleeee/companion-ai-self-awareness-memory/releases/tag/v0.3.1) 下载 `companion-memory-v0.3.1.zip` 和 `companion-memory-v0.3.1.zip.sha256`。用 `Set-Location` 切换到这两个文件所在的目录。GitHub 自动生成的 Source code 压缩包用于阅读和构建源码。

```powershell
$Zip = (Resolve-Path .\companion-memory-v0.3.1.zip).Path
$Expected = ((Get-Content -LiteralPath "$Zip.sha256" -Raw).Trim() -split '\s+')[0]
if ((Get-FileHash -LiteralPath $Zip -Algorithm SHA256).Hash -ne $Expected) {
    throw 'Checksum mismatch. Download both files again.'
}
$Stage = Join-Path $env:TEMP ([guid]::NewGuid().ToString())
Expand-Archive -LiteralPath $Zip -DestinationPath $Stage -ErrorAction Stop
$Plugin = Join-Path $Stage 'companion-memory'
& $Python -B (Join-Path $Plugin 'manage.py') preflight
if ($LASTEXITCODE -ne 0) { throw 'Preflight failed. Check missing interfaces.' }
```

继续前确认输出包含 `compatible: true`、`files: verified` 和空的 `missing` 列表。预检失败时，先查第 2 步的 Python 路径、缺少的接口和 Node 版本。文件校验失败时重新下载配套文件。

#### 4. 首装、启用和验收

```powershell
$Plugins = Join-Path $ProfileDir 'plugins'
$Target = Join-Path $Plugins 'companion-memory'
if (Test-Path -LiteralPath $Target) { throw 'Already installed. Follow the upgrade instructions.' }
New-Item -ItemType Directory -Path $Plugins -Force -ErrorAction Stop | Out-Null
Copy-Item -LiteralPath $Plugin -Destination $Target -Recurse -ErrorAction Stop
& $Hermes @ProfileArgs plugins enable companion-memory
if ($LASTEXITCODE -ne 0) { throw 'Activation failed. Check the Hermes install log.' }
& $Hermes @ProfileArgs chat
```

**首次联网启用在一次 Windows 测试中约用 4 分钟**，其中包含两轮依赖准备，实际耗时取决于网络和缓存。等待命令结束，按宿主提示重载。下载失败时检查网络和依赖源，保留已复制的目录，排除故障后从启用命令重试。

新会话输入 `/companion-memory doctor`。确认注册无误后，聊一段虚构的小故事，再执行 `/companion-memory maintain` 和 `/companion-memory status`。检查上表中的计数。原文已经采集、经历尚未形成是两种不同状态。若已保存经历，换一个会话按下面的步骤核对。

### 延迟工具调用

在聊天里可以直接说「请打开最近一篇经历，按来源逐条核对双方原话」。以下供 Agent 和接入者调试。每行是一项工具名和一次调用要传的 JSON 参数，按顺序等结果，不要当作斜杠命令粘贴到聊天框。

如果会话直接列出三个插件工具，直接把下面各项中的 `arguments` 对象传给对应工具即可。只看到延迟工具入口时，按下表调用。两种入口都看不到时，检查当前 profile、`companion_memory` 工具集和会话权限。

| 步骤 | 工具 | JSON 参数 |
| --- | --- | --- |
| 1. 发现工具 | `tool_search` | `{"queries":["companion_memory_browse","companion_memory_source","companion_memory_search"]}` |
| 2. 核对已发现工具的参数 | `tool_describe` | `{"names":["companion_memory_browse","companion_memory_source","companion_memory_search"]}` |
| 3. 列出一篇已保存经历 | `tool_call` | `{"calls":[{"name":"companion_memory_browse","arguments":{"collection":"moments","limit":1}}]}` |
| 4. 展开所选经历 | `tool_call` | `{"calls":[{"name":"companion_memory_browse","arguments":{"collection":"moments","id":"MEMORY_ID"}}]}` |
| 5. 读取一条原始消息 | `tool_call` | `{"calls":[{"name":"companion_memory_source","arguments":{"source_id":"SOURCE_ID"}}]}` |
| 6. 用虚构关键词搜索 | `tool_call` | `{"calls":[{"name":"companion_memory_search","arguments":{"query":"纸风筝"}}]}` |

工具名以发现结果为准。用列表返回的 `items[0].id` 替换 `MEMORY_ID`。再取详情中 `record.sourceRefs` 的每个编号，逐个替换 `SOURCE_ID`，核对返回的 `role` 和 `text`。只引用实际查到的发言。若列表为空，先查看 `status`，确认测试对话经过整理并保存了经历。不要编造编号。

**注意参数名。** `tool_search` 接收 `queries` 数组，`tool_describe` 接收 `names` 数组，`tool_call` 接收 `calls` 数组。插件的 `companion_memory_search` 才用单个 `query` 字符串。无命中返回 `{"memories":[]}`。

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

**[Windows PowerShell walkthrough](#windows-quick-start)** · [Deferred tool calls](#deferred-tool-calls) · [Operator recovery](#operator-recovery)

This plugin adds memory to an existing Hermes agent. The ZIP includes the Node.js runtime code, blank templates and all four task adapters. Maintenance uses your existing host model and may incur charges. **Sessions in the same profile share memory across windows and channels.** Use a separate private profile for each person.

### Installation and first checks

Use Node.js 20+ and the Python version required by your Hermes checkout. The interface baseline is this [official commit](https://github.com/NousResearch/hermes-agent/tree/838e3ff73f2b39372ab6cbc33a026622c78ab468). Another source option is [Git tag v1.1.2](https://github.com/NousResearch/hermes-agent/tree/v1.1.2). The PyPI package `hermes-agent==0.19.0` lacks required APIs even if the plugin appears enabled.

1. Get `companion-memory-v0.3.1.zip` and its matching `.sha256` file from [Releases](https://github.com/birdisleeee/companion-ai-self-awareness-memory/releases). Check the digest with `sha256sum -c companion-memory-v0.3.1.zip.sha256` or compare the PowerShell `Get-FileHash` result with the checksum file. Extract into a temporary directory.
2. From the extraction directory run `python -B companion-memory/manage.py preflight` with **the Python interpreter used by Hermes**. If `compatible` is false, inspect `missing`. Check the interpreter if the whole Hermes module is missing. Check the checkout if only some APIs are missing.
3. Copy the entire `companion-memory` folder into the target profile’s `plugins/`. Check for `plugins/companion-memory/plugin.yaml` and `core/`. Run `hermes plugins enable companion-memory` in that same profile and reload as directed.
4. In a new session run `/companion-memory doctor`. Look for three tools, two hooks and one command in `registered`. A null value means the host did not expose a verifiable registry. If the command is missing, check the profile, preflight and load logs. If tools are missing, check session permissions and [deferred tool discovery](#deferred-tool-calls).
5. Try a disposable fictional conversation. Run `/companion-memory maintain` and then `/companion-memory status`. The agent may skip material. Once an experience is saved, open it in another session with `companion_memory_browse`, then check the original messages with `companion_memory_source` using its `sourceRefs`.

| Field in `progress` | What it tells you |
| --- | --- |
| `sources`, `pendingSources` | Active original messages and messages awaiting handoff |
| `savedMemories`, `experiences`, `selfRecords` | Saved memories, experiences and self records. The last two may overlap. Check `core.counts.pendingCandidates` for drafts |
| `profileVersion` | Current self-profile version. Browse the profile collection to inspect its claims |
| `lastContextPrepared` | The last time nonempty context was prepared. Check the actual host request for `companion_memory_data` to confirm inclusion |

**If activation fails**, the host package manager may still need to download a managed Python and dependencies after preflight. Check the installation, profile and package sources. For offline use, have the environment provisioned before enabling. Keep dependency checks on. Load the plugin and run a status command in the target profile before using the offline doctor. Both doctor reports include `sourceHistory` with the last error and recovery times per hook. A later success clears the active error without backfilling missed text.

**To upgrade**, disable the old plugin and back up private data first. Replace only `plugins/companion-memory/` and re-enable in the original profile. Preserve the separate `companion-memory/` data directory and any unresolved receipts. Legacy data needs explicit source mapping.

### Windows quick start

Install [Node.js](https://nodejs.org/en/download) 20 or later. **Choose A for an existing Hermes installation or B for a fresh one.** Then continue at step 2. Run one block at a time in the same PowerShell window. Stop on errors and use a dedicated private profile.

#### 1A. Existing Hermes installation

Open the environment you normally use to start Hermes. This shortcut assumes that `hermes.exe` and `python.exe` share a virtual environment’s `Scripts` directory.

```powershell
Get-Command hermes -All | Select-Object CommandType, Source
Get-Command python -All -ErrorAction SilentlyContinue | Select-Object CommandType, Source
$Hermes = (Get-Command hermes.exe -ErrorAction Stop).Source
$Python = Join-Path (Split-Path -Parent $Hermes) 'python.exe'
```

If several launchers appear or you use a wrapper script, set `$Hermes` and `$Python` to the actual executable paths for your installation. For a checkout with a local `.venv`, use just the two `Resolve-Path` assignments in step 1B from the checkout directory. Skip the installation commands.

#### 1B. Fresh Hermes installation

This source installation path was tested on Windows. Install [uv](https://docs.astral.sh/uv/getting-started/installation/), download the [official Hermes v1.1.2 source ZIP](https://github.com/NousResearch/hermes-agent/archive/refs/tags/v1.1.2.zip), and extract it to a short path. Open the new directory containing `pyproject.toml`. Check that there is no existing `.venv` you need to keep before creating an [isolated Python environment](https://docs.astral.sh/uv/pip/environments/).

```powershell
uv venv --python 3.14 .venv
if ($LASTEXITCODE -ne 0) { throw 'Could not create the Hermes environment.' }
$Python = (Resolve-Path .\.venv\Scripts\python.exe).Path
uv pip install --python $Python -e .
if ($LASTEXITCODE -ne 0) { throw 'Hermes installation failed.' }
$Hermes = (Resolve-Path .\.venv\Scripts\hermes.exe).Path
& $Hermes setup
```

Configure the model through the Hermes wizard. Keep credentials in Hermes and out of plugin files. Keep the extracted source directory in place for this editable install. The official Git tag `v1.1.2` may report package version `1.0.6`. Check the interfaces and actual registration.

#### 2. Confirm the interpreter and target profile

`$ProfileArgs = @()` selects the current profile. For a different existing [profile](https://hermes-agent.nousresearch.com/docs/user-guide/profiles/), change that line to `$ProfileArgs = @('-p', 'demo')` and replace `demo` with a listed name. Later commands use the same selection.

```powershell
node --version
& $Python -B -c "import sys, hermes_cli; print(sys.executable); print(hermes_cli.__file__)"
if ($LASTEXITCODE -ne 0) { throw 'Check your Hermes interpreter.' }
& $Hermes profile list
$ProfileArgs = @()
$ConfigPath = & $Hermes @ProfileArgs config path
if ($LASTEXITCODE -ne 0 -or @($ConfigPath).Count -ne 1) { throw 'Check the profile path.' }
$ProfileDir = Split-Path -Parent $ConfigPath
$ConfigPath
```

Check the printed interpreter, Hermes module and `config.yaml` paths. The plugin goes into `plugins\companion-memory` beside that configuration file. Private runtime data lives separately in `companion-memory` beside the same file. If the paths are unexpected, fix the interpreter or profile before copying anything.

If you see `install out of sync`, check the dependencies and versions named by Hermes, especially `node --version` in the current shell. This warning comes from the host environment check. Use preflight in step 3 to check plugin compatibility and `doctor` in step 4 to verify registration.

#### 3. Verify the ZIP and run preflight

Download `companion-memory-v0.3.1.zip` and `companion-memory-v0.3.1.zip.sha256` from the [v0.3.1 release](https://github.com/birdisleeee/companion-ai-self-awareness-memory/releases/tag/v0.3.1). Use `Set-Location` to open the directory containing both files. GitHub’s automatic Source code archives are for reading or building the project.

```powershell
$Zip = (Resolve-Path .\companion-memory-v0.3.1.zip).Path
$Expected = ((Get-Content -LiteralPath "$Zip.sha256" -Raw).Trim() -split '\s+')[0]
if ((Get-FileHash -LiteralPath $Zip -Algorithm SHA256).Hash -ne $Expected) {
    throw 'Checksum mismatch. Download both files again.'
}
$Stage = Join-Path $env:TEMP ([guid]::NewGuid().ToString())
Expand-Archive -LiteralPath $Zip -DestinationPath $Stage -ErrorAction Stop
$Plugin = Join-Path $Stage 'companion-memory'
& $Python -B (Join-Path $Plugin 'manage.py') preflight
if ($LASTEXITCODE -ne 0) { throw 'Preflight failed. Check missing interfaces.' }
```

Look for `compatible: true`, `files: verified` and an empty `missing` list. If preflight fails, check the Python path from step 2, missing APIs and Node version. If the checksum fails, download the matching pair again.

#### 4. Install, enable and verify

```powershell
$Plugins = Join-Path $ProfileDir 'plugins'
$Target = Join-Path $Plugins 'companion-memory'
if (Test-Path -LiteralPath $Target) { throw 'Already installed. Follow the upgrade instructions.' }
New-Item -ItemType Directory -Path $Plugins -Force -ErrorAction Stop | Out-Null
Copy-Item -LiteralPath $Plugin -Destination $Target -Recurse -ErrorAction Stop
& $Hermes @ProfileArgs plugins enable companion-memory
if ($LASTEXITCODE -ne 0) { throw 'Activation failed. Check the Hermes install log.' }
& $Hermes @ProfileArgs chat
```

**First online activation took about four minutes in one Windows test**, including two rounds of dependency preparation. Time varies with network speed and caches. Wait for the command to finish and reload as directed. If a download fails, check connectivity and package sources. Keep the copied folder and resume at the enable command.

In a new chat run `/companion-memory doctor`. After checking registration, try a fictional conversation, then run `/companion-memory maintain` and `/companion-memory status`. Compare the source and experience counts. A turn can be captured before it becomes a saved experience. Once one is saved, open another session and verify it as shown below.

### Deferred tool calls

In chat, try “Open the latest saved experience and verify the original messages from both speakers.” The agent handles the calls below. Each line shows a tool name and the JSON arguments for one call. These examples are for adapters and debugging. Do not paste them as slash commands.

If the session already exposes the three plugin tools, call each directly with the inner `arguments` object. Otherwise use the wrappers below when Hermes lists them. If neither path is available, check the active profile, the `companion_memory` toolset and session permissions.

| Step | Tool | JSON arguments |
| --- | --- | --- |
| 1. Find the tools | `tool_search` | `{"queries":["companion_memory_browse","companion_memory_source","companion_memory_search"]}` |
| 2. Inspect the returned names | `tool_describe` | `{"names":["companion_memory_browse","companion_memory_source","companion_memory_search"]}` |
| 3. List a saved experience | `tool_call` | `{"calls":[{"name":"companion_memory_browse","arguments":{"collection":"moments","limit":1}}]}` |
| 4. Expand the selected record | `tool_call` | `{"calls":[{"name":"companion_memory_browse","arguments":{"collection":"moments","id":"MEMORY_ID"}}]}` |
| 5. Read one original message | `tool_call` | `{"calls":[{"name":"companion_memory_source","arguments":{"source_id":"SOURCE_ID"}}]}` |
| 6. Search by a fictional keyword | `tool_call` | `{"calls":[{"name":"companion_memory_search","arguments":{"query":"paper kite"}}]}` |

Use an exact tool name from discovery. Take `MEMORY_ID` from `items[0].id` in the list result. For each ID in the expanded `record.sourceRefs`, replace `SOURCE_ID` and check the returned `role` and `text`. Only attribute words to the speakers you actually retrieved. If the list is empty, check `status` and run maintenance on a test conversation first. Never invent an ID.

**Watch the parameter names.** `tool_search` expects a `queries` array. `tool_describe` takes `names`, and `tool_call` takes `calls`. The plugin’s `companion_memory_search` takes one `query` string. No match returns `{"memories":[]}`.

### Operator recovery

In the plugin folder run `python -B manage.py --profile-home PROFILE doctor`. Offline automatic maintenance reports the last loaded setting and worker activity is unknown. When `needs_review` includes a ticket, check the stage and error first. Use `python -B manage.py --profile-home PROFILE retry-invalid --ticket TICKET --confirm` to authorize a single fresh judgment. Run maintenance and check the backlog again. Old receipts survive. For `outcome_unknown` check the original task with the provider first. Use `reconcile --receipt-file FILE` only with verified taskId, status, receipt and the original output if completed.

### Privacy and retrieval

`capture-off` stops future recording and optional embeddings. Existing recall and maintenance continue. `pause` stops future maintenance. Use `capture-on` or `resume` independently. Operator command `python -B manage.py --profile-home PROFILE revoke --source-id ID --confirm` withdraws an active source and dependent records from future readback. Private audit history, host logs and backups can remain. Search returns matches only. Default BM25 covers all active memories. Setting `embedding_model` opts into sending the query and up to 128 recent memory excerpts to a trusted loopback embeddings endpoint on `embedding_port` (default 11434). It uses cosine ranking, a configurable `embedding_min_score` and reciprocal rank fusion. Unavailable embeddings fall back to BM25.

A consolidation decision can retain an experience alone, attach `profile_write` for direct publication, or request `profile_review` for bounded comparison. New sessions receive a budgeted brief. Use `companion_memory_browse` to search and page through moments, self records and current profile claims, then expand originals via `companion_memory_source`. The `monthly_review` setting defaults to false. When enabled it selects up to eight new records once per local month after a successful archive slot. A manual profile edit suspends profile publication.

### Building and running the plugin

This **general Hermes plugin** adds memory to an existing agent without replacing the agent or silently changing `memory.provider`. Build a self-contained directory with `node tools/build-hermes-plugin.mjs --output <profile-home>/plugins/companion-memory`, then enable `companion-memory` in that same profile. This uses Hermes directory-plugin discovery; a remote install or catalog listing is not provided. Node.js 20+ and the verified Hermes interfaces are required; older hosts are not implicitly supported.

Trusted pre/post-turn hooks durably record delivered text under stable session/turn/role IDs. Readback is bounded data in the current request; the stable MIND guide uses a host system-prompt section. One profile-owned maintenance loop calls the existing extraction, archival, integration and conditional self-profile stages. All judgments use host-owned `ctx.llm`, with no extra model keys or user-written judgment callbacks. Persistent vector indexes, tool/multimedia evidence and legacy-library migration are outside this preview.

Runtime data lives outside the plugin code, under the owning profile's `companion-memory` directory. Hook replay, process restart and source handoff reuse stable IDs. Unknown judgments are held for reconciliation. Disable/uninstall stops plugin-owned work and preserves private data. `pause` stops future maintenance while recording/search continue. Synthetic program and host-wiring checks are distinct from real model semantics and production acceptance.

All four host judgments have durable response receipts. Returned answers are reused after delivery interruption; unresolved work holds that profile's maintenance rather than triggering another model call. A trusted local operator can use `manage.py` with a private provider receipt to reconcile the original task. The plugin never obtains a credential from that receipt, never queries a provider automatically, and does not treat a timeout as proof of non-completion.
