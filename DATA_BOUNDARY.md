# Architecture and Data Boundary

## 中文

公开工程分享机制和结构，真实运行资料由采用者单独保管。两者必须在目录、版本控制和分发产物上分离。

默认一主体一私有实例。库所属主体、资料涉及对象、作者与视角、读取者分别绑定，见[主体归属约定](MEMORY_SUBJECTS.md)。共享某份资料不转移其亲历和感受归属，也不开放整座私有库。当前单作用域存储不等于完整多Agent访问控制；细分映射与共享需适配和验收。

### 什么可以进入工程

- 机制代码、接口、文档与默认策略。
- 空白身份和资料模板、内容中立的任务预设。
- 明确标记为合成数据的示例与测试材料。

### 什么必须放在工程外

真实会话与工具原始回执、人格与用户资料、记忆正文、动态 MIND、兴趣发现与活动、联系目标与投递账目，以及运行日志、来源凭据、缓存、检索索引和备份。它们都是运行数据，不因文件是 Markdown 或 JSON 就变成可分享的架构。

访问受限的工程仓库也遵守这一分离。说明中的消息、引文、编号、时间和校验值必须留空或从零合成；不能将真实聊天换名、截短、改写或只保留其哈希后当作可分享示例。跨任务交接只传字段、接口和机制，不附真实消息或运行证据正文。

```text
架构工程目录                         外置私有运行目录
代码 / 文档 / 空模板 / 合成示例       真实来源 / 身份 / 记忆 / 动态状态
              │                                    │
              └──────── 宿主通过接口连接 ────────────┘
```

### 运行时的目录约束

`CompanionRuntime` 拒绝工程根与运行数据根相同，或任一目录包含另一目录。宿主选用与工程根互不包含的独立私有目录，保持其访问权限与备份策略。

底层存储类可被单独使用，其调用者需要落实相同隔离；不能假定跳过运行器以后仍自动拥有运行器的完整目录保护。外部适配器、工具输出与通道日志也由宿主保持隔离。

`.gitignore` 只帮助避免误加入文件，不是访问控制，也不能阻止强制添加、另存副本或错误导出。

### 分发前怎样检查

1. 按明确文件白名单导出独立工程，保留许可和必要说明，不带运行目录、原始资料或其他仓库历史。
2. 执行 `npm run verify` 检查公开文件约定，再执行 `npm run audit` 检查允许文件、密钥和敏感数据模式。
3. 逐个审阅待分发文件，包括模板、示例、测试、注释和生成产物；核对示例均为合成内容、字段没有残留真实值。
4. 新建独立版本库时使用全新的初始历史，只加入已审阅的白名单文件。检查实际提交与分发清单，而不只检查当前工作目录。

独立 Git 版本库中可运行 `npm run audit -- --git`，同时检查暂存内容和所有可达提交的文件内容。该检查要求 Git 根就是工程根，不会代替你审查父目录的其他项目。

主架构导出再加 `--main-only`，拒绝混入独立阅读项目的实现材料；源材料目录允许保留该项目的独立文件清单。

扫描是模式检查，不能证明资料已经完全匿名或不含隐私。没有扫描命中不等于可以跳过人工审阅；真实经历即使没有姓名和密钥，也可能识别一个人。

密钥处理和漏洞报告见 [SECURITY.md](SECURITY.md)。

## English

This project shares mechanisms and structure. Adopters keep real runtime information separately. Maintain that separation in directories, version control, and distributed artifacts.

Use one private instance per owning agent by default. Ownership, subjects, authorship, viewpoint and readership are distinct; see [memory subjects](MEMORY_SUBJECTS.md). Sharing a record neither transfers its first-person experience nor grants access to the whole private repository. The current single-scope store is not a complete multi-agent authorization system; detailed mapping and sharing require adapter implementation and acceptance tests.

### What belongs in the project

- Mechanism code, interfaces, documentation, and default policies.
- Blank identity and record templates, plus content-neutral task presets.
- Examples and test fixtures explicitly identified as synthetic.

### What belongs outside the project

Real conversations and original tool receipts; persona and user profiles; memory content; dynamic MIND state; interest discoveries and activities; contact destinations and delivery records; and runtime logs, provenance receipts, caches, search indexes, and backups. These remain runtime data regardless of whether their files use Markdown or JSON.

Apply this separation to access-restricted project repositories as well. Example messages, quotations, identifiers, timestamps, and checksums must be blank or created from scratch. Renaming, shortening, paraphrasing, or hashing real conversations does not turn them into shareable fixtures. Transfer schemas, interfaces, and mechanisms between tasks without real message content or operational evidence bodies.

```text
Architecture directory                  Separate private runtime directory
code / docs / blank templates            real sources / profiles / memories
synthetic examples                      dynamic state / operational data
               └────────── host interfaces ──────────┘
```

### Runtime directory constraints

`CompanionRuntime` rejects a runtime root equal to the project root or a parent/child overlap in either direction. The host must select a separate private runtime directory and maintain its access controls and backups.

Low-level stores can also be used directly. Their callers must enforce equivalent separation; bypassing the runtime does not automatically retain all of its directory protection. Hosts likewise separate adapter data, tool output, and channel logs.

`.gitignore` helps prevent accidental additions. It is neither access control nor protection against forced additions, copied files, or incorrect exports.

### Check before distribution

1. Export an independent project from an explicit file allowlist, retaining licenses and required notices. Exclude runtime directories, original personal material, and unrelated repository history.
2. Run `npm run verify` for public-file conventions, then `npm run audit` for allowed files and secret or sensitive-data patterns.
3. Review every file intended for distribution, including templates, examples, tests, comments, and generated artifacts. Verify that examples are synthetic and placeholder fields contain no real values.
4. When creating an independent repository, start with a fresh initial history and add only reviewed, allowlisted files. Inspect the actual commit and distribution manifests, not just the current working tree.

In an independent Git repository, `npm run audit -- --git` also scans staged content and file contents reachable through Git history. It requires the Git root to be the project root; it does not audit unrelated projects in a parent directory.

Add `--main-only` when checking the main architecture export to reject implementation materials from the independent reading project. The source-material directory may retain that project's separate allowlist.

Scanning detects patterns; it does not establish complete anonymization or prove the absence of private information. A clean scan does not replace human review. A real experience may identify someone even without a name or credential.

See [SECURITY.md](SECURITY.md) for secret handling and vulnerability reporting.
