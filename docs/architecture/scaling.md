# Scaling

This page explains how Mirro scales out and survives instance loss.
Contributors and operators read it before they change replicas or fan-out.
Issue #38 (I37) completes this page.

## Scope

This page covers these topics:

- Sync on any instance, with fan-out through Valkey pub/sub.
- The catch-up poll that recovers missed messages.
- Replica counts and autoscaling for api, sync, and the worker.
- Measured load results.

## Related

- [Benchmarks](../operations/benchmarks.md)
- [Capacity](../operations/capacity.md)
