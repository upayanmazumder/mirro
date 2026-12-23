# Deployment

This guide explains how a merge to `main` reaches production.
Operators read it before they release or roll back.

## Hostnames and traffic

Production serves the web app at <https://mirro.upayan.dev>.
The browser calls two cluster endpoints directly:

- `https://api-mirro.upayan.dev` for the API.
- `wss://sync-mirro.upayan.dev` for WebSockets.

Both hosts are proxied through Cloudflare to Traefik on the k3s cluster.
The Vercel host uses the assigned CNAME `28639589be2f4d95.vercel-dns-017.com` with DNS only.
Because the API and sync hosts are same-site with the web host, the `SameSite=Strict` refresh cookie still flows.

`apps/web/vercel.json` sets these rules:

- Rewrite `/api/:path*` to `https://api-mirro.upayan.dev/api/:path*`. Evaluator calls to the live link reach the API.
- SPA fallback `/(.*)` to `/index.html`.
- Immutable one-year cache headers for `/assets/(.*)` and `no-cache` for `/index.html` and `/sw.js`.
- Security headers: Content Security Policy, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, and `Permissions-Policy`.
- `git.deploymentEnabled` turns on deployments for `main` and turns them off for every other branch. Pull requests get no automatic preview, so they do not use the daily deployment quota that production needs.
- `ignoreCommand` skips a build when a change touches none of `apps/web`, `packages`, `api/public`, or `catalog`.

The CSP allows connections only to the API and sync origins.
There are no Vercel Functions, no image optimization, and no ISR.

## Vercel previews

Vercel does not build previews for pull requests.
Only a push to `main` creates a deployment.
To get a preview, deploy a branch by hand with the Vercel CLI.

A preview deployment runs on a `vercel.app` host, which is cross-site to the API.
Production does not allow `vercel.app` origins.
Any Vercel user can create a project whose host matches a `mirro-*-upayan.vercel.app` pattern, so a pattern there would trust hosts that others control.
Previews build and render, but they cannot call the production API or sync.

To let previews reach an API, serve them on a domain that you own and set `MIRRO_ALLOWED_ORIGIN_PATTERN` to an anchored regex for that domain only.
The Strict refresh cookie is not sent on cross-site requests, so such previews keep the access token in memory only.
A reload in a preview asks the user to sign in again.

## Images and the deploy chain

A merge to `main` triggers `.github/workflows/images.yml` unless the change only touches docs, Markdown, `.agents`, or `values-prod-images.yaml`.
A manual run builds only from `main` or a `v*` tag. On any other ref the workflow skips every job.
The workflow builds `api`, `sync`, and `ai-worker` images for `linux/amd64` from each `runtime` target.
Each image is built once into an OCI layout with its SBOM and provenance attestations.
Trivy scans that layout at CRITICAL severity, and `crane` pushes the same layout to `ghcr.io/upayanmazumder/mirro/<service>:sha-<7>` only after the scan passes.
The job checks that the registry digest equals the scanned digest, signs the digest with cosign keyless signing, and uploads the signed digest as an artifact.
A final `promote` job moves the `main` tag for `api`, `sync`, and `ai-worker` in that order.
It waits for each digest to appear in `values-prod-images.yaml` on `main` before it moves the next tag, for up to three minutes.
Image Updater handles each registry event on its own with no shared git lock, so parallel tag moves would race to push `main`.
No tag moves before the scan and the signature, so Image Updater never sees an unscanned or unsigned digest.

The rest of the chain runs in the cluster repository:

1. Argo CD Image Updater watches the `main` tag digest for each image.
2. It commits the new digest to `deploy/helm/mirro/values-prod-images.yaml` in this repository as `noodle-cluster`.
3. Argo CD detects that change and syncs Application `mirro` from `deploy/helm/mirro` with `values-prod.yaml` and `values-prod-images.yaml`.
4. The api Deployment runs its `migrate` init container. The goose Postgres session lock makes parallel replicas safe.
5. The seed Job runs when `MIRRO_SEED_DEMO` is true. Argo CD maps its Helm annotations to PostSync.
   Its init container probes PostgreSQL up to 60 times, with two-second intervals.
   Release-scoped NetworkPolicies permit seed traffic to PostgreSQL on TCP 5432.

A digest commit changes only `values-prod-images.yaml`.
`images.yml` ignores that path, so the chain does not loop.
CI still runs the Helm and chart checks on that commit.

