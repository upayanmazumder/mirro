# Contributing

This guide describes how to take an issue from branch to merged pull request.
Contributors read it before they open a pull request.
The repository skills hold the same procedure for agents.

## Scope

This page covers these topics:

- The per-issue procedure.
- Branch names and pull request titles.
- Labels and the fields of the GitHub Project "Mirro".
- The checks to run before a pull request.

## Per-issue procedure

1. Read the issue, its dependencies, and the matching repository skills.
2. Update local `main` with `git pull --ff-only`. Create a separate worktree for parallel work.
3. Create a branch named `<type>/<issue-number>-<kebab-slug>` from current `origin/main`.
4. Set the issue Status to `In Progress` in Project **Mirro**, number 12.
5. Implement one issue. Run only the checks that cover the change.
6. Commit with a scoped Conventional Commit and a past-tense summary. Let the lefthook hooks complete.
7. Push the branch. Never push to `main` or force-push.
8. Open one pull request with `Closes #<n>` or `Part of #<n>`, Summary, Verification, and Checklist sections.
9. Apply the issue's `type:*` label and milestone. Add the pull request to Project **Mirro**.
10. Copy the issue's Area, Requirement, and Priority fields to the pull request.
11. Wait for the `CI` and `PR policy` checks. Fix failed checks on the same branch.
12. The supervisor reviews and squash-merges the pull request. Do not merge or enable auto-merge without authorization.

Use the configured Git identity. Do not add attribution footers or Co-Authored-By trailers.
Keep the repository and GHCR packages private until the author explicitly authorizes submission.

## CI checks

Run the relevant area target before opening a pull request:

- `make web-check` checks the web app and shared packages.
- `make api-check` checks the Go API.
- `make sync-check` checks the Rust services.
- `make worker-check` checks the Python worker.
- `make contracts-check` checks contracts and generated files.
- `make helm-check` checks the shared Helm chart.
- `mise exec -- actionlint` and `mise exec -- zizmor .github/workflows` check workflows.

The CI workflow selects changed areas with path filters and checks that their source files exist.
Areas that arrive in later issues skip until their source files exist.
Integration tests run their own Postgres and Valkey containers.

The `CI` check collects the web, API, sync, worker, contracts, Helm, workflow, image, end-to-end, and security results.
A failed or canceled job fails `CI`. Skipped jobs pass.
The security job always scans the full Git history with gitleaks.
It scans existing lockfiles with OSV, Go modules with govulncheck, Rust dependencies with cargo-deny, and files with Trivy.
The end-to-end job runs only when the runtime images, smoke script, and browser tests exist.
It uses the fixture AI provider and uploads the Playwright report.

The `PR policy` check checks the title with commitlint.
It also requires an issue reference in the body.
Use `Closes #<n>`, `Fixes #<n>`, or `Resolves #<n>` when the pull request closes the issue.
Use `Part of #<n>` when the pull request is one part of a larger issue.
The referenced issue must exist and be open.
A qualified reference such as `Closes upayanmazumder/mirro#<n>` also passes.
Dependabot pull requests skip these two policy rules.

Actions use full commit SHAs with version comments.
Dependabot checks dependencies weekly and groups minor and patch updates.
Dependabot opens Docker dependency updates when service Dockerfiles arrive.

## Main branch rulesets

Two rulesets are active on `main`:

- `main-history` prevents branch deletion and non-fast-forward updates. It has no bypass actors.
- `main-pr-and-checks` requires a pull request and permits squash merges only. It requires no approvals.
  The noodle-cluster user has a bypass for image digest updates.

After the CI setup pull request merges, the supervisor adds `CI` and `PR policy` as required checks.
Do not change the rulesets as part of feature work.

## Related

- [Roadmap](../project/roadmap.md)
- [Testing](testing.md)
- [Delivery skill](../../.agents/skills/mirro-delivery/SKILL.md)
