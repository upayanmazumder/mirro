---
name: mirro-cluster-deploy
description: "Change Mirro Helm configuration or cluster GitOps deployment, preserve noodle-cluster image digest ownership, and perform approved rollbacks."
---

# Mirro cluster deployment

Read `docs/guides/deployment.md` and `docs/operations/runbook.md`.
Load `cluster-changelog` before any production cluster change.
The absolute paths below locate the approved cluster repository, not secret state.

Read these cluster skills before editing that repository:

- [Changelog](/home/upayan/dev/upayanmazumder/cluster/.claude/skills/changelog/SKILL.md)
- [App onboarding](/home/upayan/dev/upayanmazumder/cluster/.claude/skills/app-onboarding/SKILL.md)

## One chart and values layers

- Keep the chart at `deploy/helm/mirro`.
- `values.yaml` contains shared defaults and validates through `values.schema.json`.
- `values-local.yaml` supplies k3d hosts, local images, and disabled autoscaling.
- `values-prod.yaml` supplies production hosts, resources, replicas, and autoscaling.
- `values-prod-images.yaml` supplies production image repositories and digests.
- Render production with both production files, in that order.
- The chart references the existing `mirro-secrets` Secret. It must not render secret values.
- Production secret values live SOPS-encrypted only in the cluster repository.

## GitOps ownership

- The Mirro Argo CD Application reads `deploy/helm/mirro` from this repository.
- Its Helm value files are `values-prod.yaml` and `values-prod-images.yaml`.
- Argo CD Image Updater follows `main` image digests in GHCR.
- The `noodle-cluster` account commits new digests to `values-prod-images.yaml`.
- Do not hand-edit that file after image write-back starts.
- CI ignores digest-only commits for image publication. Preserve that loop prevention.
- Production application code must use configuration, not environment-specific branches.

The cluster repository owns these resources:

- `k8s/argocd/projects/mirro.yaml`: AppProject permissions.
- `k8s/argocd/applications/apps/mirro.yaml`: chart and image-updater configuration.
- `k8s/argocd/applications/apps/mirro-secrets.yaml`: secrets Application, sync wave -1.
- `k8s/apps/mirro`: namespace, SOPS inputs, and retained Postgres volume.
- `k8s/platform/argocd-image-updater/image-updater.yaml`: annotation-driven registration.
- `k8s/monitoring`: dashboards and alert rules.

## Deploy changes

1. Create a cluster worktree branch from `origin/main` for cluster-owned changes.
2. Put the manifest edit and forensic changelog entry in the same commit.
3. Run the cluster's link and secret checks.
4. Open a cluster PR. Never push directly to its `main` branch.
5. Run `make helm-check` for Mirro chart changes.
6. Merge only when authorized and required checks pass.
7. Confirm Argo CD reports Synced and Healthy after reconciliation.
8. Check readiness and run the approved evaluator smoke check.

Normal Mirro merges deploy through Vercel, GHCR, Image Updater, and Argo CD.
No manual `kubectl apply`, Helm upgrade, or mutable image replacement belongs in production delivery.
Use `make k8s-local` only for the local k3d cluster.

## Rollback

1. Identify the last healthy application commit and image digests from Git history.
2. Revert faulty code or configuration through a PR and record the reason.
3. For an image rollback, coordinate a cluster PR that pauses image updates first.
4. Then restore known-good digest values through an approved Mirro PR.
5. Confirm Argo CD health and smoke results before enabling updates again.
6. Never overwrite retained Postgres data to roll back application code.

Use only documented cluster break-glass commands when GitOps cannot restore service.
Obtain approval for destructive actions and add the required changelog entry.
