# AI usage

This page records where AI tools helped build Mirro and what the author checked by hand.
The contest rules allow AI tools when the entrant understands the code and can explain where AI helped.

## Where AI helped

AI agents wrote most of the implementation, tests, contracts, and first drafts of documentation during the build window.
The work followed the issue plan in [roadmap](roadmap.md). Each issue became one branch and one pull request.

- A Claude Code supervisor agent coordinated issues, reviewed pull requests, checked CI results, and merged passing changes.
- The web app in `apps/web` and shared parts of `packages/board-model` were built through a Claude Duet channel.
- Local omp task agents built the Go API, Rust sync service, Python worker, contracts, Helm chart, and CI workflows.
  They used mostly DeepSeek models with some GPT models.
- AI helped write unit and integration tests and called the pinned contract generators for client code.
  It also drafted the architecture and guide pages from the code.

Deterministic tools ran without a model in the loop: `golangci-lint`, `clippy`, `ruff`, `pyright`, `redocly`, `buf`, `helm`, `kubeconform`, `kube-linter`, `gitleaks`, Trivy, and the other CI checks.

## What the author checked by hand

- The author read the organizer brief and the contest rules and set the scope, deadlines, and feature priorities.
- The author chose the stack and made the human decisions recorded in [requirements](requirements.md) section 12.
  This includes Vercel for the web host and Gemini for the LLM provider.
- The author created and held the accounts and credentials outside the repository.
- The GitHub OAuth app values and the Gemini API key live in local files with mode 0600.
  The production values also live in SOPS in the cluster repository, never in this repository.
- The author reviewed the pull request record and CI status for each merged issue and owns the final state of the repository.
- The author runs the production smoke test and the submission steps in issue #39 and records the result in [submission](submission.md).
- The author runs the live walkthrough with camera and microphone on.

## Where AI was not used

- Contest registration, account setup, and submission form entries are manual author steps.
- Secret generation, storage, and rotation on the cluster are manual operations through SOPS in the cluster repository.
- The final production smoke test, submission, and walkthrough are run by the author.
- The human decisions about scope cuts, the public demo password, hosting, and provider selection were made by the author, not by an agent.

## Related

- [Contest constraints](requirements.md#3-contest-and-delivery-constraints)
- [Roadmap](roadmap.md)
- [Submission](submission.md)
