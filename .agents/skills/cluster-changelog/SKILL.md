---
name: cluster-changelog
description: "Use before any change to the k3s cluster (kubectl context personal, node vps): any kubectl write, or any commit under k8s/ in upayanmazumder/cluster. Covers the forensic changelog entry and how it reaches main."
---

# Cluster changelog

The cluster's GitOps repository is `upayanmazumder/cluster`, cloned at `~/dev/upayanmazumder/cluster`.
The old `upayanmazumder/vps` repository is archived. Do not use it.
The node is still named `vps`. That name does not mean the old repository.

## Source of truth

Read these files in the cluster repo before you act. They win over this skill:

- `.claude/skills/changelog/SKILL.md`: when an entry is required, and the entry format.
- `changelog/README.md`: monthly files and how to start a new month.
- `.claude/CLAUDE.md` and `AGENTS.md`: the permitted break-glass `kubectl` commands, and the pull request rules.

## Rules that are easy to miss

1. Every `kubectl` write needs an entry. This includes the permitted break-glass commands, for example `kubectl delete pod`.
2. For a git change, put the manifest edit and the entry in the same commit.
3. For a break-glass action, commit the entry right after the action.
4. Do not push to `main`. It needs 7 checks. Create a branch from `origin/main`, push it, open a pull request, and squash-merge it.
5. The local `main` clone can be behind or have local commits. Use `git worktree add -b <branch> /tmp/<dir> origin/main` and do not touch the local `main`.
6. `changelog/YYYY-MM.md` groups entries under `## YYYY-MM-DD` headings, with the newest first. Times are IST.
7. Never edit a past entry. Add a correction entry.

## Checks before the pull request

- `python3 scripts/check-links.py`
- `bash scripts/check-secrets.sh`
- `bash scripts/check-redaction.sh` needs `REDACTION_TERMS`, which only CI has. Let CI run it.

## Before a destructive break-glass action

- Record the pod UID, the PVC and PV names, the PV UID and its reclaim policy.
- Record row counts or another data fingerprint before and after.
- For Postgres, run `CHECKPOINT` before you delete the pod.
- A StatefulSet with `updateStrategy: OnDelete` does not roll after Argo CD syncs a new image. Delete the pod to roll it.
