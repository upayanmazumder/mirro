# Mirro documentation

This index lists every Mirro document, grouped by reader.
Each page starts with a three-line summary and links one level deeper.
Each fact lives on one page, and other pages link to it.

## Levels

- Level 0: the root [README.md](../README.md) and [ARCHITECTURE.md](../ARCHITECTURE.md).
- Level 1: this index.
- Level 2: the topic pages below.

## Evaluator

Read these pages to check what Mirro does and how to test it.

- [Requirements](project/requirements.md): the organizer requirements and the fixed build decisions.
- [HTTP API](reference/http-api.md): how to read the OpenAPI specs and the evaluator contract.
- [Roles](reference/roles.md): the four board roles and their capabilities.
- [Architecture overview](architecture/overview.md): the services and how they connect.
- [Benchmarks](operations/benchmarks.md): the measured performance.
- [AI usage](project/ai-usage.md): where AI tools helped build Mirro.
- [Submission](project/submission.md): the material for the contest submission.

## Contributor

Read these pages before you change Mirro.

- [Roadmap](project/roadmap.md): each build step, its issue, and its milestone.
- [Contributing](guides/contributing.md): the issue, branch, and pull request procedure.
- [Local development](guides/local-development.md): run Mirro with Docker Compose.
- [Local Kubernetes](guides/local-kubernetes.md): run Mirro on k3d with Helm.
- [Testing](guides/testing.md): the test layers and how to run them.
- Architecture: [realtime sync](architecture/realtime-sync.md), [persistence](architecture/persistence.md), [AI facilitator](architecture/ai-facilitator.md), [scaling](architecture/scaling.md), and [security](architecture/security.md).
- Reference: [realtime protocol](reference/realtime-protocol.md), [data model](reference/data-model.md), [events](reference/events.md), and [configuration](reference/configuration.md).
- [Architecture decision records](adr/README.md): the reasons for the main design choices.

## Operator

Read these pages to deploy and run Mirro in production.

- [Deployment](guides/deployment.md): how a merge to `main` reaches production.
- [Configuration](reference/configuration.md): every variable and its defaults.
- [Runbook](operations/runbook.md): checks and fixes for production problems.
- [Capacity](operations/capacity.md): the resources that Mirro needs.
- [Threat model](security/threat-model.md): assets, trust boundaries, risks, and controls.
