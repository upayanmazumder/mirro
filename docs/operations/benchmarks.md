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

## Planned scenarios

The load generator `tools/loadgen` and the browser spec `apps/web/e2e/perf.spec.ts` arrive in issue #33.
They are not on `main` yet, so this page holds no measured results.
When the issue lands, record the hardware, tool versions, command, and result for each run.

Planned load scenarios run against Compose with two sync instances through `make load`:

| Scenario | Setup                                                | Duration |
| -------- | ---------------------------------------------------- | -------- |
| S1       | 1 board, 50 editors at 5 operations per second       | 120 s    |
| S2       | 200 boards, 5 editors each at 1 operation per second | 120 s    |
| S3       | S1, then stop `sync-a` at 60 s                       | 120 s    |

The load generator creates evaluator sessions and tickets and runs `yrs` editors that create and move objects.
It embeds markers to measure apply-to-remote-observation latency and prints JSON with p50, p95, and p99.
S3 checks that clients reconnect to `sync-b` and converge without losing acknowledged edits.

The browser spec opens the seeded 2,000-object board with a cold cache and checks the board-ready mark.
It then runs a three-second scripted pan and checks the 95th percentile frame time.
CI runs the browser suite against the fixture AI provider.

## Current measurement status

No benchmark result is recorded on `main`.
The [capacity page](capacity.md) records the resource requests and the node memory budget from issue #34.
The [scaling page](../architecture/scaling.md) records the fan-out and catch-up design.
Measured values will replace this section when issue #33 merges.

## Related

- [Scaling architecture](../architecture/scaling.md)
- [Capacity](capacity.md)
- [Testing guide](../guides/testing.md)
