# Benchmarks

This page records the measured performance of Mirro.
Evaluators read it to check the scale and speed targets.

## Required targets

| Target                            | Requirement                                                             |
| --------------------------------- | ----------------------------------------------------------------------- |
| Cold load of a 2,000-object board | Under 2,000 ms to the `mirro:board-ready` mark                          |
| Pan with 2,000 objects            | 95th percentile frame time under 20 ms                                  |
| Realtime broadcast under load     | 95th percentile apply-to-observe latency under 150 ms in load test S1   |
| Concurrent editing                | No lost edits across 10 or more editors, reconnects, and offline merges |

- Load scenarios S1–S3 and their results.
- The hardware, versions, and commands for each run.
- The browser load and pan benchmarks when the web harness is available.

## Test machine

| Item           | Value                                                        |
| -------------- | ------------------------------------------------------------ |
| CPU            | AMD Ryzen 7 7840U with Radeon 780M Graphics, 16 logical CPUs |
| Memory         | 14 GiB                                                       |
| OS             | CachyOS Linux, kernel 7.3.9-2-cachyos                        |
| Docker Engine  | 29.10.2                                                      |
| Docker Compose | 5.8.1                                                        |
| Rust           | 1.97.1                                                       |
| Go             | 1.27.5                                                       |
| Postgres       | 18.7                                                         |
| Valkey         | 8.1.13                                                       |
| yrs            | 0.28.2                                                       |

## Method

The stack runs in Docker Compose on one host.
The stack has two sync instances, `sync-a` on port 8090 and `sync-b` on port 8091.
Both instances share Postgres and Valkey.

`tools/loadgen` runs the scenario.
It creates one evaluator session and creates the remaining boards in the same workspace.
It fetches a board ticket for each editor.
Editors connect to the sync instances in turn and send `Origin: http://localhost:5173`.
Each editor applies edits at its configured rate.
One edit in five creates a sticky note.
The other edits move a sticky note owned by that editor.
Each edit writes a unique marker `m:<board>:<editor>:<sequence>` into the object text.

A latency sample is the time from the local CRDT apply until the first remote editor reads the marker after it applies the update.
The report gives p50, p95, and p99 in milliseconds.
After the edit duration, editors wait four seconds for catch-up, then compare their canonical object hash and object count.
A board is converged when all editors have the same hash and their object count equals the edits that the board created.

## Results

| Scenario | Boards | Editors per board | Edits per second per editor | Duration (s) | Edits (create / move)    | Observations | p50 (ms) |  p95 (ms) |  p99 (ms) | Reconnects | Converged boards |
| -------- | -----: | ----------------: | --------------------------: | -----------: | ------------------------ | -----------: | -------: | --------: | --------: | ---------: | ---------------: |
| S1       |      1 |                50 |                           5 |          120 | 28,424 (5,701 / 22,723)  |       28,424 |   70.859 |   135.839 | 1,998.734 |          0 |           1 of 1 |
| S2       |    200 |                 5 |                           1 |           60 | 60,000 (12,000 / 48,000) |       59,742 |  685.815 | 1,658.786 | 2,421.376 |          0 |       200 of 200 |
| S3       |      1 |                50 |                           5 |          120 | 28,920 (5,803 / 23,117)  |       28,889 |   71.690 |   206.449 |   798.443 |         25 |           1 of 1 |

S1 meets the 150 ms p95 target.
All S1 edits were observed and the board converged.
S2 spreads 1,000 editors across 200 boards on one host.
All 200 boards converged.
S3 repeats S1 and kills the `sync-a` container at 60 seconds.
The 25 editors on `sync-a` reconnected to `sync-b` with fresh tickets.
Every editor converged and the object count matched the created edits.

Latency includes the sync service persist buffer, which flushes every 100 milliseconds.
The numbers use loopback networking and no TLS.

### Browser performance

The Chromium end-to-end test used the same host and the fixture AI provider.
Playwright 1.66.1 ran Chromium 161.0.8219.4 against the Compose runtime images.
The test created a new 2,000-object board in a 50-column grid.
A new browser context kept HTTP and IndexedDB caches cold.

| Measurement                       |   Result | Required limit |
| --------------------------------- | -------: | -------------: |
| Navigation to `mirro:board-ready` | 1,024 ms | Under 2,000 ms |
| Three-second pan, p95 frame time  |  16.7 ms |    Under 20 ms |

Run `pnpm --filter web exec playwright test e2e/perf.spec.ts --project=chromium`.
The report annotations contain both measurements.

## Commands

```sh
make env
# Set MIRRO_EVAL_HOOKS_ENABLED=true in .env.
make stack
make load
```

`make load` runs S1, then S2, then S3, and prints one JSON object per scenario.
Set `LOAD_ARGS` to run one custom invocation.
Set `API_URL` and `SYNC_URL` to point at another stack.

## Related

- [Scaling architecture](../architecture/scaling.md)
- [Capacity](capacity.md)
- [Testing](../guides/testing.md)
