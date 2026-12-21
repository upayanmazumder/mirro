# Capacity

This page records the resources that Mirro needs in production.
Operators read it before they change replicas or requests.

## Node and memory requests

The production cluster has one application node named `vps` with 4 vCPU and 7.75 GiB of memory.
Kubernetes schedules on requests, not limits.

Before issue #34, the cluster memory requests summed to 7,310 Mi.
Issue #34 moves three low-traffic apps to KEDA HTTP scaling, which frees 832 Mi.
The remaining requested memory is 6,478 Mi.

Mirro requests these amounts in steady state (`deploy/helm/mirro/values-prod.yaml`):

| Component | Replicas | Request each | Total request |
| --------- | -------- | ------------ | ------------- |
| api       | 2        | 64 Mi        | 128 Mi        |
| sync      | 2        | 128 Mi       | 256 Mi        |
| ai-worker | 1        | 256 Mi       | 256 Mi        |
| postgres  | 1        | 192 Mi       | 192 Mi        |
| valkey    | 1        | 48 Mi        | 48 Mi         |
| **Total** |          |              | **880 Mi**    |

KEDA can add a second ai-worker when the `mirro:ai-jobs` stream lag exceeds 5.
The second worker adds 256 Mi of requests, so the Mirro peak request is 1,136 Mi.
The node total becomes 7,358 Mi at steady state (about 92.7% of 7,936 Mi) and 7,614 Mi at peak (about 96.0%).
Both stay under the 98% target and leave room for pods without requests.

| Component | CPU request | CPU limit | Memory limit |
| --------- | ----------- | --------- | ------------ |
| api       | 50m         | 500m      | 256 Mi       |
| sync      | 100m        | 1000m     | 512 Mi       |
| ai-worker | 50m         | 1500m     | 1536 Mi      |
| postgres  | 100m        | 500m      | 512 Mi       |
| valkey    | 25m         | 200m      | 128 Mi       |

The api and sync services scale with an HPA from 2 to 4 replicas at 70% CPU.
Local k3d values disable HPA, PDB, and KEDA.
If memory pressure leaves Mirro pods Pending after issue #34, set the api HPA minimum to 1.
Keep sync at 2 replicas so the two-instance fan-out path stays available.

Postgres uses `statement_timeout=5000` and a pool of 10 connections per process.
Valkey runs with `maxmemory 48mb` and `maxmemory-policy noeviction`.
Board content lives in Postgres, and Valkey holds only pub/sub, streams, rate limits, and caches that rebuild from durable state.

## Vercel Hobby

The production web host uses the Vercel Hobby plan.
Hobby pauses a project when it exceeds the CDN request or Fast Data Transfer allowance.
Check the current limits on the Vercel Hobby plan page: <https://vercel.com/docs/plans/hobby>.

Mirro keeps Vercel traffic to static files:

- The browser calls `https://api-mirro.upayan.dev` and `wss://sync-mirro.upayan.dev` directly.
- Only evaluator calls against the live link pass through the `/api` rewrite.
- Hashed assets under `/assets/` are cached for one year as immutable.
- `index.html` and `sw.js` use `no-cache`.
- There are no Vercel Functions, no image optimization, no analytics script, and no ISR.
- `ignoreCommand` skips builds when a change touches none of the web inputs.
- The PWA precache serves repeat visits.

A cold board load transfer measurement is not recorded on `main` yet.
The browser performance spec and load generator arrive in issue #33, and their results belong on the [benchmarks page](benchmarks.md).
If the Vercel allowance nears its limit during evaluation, give evaluators the API base URL `https://api-mirro.upayan.dev` for test hooks.
Do not move browser API or WebSocket traffic through Vercel.

## Related

- [Benchmarks](benchmarks.md)
- [Scaling architecture](../architecture/scaling.md)
- [Deployment guide](../guides/deployment.md)
- [Runbook](runbook.md)
