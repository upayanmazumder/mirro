# Mirro skills

This directory is the canonical skill source for omp, Codex, and Claude Code.
Read `AGENTS.md` before generic guidance. Project decisions override vendored examples.
The index contains **46 skills**. Each row names one directory with a `SKILL.md` file.

Load the matching `mirro-*` skill first, then the relevant general skills.
Do not use generic examples to replace Mirro's approved stack or evaluator contract.
The web app uses TanStack Router, not React Native navigation.
Yjs examples mention y-websocket. Mirro uses its own provider and Rust sync service.
Redis examples describe protocol concepts. Mirro uses Valkey and the approved language clients.
React Compiler removes the default need for manual memoization in this project.

## Index

| Name | Purpose | Source URL@SHA or local | License |
| --- | --- | --- | --- |
| [api-design](api-design/SKILL.md) | REST resource and response design | local, adapted from [ECC](https://github.com/affaan-m/everything-claude-code/tree/e705de70b1a7ce068f00f12385405d3ad90373fd/skills/api-design)@e705de70b1a7ce068f00f12385405d3ad90373fd | MIT |
| [architecture-decision-records](architecture-decision-records/SKILL.md) | Architectural decision records | local, adapted from [ECC](https://github.com/affaan-m/everything-claude-code/tree/e705de70b1a7ce068f00f12385405d3ad90373fd/skills/architecture-decision-records)@e705de70b1a7ce068f00f12385405d3ad90373fd | MIT |
| [asd-ste100](asd-ste100/SKILL.md) | Clear technical English | local, [danyuchn/asd-ste100-skill](https://github.com/danyuchn/asd-ste100-skill/tree/32511c6992ecb5f1971e46a2943f2e6adceedafe)@32511c6992ecb5f1971e46a2943f2e6adceedafe | MIT |
| [backend-patterns](backend-patterns/SKILL.md) | Backend boundaries and data access | local, adapted from [ECC](https://github.com/affaan-m/everything-claude-code/tree/e705de70b1a7ce068f00f12385405d3ad90373fd/skills/backend-patterns)@e705de70b1a7ce068f00f12385405d3ad90373fd | MIT |
| [cluster-changelog](cluster-changelog/SKILL.md) | Production cluster forensic records | local, Upayan Mazumder | MIT ([repository LICENSE](../../LICENSE)) |
| [context7-mcp](context7-mcp/SKILL.md) | Current library documentation | local, adapted from [upstash/context7](https://github.com/upstash/context7/tree/c06841ef69327d3007203e249266ce7597d96f79/skills/context7-mcp)@c06841ef69327d3007203e249266ce7597d96f79 | MIT |
| [cross-platform-makefile](cross-platform-makefile/SKILL.md) | Portable Makefile behavior | local, Upayan Mazumder | MIT ([repository LICENSE](../../LICENSE)) |
| [diagnose-competing-controller-churn](diagnose-competing-controller-churn/SKILL.md) | Competing Kubernetes reconcilers | local, Upayan Mazumder | MIT ([repository LICENSE](../../LICENSE)) |
| [docker-patterns](docker-patterns/SKILL.md) | Container development and hardening | local, adapted from [ECC](https://github.com/affaan-m/everything-claude-code/tree/e705de70b1a7ce068f00f12385405d3ad90373fd/skills/docker-patterns)@e705de70b1a7ce068f00f12385405d3ad90373fd | MIT |
| [e2e-testing](e2e-testing/SKILL.md) | Playwright browser tests | local, adapted from [ECC](https://github.com/affaan-m/everything-claude-code/tree/e705de70b1a7ce068f00f12385405d3ad90373fd/skills/e2e-testing)@e705de70b1a7ce068f00f12385405d3ad90373fd | MIT |
| [file-size-and-cohesion](file-size-and-cohesion/SKILL.md) | Cohesion and source-size review | local, Upayan Mazumder | MIT ([repository LICENSE](../../LICENSE)) |
| [frontend-a11y](frontend-a11y/SKILL.md) | Web keyboard and screen-reader access | local, adapted from [ECC](https://github.com/affaan-m/everything-claude-code/tree/e705de70b1a7ce068f00f12385405d3ad90373fd/skills/frontend-a11y)@e705de70b1a7ce068f00f12385405d3ad90373fd | MIT |
| [frontend-design](frontend-design/SKILL.md) | Visual design and typography | local, adapted from [Anthropic](https://github.com/anthropics/skills/tree/c82f95bc9d46711013adb11f692bcd915f559ce0/skills/frontend-design)@c82f95bc9d46711013adb11f692bcd915f559ce0 | Apache-2.0 |
| [frontend-patterns](frontend-patterns/SKILL.md) | Frontend state and feature boundaries | local, adapted from [ECC](https://github.com/affaan-m/everything-claude-code/tree/e705de70b1a7ce068f00f12385405d3ad90373fd/skills/frontend-patterns)@e705de70b1a7ce068f00f12385405d3ad90373fd | MIT |
| [gh-address-comments](gh-address-comments/SKILL.md) | PR review comment handling | [openai/skills](https://github.com/openai/skills/tree/49f948faa9258a0c61caceaf225e179651397431/skills/.curated/gh-address-comments)@49f948faa9258a0c61caceaf225e179651397431 | Apache-2.0 |
| [gh-fix-ci](gh-fix-ci/SKILL.md) | GitHub Actions failure triage | [openai/skills](https://github.com/openai/skills/tree/49f948faa9258a0c61caceaf225e179651397431/skills/.curated/gh-fix-ci)@49f948faa9258a0c61caceaf225e179651397431 | Apache-2.0 |
| [golang-patterns](golang-patterns/SKILL.md) | Idiomatic Go implementation | local, adapted from [ECC](https://github.com/affaan-m/everything-claude-code/tree/e705de70b1a7ce068f00f12385405d3ad90373fd/skills/golang-patterns)@e705de70b1a7ce068f00f12385405d3ad90373fd | MIT |
| [golang-testing](golang-testing/SKILL.md) | Go unit and integration tests | local, adapted from [ECC](https://github.com/affaan-m/everything-claude-code/tree/e705de70b1a7ce068f00f12385405d3ad90373fd/skills/golang-testing)@e705de70b1a7ce068f00f12385405d3ad90373fd | MIT |
| [imports-and-barrel-boundaries](imports-and-barrel-boundaries/SKILL.md) | Imports and package entry points | local, Upayan Mazumder | MIT ([repository LICENSE](../../LICENSE)) |
| [kubernetes-patterns](kubernetes-patterns/SKILL.md) | Workloads, probes, and resources | local, adapted from [ECC](https://github.com/affaan-m/everything-claude-code/tree/e705de70b1a7ce068f00f12385405d3ad90373fd/skills/kubernetes-patterns)@e705de70b1a7ce068f00f12385405d3ad90373fd | MIT |
| [mirro-cluster-deploy](mirro-cluster-deploy/SKILL.md) | Mirro GitOps deployment and rollback | local, Upayan Mazumder | MIT ([repository LICENSE](../../LICENSE)) |
| [mirro-contracts](mirro-contracts/SKILL.md) | Mirro contracts and generation | local, Upayan Mazumder | MIT ([repository LICENSE](../../LICENSE)) |
| [mirro-delivery](mirro-delivery/SKILL.md) | Mirro issue, PR, and Project workflow | local, Upayan Mazumder | MIT ([repository LICENSE](../../LICENSE)) |
| [mirro-local-dev](mirro-local-dev/SKILL.md) | Mirro Compose and k3d development | local, Upayan Mazumder | MIT ([repository LICENSE](../../LICENSE)) |
| [mirro-repo-map](mirro-repo-map/SKILL.md) | Mirro feature and module ownership | local, Upayan Mazumder | MIT ([repository LICENSE](../../LICENSE)) |
| [modular-codebase-structure](modular-codebase-structure/SKILL.md) | Feature ownership and module placement | local, Upayan Mazumder | MIT ([repository LICENSE](../../LICENSE)) |
| [postgres-patterns](postgres-patterns/SKILL.md) | Postgres queries and indexes | local, adapted from [ECC](https://github.com/affaan-m/everything-claude-code/tree/e705de70b1a7ce068f00f12385405d3ad90373fd/skills/postgres-patterns)@e705de70b1a7ce068f00f12385405d3ad90373fd | MIT |
| [python-patterns](python-patterns/SKILL.md) | Python structure and typing | local, adapted from [ECC](https://github.com/affaan-m/everything-claude-code/tree/e705de70b1a7ce068f00f12385405d3ad90373fd/skills/python-patterns)@e705de70b1a7ce068f00f12385405d3ad90373fd | MIT |
| [python-testing](python-testing/SKILL.md) | pytest fixtures and behavior tests | local, adapted from [ECC](https://github.com/affaan-m/everything-claude-code/tree/e705de70b1a7ce068f00f12385405d3ad90373fd/skills/python-testing)@e705de70b1a7ce068f00f12385405d3ad90373fd | MIT |
| [react-patterns](react-patterns/SKILL.md) | React component and hook design | local, adapted from [ECC](https://github.com/affaan-m/everything-claude-code/tree/e705de70b1a7ce068f00f12385405d3ad90373fd/skills/react-patterns)@e705de70b1a7ce068f00f12385405d3ad90373fd | MIT |
| [react-performance](react-performance/SKILL.md) | React rendering and loading performance | local, adapted from [ECC](https://github.com/affaan-m/everything-claude-code/tree/e705de70b1a7ce068f00f12385405d3ad90373fd/skills/react-performance)@e705de70b1a7ce068f00f12385405d3ad90373fd | MIT |
| [react-testing](react-testing/SKILL.md) | React component tests | local, adapted from [ECC](https://github.com/affaan-m/everything-claude-code/tree/e705de70b1a7ce068f00f12385405d3ad90373fd/skills/react-testing)@e705de70b1a7ce068f00f12385405d3ad90373fd | MIT |
| [redis-patterns](redis-patterns/SKILL.md) | Redis-protocol caching and coordination | local, adapted from [ECC](https://github.com/affaan-m/everything-claude-code/tree/e705de70b1a7ce068f00f12385405d3ad90373fd/skills/redis-patterns)@e705de70b1a7ce068f00f12385405d3ad90373fd | MIT |
| [refactor](refactor/SKILL.md) | Refactoring strategies and safety | local, adapted from [AsiaOstrich/universal-dev-standards](https://github.com/AsiaOstrich/universal-dev-standards/tree/8045565174ae1405c34f04590e245aee39495975/skills/refactoring-assistant)@8045565174ae1405c34f04590e245aee39495975 | CC-BY-4.0 |
| [rust-patterns](rust-patterns/SKILL.md) | Rust ownership and error handling | local, adapted from [ECC](https://github.com/affaan-m/everything-claude-code/tree/e705de70b1a7ce068f00f12385405d3ad90373fd/skills/rust-patterns)@e705de70b1a7ce068f00f12385405d3ad90373fd | MIT |
| [rust-testing](rust-testing/SKILL.md) | Rust unit and integration tests | local, adapted from [ECC](https://github.com/affaan-m/everything-claude-code/tree/e705de70b1a7ce068f00f12385405d3ad90373fd/skills/rust-testing)@e705de70b1a7ce068f00f12385405d3ad90373fd | MIT |
| [secure-library-selection](secure-library-selection/SKILL.md) | Security-focused dependency selection | local, Upayan Mazumder | MIT ([repository LICENSE](../../LICENSE)) |
| [security-best-practices](security-best-practices/SKILL.md) | Language-specific secure coding | [openai/skills](https://github.com/openai/skills/tree/49f948faa9258a0c61caceaf225e179651397431/skills/.curated/security-best-practices)@49f948faa9258a0c61caceaf225e179651397431 | Apache-2.0 |
| [security-threat-model](security-threat-model/SKILL.md) | Assets, boundaries, and threat analysis | [openai/skills](https://github.com/openai/skills/tree/49f948faa9258a0c61caceaf225e179651397431/skills/.curated/security-threat-model)@49f948faa9258a0c61caceaf225e179651397431 | Apache-2.0 |
| [systematic-debugging](systematic-debugging/SKILL.md) | Root-cause debugging | [obra/superpowers](https://github.com/obra/superpowers/tree/522986dabe61efd8bee711a6ffe30df679cf6195/skills/systematic-debugging)@522986dabe61efd8bee711a6ffe30df679cf6195 | MIT |
| [tdd-workflow](tdd-workflow/SKILL.md) | Test-first implementation | local, adapted from [ECC](https://github.com/affaan-m/everything-claude-code/tree/e705de70b1a7ce068f00f12385405d3ad90373fd/skills/tdd-workflow)@e705de70b1a7ce068f00f12385405d3ad90373fd | MIT |
| [verification-loop](verification-loop/SKILL.md) | Scoped completion checks | local, adapted from [ECC](https://github.com/affaan-m/everything-claude-code/tree/e705de70b1a7ce068f00f12385405d3ad90373fd/skills/verification-loop)@e705de70b1a7ce068f00f12385405d3ad90373fd | MIT |
| [web-security-audit](web-security-audit/SKILL.md) | Defensive website and API audits | local, Upayan Mazumder | MIT ([repository LICENSE](../../LICENSE)) |
| [web-threat-model](web-threat-model/SKILL.md) | Repository-based threat models | local, Upayan Mazumder | MIT ([repository LICENSE](../../LICENSE)) |
| [webapp-testing](webapp-testing/SKILL.md) | Local web application testing | [anthropics/skills](https://github.com/anthropics/skills/tree/c82f95bc9d46711013adb11f692bcd915f559ce0/skills/webapp-testing)@c82f95bc9d46711013adb11f692bcd915f559ce0 | Apache-2.0 |
| [yjs-best-practices](yjs-best-practices/SKILL.md) | Yjs document and provider patterns | [velt-js/agent-skills](https://github.com/velt-js/agent-skills/tree/0b7603ab1a2576c6b96bc6219ea31bb64969e519/skills/yjs-best-practices)@0b7603ab1a2576c6b96bc6219ea31bb64969e519 | MIT |

## Source and license notes

Local rows preserve the installed skill snapshots, not an exact upstream revision.
Their pinned upstream links identify the license and attribution evidence checked on 2026-12-21.
Online rows contain directory snapshots fetched through the GitHub contents API at the listed commits.
Vendored scripts and reference files remain with their skills.
The project skills and user-authored managed skills use the repository's MIT license.
Third-party licenses remain separate from Mirro's license.
See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for full attribution and license texts.

Local copies omit omp session provenance.
The refactor copy omits unavailable core and command references, including the guide's related-standards block.
The Yjs evaluation fixture replaces an upstream personal machine path with `/workspace/example-app`.
The API design example uses an explicit `<api-key>` placeholder instead of a secret-like sample.
The refactor skill uses CC-BY-4.0, not the upstream CLI's separate MIT license.
The context7-mcp copy adapts Upstash's documented workflow under MIT.
The frontend-a11y and docker-patterns copies adapt ECC's MIT skills.
The react-performance copy is the installed ECC adaptation. It is not a copy fetched from vercel-labs/agent-skills.
Preserve that distinction when updating it. Do not import unlicensed upstream material.

## Exclusions and optional tools

- Exclude `vercel-labs/agent-skills`. The approved plan records no license for that source.
- Do not vendor `trailofbits/skills/plugins/insecure-defaults`.
  It is a CC-BY-SA-4.0 Claude plugin, not the requested standalone skill.
  It is an optional plugin install from [Trail of Bits](https://github.com/trailofbits/skills/tree/master/plugins/insecure-defaults).
  Request approval before installing it.
- Do not vendor `react-navigation`. It targets React Native, not this web app.
- No requested local source directories were missing. No requested online skill failed its license check.

## Maintenance checks

Run these commands from the repository root:

```sh
find .agents/skills -name SKILL.md | wc -l
awk '/^\| \[/{count++} END {print count}' .agents/skills/README.md
grep -r 'x-omp-''provenance' .agents
readlink CLAUDE.md
readlink .claude/skills
gitleaks dir .agents --redact
```

The two counts must both be 46. The grep command must return no matches.
The links must read `AGENTS.md` and `../.agents/skills`.
Generic home-directory installation examples are not private state.
Only the two approved cluster repository links in `mirro-cluster-deploy` use an absolute host path.
Do not add paths to private state or credentials.