The cluster repository holds the Argo CD Application, AppProject, the SOPS-encrypted `mirro-secrets` Secret, and the static Postgres volume.
Production uses the configured Application, private chart credentials, image pull Secret, DNS records, and Vercel domain.
The GitHub OAuth start route redirects to GitHub with the production client ID and callback.
Argo CD completed the seed hook and reported `mirro` Synced and Healthy.
Both production evaluator smoke runs passed through their respective hosts.
See [production checks](../project/submission.md) for the evidence and remaining feature checks.

The repository and all three GHCR packages stay private until the author explicitly authorizes submission.
Do not change visibility as a deployment step.

## Values files

| File                      | Purpose                                                                                                                                                                                                                                                                                                     |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `values.yaml`             | Defaults: image names, resources, replica counts, autoscaling switches, ingress class, secret name, and an empty `config:` override map.                                                                                                                                                                    |
| `values-local.yaml`       | Local k3d: dev images, one api, two sync, one worker, autoscaling off, `*.mirro.localhost` hosts, `fixture` provider, eval hooks on.                                                                                                                                                                        |
| `values-prod.yaml`        | Production: two api and sync replicas. HPA 2 to 4, PDBs, and worker KEDA 1 to 2. Production hosts, Traefik `websecure`, resources, node affinity `vps`, and the `mirro-postgres-vps` volume. Eval hooks and seed on. `google` provider with the verified stable Flash model in the configuration reference. |
| `values-prod-images.yaml` | Only `images.{api,sync,worker}.{repository,tag}`. Only `noodle-cluster` writes it.                                                                                                                                                                                                                          |
| `values.schema.json`      | Checks every values file and rejects unknown top-level keys.                                                                                                                                                                                                                                                |

The chart reads secrets from the existing Secret named by `secrets.existingSecret`, default `mirro-secrets`.
It never renders a Secret.
`files/config-defaults.yaml` comes from `catalog/config.yaml` through `make gen`, and the `config:` block in values overrides only keys that differ by environment.
See [Configuration](../reference/configuration.md).

The production Secret holds `MIRRO_DATABASE_URL`, `MIRRO_VALKEY_URL`, `MIRRO_REALTIME_TICKET_SECRET`, `MIRRO_INTERNAL_TOKEN`, `MIRRO_GITHUB_CLIENT_ID`, `MIRRO_GITHUB_CLIENT_SECRET`, `MIRRO_LLM_API_KEY`, `MIRRO_ACCESS_TOKEN_KEY`, `MIRRO_CURSOR_KEY`, `MIRRO_DEMO_PASSWORD`, and `POSTGRES_PASSWORD`.
`MIRRO_ACCESS_TOKEN_KEY` is a base64-encoded Ed25519 private key PEM on one line.
Generate it with `openssl genpkey -algorithm ed25519 | base64 | tr -d '\n'`.
`MIRRO_VAPID_PRIVATE_KEY` is optional and turns on Web Push. It is a base64-encoded P-256 private key PEM on one line.
Generate it with `openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 | base64 | tr -d '\n'`.
The API derives the public key from it and uses `MIRRO_PUBLIC_URL` as the VAPID subject.

## Rollout and rollback

The api and sync Deployments use `RollingUpdate` with `maxSurge: 1` and `maxUnavailable: 0`.
The worker uses `Recreate`.
Readiness probes gate new pods, and PodDisruptionBudgets keep one api and one sync replica during voluntary disruption.

To roll back a release, revert the digest change in `values-prod-images.yaml` through a normal pull request, or revert the commit that introduced it.
Argo CD then syncs the previous digests.
Do not edit live workloads with `kubectl` outside the cluster repository's break-glass procedure.
Database migrations run forward, so check the migration note before you roll back across a schema change.
The cluster repository holds backup targets for Postgres.
The [runbook](../operations/runbook.md) lists checks for a failed sync.

## Private registry credentials

Set the chart's `imagePullSecrets` list to existing Secret names.
Production uses `ghcr-pull` in the `mirro` namespace.
The cluster repository stores this Docker registry Secret with SOPS encryption.
Every pod uses the configured list, including migration init containers and the seed Job.
Local values need no pull Secret because k3d imports the images.

## Related

- [Local Kubernetes](local-kubernetes.md)
- [Runbook](../operations/runbook.md)
- [Configuration](../reference/configuration.md)
- [Capacity](../operations/capacity.md)
- [ADR 0008](../adr/0008-secrets-in-cluster-repo.md)
- [ADR 0010](../adr/0010-client-rendered-spa.md)
