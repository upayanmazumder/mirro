# Deployment

This guide explains how a merge to `main` reaches production.
Operators read it before they release or roll back.
Issue #38 (I37) completes this page.

## Scope

This page covers these topics:

- The deploy chain from GitHub through GHCR and Argo CD to the cluster.
- The production values files.
- Sign-in behavior on Vercel preview deployments.
- Rollback.

## Private registry credentials

Set the chart's `imagePullSecrets` list to existing Secret names.
Production uses `ghcr-pull` in the `mirro` namespace.
The cluster repository stores this Docker registry Secret with SOPS encryption.
Every pod uses the configured list, including migration init containers and the seed Job.
Local values need no pull Secret because k3d imports the images.

## Related

- [Runbook](../operations/runbook.md)
- [Configuration](../reference/configuration.md)
