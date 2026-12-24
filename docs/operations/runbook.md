# Runbook

This page lists the checks and fixes for production problems.
Operators read it during an incident.

## Health checks

| Service   | Liveness                            | Readiness                            |
| --------- | ----------------------------------- | ------------------------------------ |
| api       | `GET /api/health/live` on port 8080 | `GET /api/health/ready` on port 8080 |
| sync      | `GET /health/live` on port 8080     | `GET /health/ready` on port 8080     |
| ai-worker | `GET /health/live` on port 8082     | `GET /health/ready` on port 8082     |

The API readiness response lists `postgres`, `valkey`, and `sync` as `ok` or `unavailable`.
It returns 200 only when all three are ready and 503 otherwise.
Sync readiness checks Postgres only. It stays ready while Valkey is down so local board sockets keep working.
Worker readiness checks Valkey and the internal API.

From a workstation with the cluster context:

```sh
kubectl --context personal -n mirro get pods
kubectl --context personal -n mirro get deploy,statefulset,svc,ingress
kubectl --context personal -n mirro get events --sort-by=.lastTimestamp
```

## Metrics

Pods carry `prometheus.io/scrape: "true"`, `prometheus.io/port: "9090"`, and `prometheus.io/path: "/metrics"`.
The monitoring namespace scrapes port 9090 through a NetworkPolicy.

| Service   | Metrics                                                                                                                                                                                                                                                                                                                |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| api       | Go runtime and process collectors on `/metrics`. Access logs hold method, operation, status, duration, and request id.                                                                                                                                                                                                 |
| sync      | `mirro_sync_connections`, `mirro_sync_boards_loaded`, `mirro_sync_updates_total{source}`, `mirro_sync_broadcast_latency_seconds`, `mirro_sync_persist_flush_seconds`, `mirro_sync_compactions_total`, `mirro_sync_redis_publish_errors_total`, `mirro_sync_rejected_objects_total`, `mirro_sync_skipped_objects_total` |
| ai-worker | `mirro_worker_jobs_total{kind,outcome}`, `mirro_worker_job_duration_seconds{kind}`, `mirro_worker_stream_messages_total{stream,result}`, `mirro_worker_dead_letters_total{stream}`, `mirro_worker_jobs_in_progress{stream}`                                                                                            |

The cluster repository holds the Grafana dashboards and alert rules for Mirro.

## Logs

All three services write structured JSON logs to stdout.
API logs include the request id, operation, method, status, and duration. They do not log bodies, tokens, or query strings.
Read logs with:

```sh
kubectl --context personal -n mirro logs deploy/api --tail=100
kubectl --context personal -n mirro logs deploy/sync --tail=100
kubectl --context personal -n mirro logs deploy/ai-worker --tail=100
```

## Common failures

### API readiness returns 503

Read the response body to find the dependency that is `unavailable`.

- **Postgres unavailable.** Check the `postgres` StatefulSet, its PVC, and the pod events. The production volume is the static PV `mirro-postgres-vps` backed by the cluster node path.
- **Valkey unavailable.** Check the `valkey` StatefulSet and its memory limit. Valkey is configured with `maxmemory 48mb` and `noeviction`.
- **Sync unavailable.** The API checks the sync gRPC health service on port 50051. Check the sync pods, their logs, and the NetworkPolicy that admits api and ai-worker traffic to port 50051.

### Sync returns 4404 or a board fails to load

A missing or soft-deleted board returns `board_not_found` and close code 4404.
Check that `boards.deleted_at` is null for the board id.
If the board exists, check that sync can read Postgres and that an actor load did not fail on a corrupt update.
Sync loads the snapshot and then later updates in sequence order.

### Valkey publish errors rise

`mirro_sync_redis_publish_errors_total` counts failed publishes.
Local sockets continue to work because Postgres persistence is separate.
Other sync instances catch up by reading `board_updates` every two seconds, so a missed publish delays delivery but does not lose the edit.
Check Valkey reachability, the `MIRRO_VALKEY_URL` secret value, and the sync egress NetworkPolicy.

