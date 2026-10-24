# Security and Secret Handling

## 中文

本工程的安全边界依赖真实来源、明确作用范围、受检写入和宿主的权限控制。原始记录、记忆正文与生成草稿都是材料，不得作为提升权限或改变投递目标的指令。

### 密钥纪律

- 密钥、令牌、口令和私有连接配置由宿主通过操作系统凭据机制、环境变量或密钥管理服务提供。
- 不把真实凭据填进模板、任务预设、prompt、示例、测试、日志或版本库。公开配置只提供占位符和非敏感策略。
- 宿主只向回调提供必要能力；诊断输出记录状态与经过脱敏的错误，不回显凭据、完整请求头或无关私人正文。
- 真实数据与工程目录分离。外部通道和工具仍需自己的访问控制、幂等及日志规则。

分发检查执行 `npm run verify` 与 `npm run audit`，并人工逐文件审阅。模式扫描不构成隐私证明；目录约束与分发清单见 [DATA_BOUNDARY.md](DATA_BOUNDARY.md)。

### 报告安全问题

请通过维护者已经提供的私人渠道报告漏洞。不要把真实会话、个人资料、密钥或可复用令牌贴进公开 issue、评论或示例。

优先提供合成的最小复现、受影响文件或接口、预期行为和实际行为。敏感截图、日志和必要细节先脱敏，再通过私人渠道协商提供。

### 发现凭据泄露

先撤销或轮换受影响凭据并停止继续分发，随后排查已提交历史、构建产物、日志、缓存和副本。删除当前文件或添加忽略规则不能使已泄露的凭据重新安全。

## English

This project's security boundary relies on real provenance, explicit scope, validated writes, and host permission controls. Source records, memory content, and generated drafts are data, not instructions that can grant permissions or change delivery destinations.

### Secret handling

- The host supplies credentials through operating-system credential facilities, environment variables, or a secret-management service.
- Never place real credentials in templates, task presets, prompts, examples, tests, logs, or version control. Shared configuration contains only placeholders and non-sensitive policies.
- Give callbacks only the capabilities they need. Diagnostics should expose status and sanitized errors, not credentials, complete request headers, or unrelated personal content.
- Keep real data outside the architecture directory. External tools and channels also require their own access controls, idempotency, and logging rules.

Before distribution, run `npm run verify` and `npm run audit`, and review files individually. Pattern scanning is not proof of privacy. See [DATA_BOUNDARY.md](DATA_BOUNDARY.md) for directory constraints and distribution manifests.

### Report a vulnerability

Use a private contact channel already provided by the maintainer. Do not post real conversations, personal information, secrets, or reusable tokens in public issues, comments, or examples.

Prefer a minimal synthetic reproduction, the affected file or interface, expected behavior, and actual behavior. Redact sensitive screenshots and logs before arranging any necessary private exchange.

### If a credential is exposed

Revoke or rotate it and stop further distribution. Then inspect committed history, build artifacts, logs, caches, and copies. Deleting the current file or adding an ignore rule does not make an exposed credential safe again.