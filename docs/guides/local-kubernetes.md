# Local Kubernetes

This guide shows how to run Mirro on a local k3d cluster with Helm.
Contributors read it before they change the Helm chart.
Issue #38 (I37) completes this page.

## Scope

This page covers these topics:

- The command `make k8s-local` and what it creates.
- The values file `values-local.yaml`.
- The local hosts under `mirro.localhost`.
- How to delete the cluster.

## Related

- [Local development](local-development.md)
- [Deployment](deployment.md)