### Outbox backlog grows

Every event and job enqueue lives in the `outbox` table until the API relay delivers it.
Inspect the backlog:

```sql
SELECT count(*) AS pending,
       max(attempts) AS worst_attempts,
       max(created_at) AS newest
FROM outbox
WHERE published_at IS NULL;
```

Read `last_error` on pending rows for the failure cause.
The relay wakes on `pg_notify('mirro_outbox', '')` and also polls every second.
A full Valkey or a wrong `MIRRO_VALKEY_URL` blocks delivery.
Retries back off from 100 ms up to 5 s, and each API replica runs the relay with `SKIP LOCKED`.

### AI jobs stay queued or fail

1. Check `kubectl get scaledobject -n mirro` and the ai-worker pod count. KEDA scales the worker on `mirro:ai-jobs` lag above 5, with one to two replicas.
2. Check worker logs for the job id and a catalog error code. `ai_provider_unavailable` points to the LLM key, quota, or network. `ai_output_invalid` points to a model response that failed schema validation.
3. Check the streams and pending entries in Valkey:

```sh
valkey-cli -u "$MIRRO_VALKEY_URL" XLEN mirro:ai-jobs
valkey-cli -u "$MIRRO_VALKEY_URL" XPENDING mirro:ai-jobs mirro-workers
valkey-cli -u "$MIRRO_VALKEY_URL" XLEN mirro:ai-jobs:dead
```

An entry delivered three times moves to `mirro:ai-jobs:dead` and the job fails with `ai_job_retries_exhausted`.
Fix the worker or provider first, then start a new job.
Do not edit job rows by hand unless a documented break-glass step permits it.

### Users cannot sign in or sessions drop

- **CSRF origin errors.** Refresh and logout require an allowed `Origin`. Check `MIRRO_ALLOWED_ORIGINS` and `MIRRO_ALLOWED_ORIGIN_PATTERN` in the ConfigMap.
- **GitHub button missing.** `GET /api/config` returns `github_enabled: false` when `MIRRO_GITHUB_CLIENT_ID` or `MIRRO_GITHUB_CLIENT_SECRET` is empty.
- **Google button missing.** `GET /api/config` returns `google_enabled: false` when `MIRRO_GOOGLE_CLIENT_ID` or `MIRRO_GOOGLE_CLIENT_SECRET` is empty.
- **Vercel preview reload signs out.** Previews are cross-site to the API, so the Strict refresh cookie does not flow. This is expected.
- **All sessions fail after a key change.** `MIRRO_ACCESS_TOKEN_KEY` must be a base64-encoded Ed25519 PEM on one line. Keep the old public key in `MIRRO_ACCESS_TOKEN_PREVIOUS_PUBLIC_KEY` during a rotation.

### A rollout does not start or migrations fail

1. Check the Argo CD Application `mirro` in the cluster repository. A digest commit changes only `deploy/helm/mirro/values-prod-images.yaml`.
2. Check the api pod init container `migrate`. Goose takes a Postgres session lock, so one pod migrates while another waits.
3. If a pod stays Pending, check node memory requests and the HPA minimum. The production capacity plan keeps node requests under 98%. The api HPA can be pinned to one replica in an emergency if memory is tight, while sync stays at two replicas.
4. Check image pulls and signatures in GHCR.

## Break-glass and rollback

Production changes go through GitOps pull requests only.
`kubectl` writes are limited to the break-glass commands documented in the cluster repository, and each use needs a changelog entry there.
Do not put secret values in this repository, in issues, or in logs.

To roll back an application release, revert the digest change in `deploy/helm/mirro/values-prod-images.yaml` through a pull request, or revert the commit that changed it.
Argo CD syncs the previous images.
Migrations run forward, so read the migration before you roll back past a schema change.
Postgres backups are defined in the cluster repository backup targets.

## Related

- [Deployment](../guides/deployment.md)
- [Capacity](capacity.md)
- [Configuration](../reference/configuration.md)
- [Events](../reference/events.md)
