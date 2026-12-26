---
name: mirro-delivery
description: "Deliver one Mirro issue through its branch, scoped checks, type-only label, Project Mirro fields, PR review, and CI failure triage."
---

# Mirro delivery

Read `docs/guides/contributing.md` and the issue before editing.
Use one issue and one PR. Follow the approved milestone merge order.
Never push to `main`, force-push, alter timestamps, or include secret values.
The repository and GHCR packages are public. Do not change their visibility.

## Start the issue

1. Read the issue and its dependencies with `gh issue view <n> -R upayanmazumder/mirro`.
2. Start from current `origin/main`. Do not disturb another agent's checkout.
3. Use a separate worktree when work runs in parallel.
4. Name the branch `<type>/<n>-<kebab-slug>`.
5. Set the issue's Status to `In Progress` in Project **Mirro**, number 12.
6. Read the matching skills and keep changes inside the issue scope.

## Project metadata

- Apply only one `type:*` label to the issue and PR.
- Types: `feature`, `chore`, `test`, `docs`, `ci`, `bug`, and `epic`.
- Area is a Project field: web, api, sync, worker, contracts, infra, ci, docs, or cluster.
- Requirement is a Project field: M1–M6, G1–G2, B1–B3, or `none`.
- Priority is a Project field: `P0` or `P1`.
- Status uses `Todo`, `In Progress`, and `Done`.
- Copy the issue's field values to its PR item. Do not create area, requirement, or priority labels.
- Use the issue's milestone, such as `D1 Foundations`.

## Commit and open the PR

1. Run the narrow area check required by the issue.
2. Check changed generated outputs, documentation, and secret handling.
3. Commit with a scoped Conventional Commit and a past-tense summary.
4. Use the configured identity, Upayan Mazumder. Do not add Co-Authored-By trailers.
5. Push with `git push -u origin HEAD`.
6. Fill `.github/pull_request_template.md` with observed results.
7. Include `Closes #<n>` or `Part of #<n>`, `## Summary`, `## Verification`, and `## Checklist`.
8. Open the PR with its milestone, `--label type:<type>`, and `--project "Mirro"`.
9. Set the PR's Project fields to match the issue.

Use `make web-check`, `api-check`, `sync-check`, `worker-check`, `contracts-check`, or `helm-check` for the affected area.
For agent-context-only changes, run the issue's count, link, provenance, license, and secret checks.
Record checks you ran. Do not claim absent or skipped CI checks passed.

## Review and merge gate

Do not merge or enable auto-merge when the current assignment forbids it.
When merge is authorized, require green `CI` and `PR policy` checks first.
Then use `gh pr merge --squash --auto --delete-branch`.
Watch with `gh pr checks --watch`.
After merge, confirm `gh issue view <n> --json state` returns `CLOSED`.
The Project's merged-PR and closed-issue workflows set Status to `Done`.

## Failed checks

1. Load `gh-fix-ci` for GitHub Actions failures.
2. Read `gh pr checks` and the failed job logs.
3. Fix the root cause on the same branch. Run only relevant local checks.
4. Push normally and watch the replacement check.
5. Load `gh-address-comments` when resolving review comments.

Do not weaken checks, bypass required policy, or merge a failed PR.
Cluster PRs use `Closes upayanmazumder/mirro#<n>` and the cluster's own delivery rules.
