# ADR 0008: Keep secrets in the cluster repo and let noodle-cluster write back image digests

Production secrets live SOPS-encrypted in the cluster repository, never in the Mirro repository.
Argo CD Image Updater commits new image digests to the Mirro repository as the noodle-cluster user.
CI builds and signs images but never holds cluster credentials.

- Status: Accepted
- Date: 2026-12-21
- Related: [ADR 0010](0010-client-rendered-spa.md), [threat model](../security/threat-model.md), [deployment](../guides/deployment.md)

## Context

The Mirro repository and GHCR packages stay private until the author explicitly authorizes submission.
The full repository history becomes public when its visibility changes.
Merges to `main` must deploy with no manual step.
The production cluster already runs Argo CD, Argo CD Image Updater, and SOPS with ksops for other apps.
The cluster repository has its own change rules: a changelog entry in the same commit and a squash-merged PR.

## Decision

- No secret enters the Mirro repository, encrypted or not.
- Production secrets live in the cluster repository as `k8s/apps/mirro/secrets.sops.yaml`. ksops renders them into the Secret `mirro-secrets`.
- The Helm chart reads secrets only from the Secret named by `secrets.existingSecret`. It never renders secret values.
- `catalog/config.yaml` marks each secret key. The SOPS key list must equal those keys.
- Local secrets come from `make env`, which writes a gitignored `.env` with random values.
- The deploy chain is:
  1. A PR squash-merges to `main`.
  2. `images.yml` builds, scans, pushes, and signs the images in GHCR.
  3. Image Updater sees the new `:main` digest and commits it to `deploy/helm/mirro/values-prod-images.yaml` as noodle-cluster.
  4. Argo CD syncs the chart.
- Only noodle-cluster writes `values-prod-images.yaml`. `images.yml` ignores that path, so the chain has no loop.
- The `main-pr-and-checks` ruleset lists noodle-cluster as its only bypass actor, so its digest commits skip the PR rule.

## Consequences

- A public repository and its history contain no credential to rotate.
- The deployed digest is visible in Git history. A rollback is a revert of one noodle-cluster commit.
- CI needs only `packages: write` and `id-token: write`. It has no kubeconfig.
- Secret changes need a cluster repository PR. That PR is the audit record.
- noodle-cluster must accept a collaborator invitation before write-back works. Until then, digests change through normal PRs.

## Alternatives rejected

- **Sealed or SOPS-encrypted secrets in the Mirro repository.** The rule is no secrets, encrypted or not. A leaked key would expose every past value in public history.
- **CI deploys with `kubectl` or `helm`.** CI would need cluster credentials, and the cluster state would drift from Git.
- **Track the `:main` tag with no digest commit.** Argo CD would not see a change, and the running image would not be visible in Git.
