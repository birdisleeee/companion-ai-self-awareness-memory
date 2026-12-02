# Instructions for independent agents

This repository shares a memory architecture for an **existing Agent**. Start with [AGENT_SETUP.md](AGENT_SETUP.md); no earlier conversation or private deployment context is required.

For designing, adapting, auditing or packaging a memory architecture beyond this checkout's setup, use the reusable [build-agent-memory skill](skills/build-agent-memory/SKILL.md). Its instructions do not grant extra production or publication permissions.

## Default scope

- The default entrypoint is `memory-runtime.mjs` (`MemoryRuntime`), configured by `config/default.json`.
- The memory chain is source recording → candidate extraction → full replay and archival → post-archival integration → retrieval and actual request loading.
- Stable `profiles/mind.md` is a working and reading guide loaded by the host. It is not a dynamic state file or autonomous timer.
- Keepalive/proactive companionship, message delivery, dynamic reflection, interests and associative prefetch are optional integrations. The memory core does not require them or create their runtime state.
- `runtime.mjs` (`CompanionRuntime`) and `config/companion-extensions.json` are a separate extension reference. Do not choose them as the default memory-only setup.

## Implementing the host bridge

Use `createMemoryHost` or `example/existing-agent.mjs`. Connect one existing structured task runner to `extract`, `archive` and, when integrating old records, `integrate`. Read the three task presets and preserve their input/output contracts. A task adapter is not a new model service.

Record actual user input before composing its response; record the actual assistant output afterward. Keep stable source IDs, roles, conversation IDs and source timestamps. Put stable rules into trusted instructions, and source text into marked data. `requestParts()` returns the split; the host must actually load it into its request.

## Data boundary

Keep runtime data outside this checkout. Do not add real messages, persona content, source identities, receipts, indexes, credentials or model caches to the source tree. Tests and examples must use explicitly synthetic material. Do not infer real deployments from a passing synthetic example or promise scientific consciousness.

## Validation

```sh
npm test
npm run example
npm run verify
npm run audit -- --git
```

The example must run without a model request or external message. Validate that no `mind/`, `proactive/` or `interests/` state directory is created by the default path, that a saved correction can be retrieved after restart, and that repeating a scheduler slot does not repeat work. Use the release audit's file allowlist; a new allowlisted file must be staged before the Git-index audit can pass.

Report separately: program checks, source delivery, actual host request loading, and semantic behavior. For code changes, run relevant tests and then the release checks. Publish only within the user's authorized scope and verify the effective Git identity.

For actual model quality, follow [EVALUATION.md](EVALUATION.md). `npm run evaluate` without an adapter reports `not_run`; deterministic harness tests are not semantic scores. Keep all generated reports and adapters outside the source tree. Never give grader gold answers to the model, hide failed runs, or score emotional intensity or a required memory count.
