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

## Related

- [Runbook](../operations/runbook.md)
- [Configuration](../reference/configuration.md)
