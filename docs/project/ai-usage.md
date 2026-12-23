# AI usage

This page records where AI tools helped build Mirro and what the author checked by hand.
The contest rules allow AI tools when the entrant understands the code and can explain where AI helped.

## Where AI helped

AI agents wrote most of the implementation, tests, contracts, and first drafts of documentation during the build window.
The work followed the issue plan in [roadmap](roadmap.md). Each issue became one branch and one pull request.

- A Claude Code supervisor agent coordinated issues, reviewed pull requests, checked CI results, and merged passing changes.
- The web app in `apps/web` and shared parts of `packages/board-model` were built through a Claude Duet channel.
- Local omp task agents built the Go API, Rust sync service, Python worker, contracts, Helm chart, and CI workflows.
  The production checks and launch fixes used GPT-based agents.
- AI helped write unit and integration tests and called the pinned contract generators for client code.
  It also drafted the architecture and guide pages from the code.

Deterministic tools ran without a model in the loop: `golangci-lint`, `clippy`, `ruff`, `pyright`, `redocly`, `buf`, `helm`, `kubeconform`, `kube-linter`, `gitleaks`, Trivy, and the other CI checks.

## What the author checked by hand

- The author read the organizer brief and the contest rules and set the scope, deadlines, and feature priorities.
- The author chose the stack and made the human decisions recorded in [requirements](requirements.md) section 12.
  This includes Vercel for the web host and the LLM provider: Gemini at first, then Groq from 23 December 2026.
- The author created and held the accounts and credentials outside the repository.
- The GitHub OAuth app values and the Groq API key live in local files with mode 0600.
  The production values also live in SOPS in the cluster repository, never in this repository.
- The author reviewed the pull request record and CI status for each merged issue and owns the final state of the repository.
- The author authorized an agent to run production smoke checks. The [submission record](submission.md) distinguishes those checks from manual author review.
- The author controls the final visibility change and submission.
- The author runs the live walkthrough with camera and microphone on.

## Where AI was not used

- Contest registration, account setup, and submission form entries are manual author steps.
- Deterministic tools generate secrets and encrypt them with SOPS in the cluster repository.
- Agents ran the authorized production smoke checks. The author retains responsibility for submission and the walkthrough.
- The human decisions about scope cuts, the public demo password, hosting, and provider selection were made by the author, not by an agent.

## Related

- [Contest constraints](requirements.md#3-contest-and-delivery-constraints)
- [Roadmap](roadmap.md)
- [Submission](submission.md)
