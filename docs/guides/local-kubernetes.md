# Local Kubernetes

This guide shows how to run Mirro on a local k3d cluster with the shared Helm chart.
Contributors read it before they change the chart or the local values file.

## Prerequisites

Install Docker with Compose v2, `mise`, and `make`.
`mise` supplies pinned `k3d`, `kubectl`, `helm`, `kubeconform`, and `kube-linter` versions.
Run `make setup` and `make env` first so `.env` exists.

## Deploy

```sh
make k8s-local
```

The target does these steps:

1. Creates a k3d cluster named `mirro` with `80:80@loadbalancer` when it does not exist (`make k8s-cluster`). It runs beside step 2.
2. Builds the three runtime images in parallel as `mirro/api:dev`, `mirro/sync:dev`, and `mirro/ai-worker:dev` with `make images`.
3. Runs `make k8s-deploy`, which imports those images into the k3d cluster.
4. Creates namespace `mirro` and Secret `mirro-secrets` from `.env`.
5. Runs `helm upgrade --install mirro deploy/helm/mirro --kube-context k3d-mirro -n mirro --create-namespace -f deploy/helm/mirro/values-local.yaml --wait`.

The chart reads secrets only from the existing Secret named by `secrets.existingSecret`.
It never renders secret values.

## Local values

`deploy/helm/mirro/values-local.yaml` sets these differences from the defaults:

| Setting          | Local value                                                                         |
| ---------------- | ----------------------------------------------------------------------------------- |
| Images           | `mirro/api:dev`, `mirro/sync:dev`, `mirro/ai-worker:dev`                            |
| Replicas         | api 1, sync 2, worker 1                                                             |
| HPA, PDB, KEDA   | disabled                                                                            |
| Ingress hosts    | `api.mirro.localhost` and `sync.mirro.localhost`                                    |
| Postgres storage | `local-path` StorageClass, no fixed volume name                                     |
| `MIRRO_ENV`      | `development`                                                                       |
| Public URLs      | `http://mirro.localhost`, `http://api.mirro.localhost`, `ws://sync.mirro.localhost` |
| Allowed origins  | `http://mirro.localhost`                                                            |
| AI provider      | `fixture` with model `fixture`                                                      |
| Eval hooks       | enabled                                                                             |

The chart renders a ConfigMap `mirro-config` from `files/config-defaults.yaml` merged with the `config:` block in values.
The api Deployment runs a `migrate` init container with the same image.
Goose takes a Postgres session lock, so replicas can start in parallel.
The seed Job renders only when `MIRRO_SEED_DEMO` is `"true"`.
Local values leave it off, so the local cluster starts without demo users.
To add them, set `config.MIRRO_SEED_DEMO: "true"` and provide `MIRRO_DEMO_PASSWORD` in the secret.

All pods use read-only root file systems, non-root users, dropped capabilities, seccomp `RuntimeDefault`, resource requests and limits, and NetworkPolicies with default deny.

## Hosts and access

`*.mirro.localhost` usually resolves to loopback in browsers.
If your system or `curl` does not resolve the names, add them to `/etc/hosts`:

```text
127.0.0.1 mirro.localhost api.mirro.localhost sync.mirro.localhost
```

The CI k8s job adds `api.mirro.localhost` to `/etc/hosts` before it runs the smoke test.

Check readiness and run the smoke test:

```sh
curl -s http://api.mirro.localhost/api/health/ready
make smoke BASE_URL=http://api.mirro.localhost
```

The sync service is at `http://sync.mirro.localhost` and the web app is served at `http://mirro.localhost` when you deploy a web host through Vercel or a local static server.
The chart does not render an ingress for the web app because production serves it from Vercel.

## Test the chart

```sh
make helm-check
```

`make helm-check` runs `helm lint` on the local and production value sets and renders both with `helm template`.
It checks the output with `kubeconform -strict` for Kubernetes 1.34.0 and the CRD catalog, then runs `kube-linter`.
It also runs the helm-unittest suites under `deploy/helm/mirro/tests`.

## Delete the cluster

```sh
make k8s-local-down
```

This runs `k3d cluster delete mirro`.
The local Docker volumes from Compose are separate and stay intact.

## Related

- [Local development](local-development.md)
- [Deployment](deployment.md)
- [Configuration](../reference/configuration.md)
- [Capacity](../operations/capacity.md)
