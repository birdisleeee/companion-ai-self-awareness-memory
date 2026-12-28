# Instructions for independent agents

This repository shares a memory architecture for an **existing Agent**. Start with [AGENT_SETUP.md](AGENT_SETUP.md); no earlier conversation or private deployment context is required.

The product is an external memory repository formation and governance component. [Component setup](COMPONENT_SETUP.md) documents the local core; the [Hermes directory plugin](integrations/hermes/README.md) wires sources, request data, host judgments and maintenance. Read its [verified scope](HERMES_PLUGIN_ACCEPTANCE.md): specific official interfaces in in-process mode are tested with synthetic provider responses. Full host bootstrap, real model semantics, network authentication and legacy-library migration are not covered.

Keep the architecture and core framework-independent. Hermes dependencies belong in `integrations/hermes`; additional hosts adapt their own identity, source, judgment, request-loading and lifecycle interfaces to the same core. Do not make Hermes hook names, imports or configuration mandatory for other adopters, or claim unimplemented host adapters are ready to install.

Prioritize one explicitly admitted primary agent and its authored [self memory](SELF_MEMORY.md). Multi-agent registration remains an optional capability; readers, collaborators and maintenance callers do not need a new self. Self records are committed by the existing consolidation stage, integrated through existing revision links, and distinguished from derived profile synthesis. Never treat someone mentioned in a record as its owner or author.

Use one private memory instance per owning agent by default. [Subject and viewpoint mapping](MEMORY_SUBJECTS.md) separates ownership, identity, authorship, participants and readership. The component binds one entity identity to a subject-bound `self`; it does not import existing source paths. Fine-grained actors and shared-access policies remain adapter work, not new fields accepted by the current event API. Shared access never transfers first-person experience to the reader.

For designing, adapting, auditing or packaging a memory architecture beyond this checkout's setup, use the reusable [build-agent-memory skill](skills/build-agent-memory/SKILL.md). Its instructions do not grant extra production or publication permissions.

## Default scope

- The default entrypoint is `memory-runtime.mjs` (`MemoryRuntime`), configured by `config/default.json`.
- New unified integrations should start with [MemoryService](SERVICE_SETUP.md). It wraps the same component/runtime, admits stable Agent bindings and exposes independent incremental-extraction, episodic-consolidation, knowledge-integration and self-profile checkpoints. Use the private stdio service for other languages; do not create another memory engine or schedule ledger.
- Use `memory-component.mjs` (`MemoryComponent`) explicitly for stable multi-agent registration and derived self-profiles. It wraps, rather than replaces, `MemoryRuntime`; the default core does not start synthesis.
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
npm run example:component
npm run example:service
npm run example:self
npm run test:hermes
npm run verify
npm run audit -- --git
```

The example must run without a model request or external message. Validate that no `mind/`, `proactive/` or `interests/` state directory is created by the default path, that a saved correction can be retrieved after restart, and that repeating a scheduler slot does not repeat work. Use the release audit's file allowlist; a new allowlisted file must be staged before the Git-index audit can pass.

Report separately: program checks, source delivery, actual host request loading, and semantic behavior. For code changes, run relevant tests and then the release checks. Publish only within the user's authorized scope and verify the effective Git identity.

Build plugin bundles outside this checkout with `tools/build-hermes-plugin.mjs`; do not vendor Hermes source or runtime data. Python checks use `-B`; no `__pycache__`, virtual environments, test logs or source journals belong here. Host acceptance uses `tools/verify-hermes-host.py --upstream <official-checkout>`, private temporary profiles, real official module paths and an explicitly synthetic transport; network access is blocked during that acceptance run.

For actual model quality, follow [EVALUATION.md](EVALUATION.md). `npm run evaluate` without an adapter reports `not_run`; deterministic harness tests are not semantic scores. Keep all generated reports and adapters outside the source tree. Never give grader gold answers to the model, hide failed runs, or score emotional intensity or a required memory count.
