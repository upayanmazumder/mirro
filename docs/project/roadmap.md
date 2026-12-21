# Roadmap

This page maps each build step to its GitHub issue and milestone.
Contributors use it to pick the next issue and to check dependencies.
Epic [#1](https://github.com/upayanmazumder/mirro/issues/1) tracks every issue on this page.
The issue state on GitHub, not this page, shows which issues are complete.

## Rules

- Each issue closes with exactly one squash-merged pull request.
- The issue number is the plan key plus one. For example, I01 is #2.
- Issues and pull requests carry one `type:*` label.
- The GitHub Project "Mirro" holds the Area, Requirement, Priority, and Status fields.
- Merge a milestone's issues only after all issues of the previous milestone are merged.
- Pull requests for I33 and I34 live in the cluster repository. They close their Mirro issue with `Closes upayanmazumder/mirro#<n>`.

## Milestones

Each milestone is due at 23:59 IST on its date.

| Milestone                | Due date         |
| ------------------------ | ---------------- |
| D1 Foundations           | 21 December 2026 |
| D2 Core services         | 22 December 2026 |
| D3 Canvas and realtime   | 23 December 2026 |
| D4 History, comments, AI | 24 December 2026 |
| D5 Deploy and scale      | 25 December 2026 |
| D6 Ship                  | 26 December 2026 |

## Issues

The Requirements column uses the IDs from [section 5](requirements.md#5-mandatory-feature-map) and [section 7](requirements.md#7-optional-features-and-bonus) of the requirements.

### D1 Foundations

| Key | Issue                                                  | Title                                                | Type    | Requirements | Priority | Depends on                                             |
| --- | ------------------------------------------------------ | ---------------------------------------------------- | ------- | ------------ | -------- | ------------------------------------------------------ |
| I01 | [#2](https://github.com/upayanmazumder/mirro/issues/2) | Set up docs tree and record build decisions          | docs    | –            | P0       | –                                                      |
| I02 | [#3](https://github.com/upayanmazumder/mirro/issues/3) | Add agent context and vendored skills                | chore   | –            | P0       | [#2](https://github.com/upayanmazumder/mirro/issues/2) |
| I03 | [#4](https://github.com/upayanmazumder/mirro/issues/4) | Scaffold monorepo, Makefile, Compose, hooks          | chore   | –            | P0       | [#2](https://github.com/upayanmazumder/mirro/issues/2) |
| I04 | [#5](https://github.com/upayanmazumder/mirro/issues/5) | Add PR CI, policy checks, templates, repo rules      | ci      | –            | P0       | [#4](https://github.com/upayanmazumder/mirro/issues/4) |
| I05 | [#6](https://github.com/upayanmazumder/mirro/issues/6) | Define modular public and internal OpenAPI contracts | feature | –            | P0       | [#4](https://github.com/upayanmazumder/mirro/issues/4) |
| I06 | [#7](https://github.com/upayanmazumder/mirro/issues/7) | Define BoardSync gRPC contract                       | feature | –            | P0       | [#4](https://github.com/upayanmazumder/mirro/issues/4) |
| I07 | [#8](https://github.com/upayanmazumder/mirro/issues/8) | Record ADRs and threat model                         | docs    | –            | P0       | [#2](https://github.com/upayanmazumder/mirro/issues/2) |

### D2 Core services

| Key | Issue                                                    | Title                                             | Type    | Requirements | Priority | Depends on                                                                                                         |
| --- | -------------------------------------------------------- | ------------------------------------------------- | ------- | ------------ | -------- | ------------------------------------------------------------------------------------------------------------------ |
| I08 | [#9](https://github.com/upayanmazumder/mirro/issues/9)   | Build API service skeleton                        | feature | –            | P0       | [#6](https://github.com/upayanmazumder/mirro/issues/6), [#7](https://github.com/upayanmazumder/mirro/issues/7)     |
| I09 | [#10](https://github.com/upayanmazumder/mirro/issues/10) | Add password auth, sessions, CSRF, rate limits    | feature | M1           | P0       | [#9](https://github.com/upayanmazumder/mirro/issues/9)                                                             |
| I10 | [#11](https://github.com/upayanmazumder/mirro/issues/11) | Add GitHub sign-in                                | feature | M1           | P0       | [#10](https://github.com/upayanmazumder/mirro/issues/10)                                                           |
| I11 | [#12](https://github.com/upayanmazumder/mirro/issues/12) | Add workspaces, boards, members, role enforcement | feature | M1           | P0       | [#10](https://github.com/upayanmazumder/mirro/issues/10)                                                           |
| I12 | [#13](https://github.com/upayanmazumder/mirro/issues/13) | Add board share links                             | feature | M1           | P0       | [#12](https://github.com/upayanmazumder/mirro/issues/12)                                                           |
| I13 | [#14](https://github.com/upayanmazumder/mirro/issues/14) | Build sync board actors, protocol, persistence    | feature | M3, M4       | P0       | [#7](https://github.com/upayanmazumder/mirro/issues/7)                                                             |
| I14 | [#15](https://github.com/upayanmazumder/mirro/issues/15) | Fan out realtime across sync instances            | feature | B3           | P0       | [#14](https://github.com/upayanmazumder/mirro/issues/14)                                                           |
| I15 | [#16](https://github.com/upayanmazumder/mirro/issues/16) | Serve BoardSync mutations and changesets          | feature | M3           | P0       | [#14](https://github.com/upayanmazumder/mirro/issues/14)                                                           |
| I16 | [#17](https://github.com/upayanmazumder/mirro/issues/17) | Add realtime tickets, object routes, eval session | feature | M3           | P0       | [#12](https://github.com/upayanmazumder/mirro/issues/12), [#16](https://github.com/upayanmazumder/mirro/issues/16) |
| I17 | [#18](https://github.com/upayanmazumder/mirro/issues/18) | Build web shell, tokens, auth and workspace pages | feature | M1           | P0       | [#6](https://github.com/upayanmazumder/mirro/issues/6)                                                             |

### D3 Canvas and realtime

| Key | Issue                                                    | Title                                        | Type    | Requirements | Priority | Depends on                                                                                                         |
| --- | -------------------------------------------------------- | -------------------------------------------- | ------- | ------------ | -------- | ------------------------------------------------------------------------------------------------------------------ |
| I18 | [#19](https://github.com/upayanmazumder/mirro/issues/19) | Add shared board model package               | feature | M2           | P0       | [#18](https://github.com/upayanmazumder/mirro/issues/18)                                                           |
| I19 | [#20](https://github.com/upayanmazumder/mirro/issues/20) | Build canvas renderer and tools              | feature | M2           | P0       | [#19](https://github.com/upayanmazumder/mirro/issues/19)                                                           |
| I20 | [#21](https://github.com/upayanmazumder/mirro/issues/21) | Add realtime provider, presence, offline     | feature | M3           | P0       | [#17](https://github.com/upayanmazumder/mirro/issues/17), [#20](https://github.com/upayanmazumder/mirro/issues/20) |
| I21 | [#22](https://github.com/upayanmazumder/mirro/issues/22) | Add per-user undo and accessible object list | feature | M2           | P0       | [#21](https://github.com/upayanmazumder/mirro/issues/21)                                                           |
| I22 | [#23](https://github.com/upayanmazumder/mirro/issues/23) | Add evaluator contract smoke test            | test    | M3           | P0       | [#17](https://github.com/upayanmazumder/mirro/issues/17)                                                           |

### D4 History, comments, AI

| Key | Issue                                                    | Title                                       | Type    | Requirements | Priority | Depends on                                                                                                         |
| --- | -------------------------------------------------------- | ------------------------------------------- | ------- | ------------ | -------- | ------------------------------------------------------------------------------------------------------------------ |
| I23 | [#24](https://github.com/upayanmazumder/mirro/issues/24) | Add version history and restore             | feature | M4           | P0       | [#22](https://github.com/upayanmazumder/mirro/issues/22)                                                           |
| I24 | [#25](https://github.com/upayanmazumder/mirro/issues/25) | Add comments, mentions, notifications       | feature | M5           | P0       | [#22](https://github.com/upayanmazumder/mirro/issues/22)                                                           |
| I25 | [#26](https://github.com/upayanmazumder/mirro/issues/26) | Build AI worker runtime and clients         | feature | M6           | P0       | [#16](https://github.com/upayanmazumder/mirro/issues/16), [#17](https://github.com/upayanmazumder/mirro/issues/17) |
| I26 | [#27](https://github.com/upayanmazumder/mirro/issues/27) | Add clustering, text-to-diagram, summary    | feature | M6           | P0       | [#26](https://github.com/upayanmazumder/mirro/issues/26)                                                           |
| I27 | [#28](https://github.com/upayanmazumder/mirro/issues/28) | Add AI panel and undo for everyone          | feature | M6           | P0       | [#27](https://github.com/upayanmazumder/mirro/issues/27)                                                           |
| I28 | [#29](https://github.com/upayanmazumder/mirro/issues/29) | Add exports and templates                   | feature | G1           | P1       | [#22](https://github.com/upayanmazumder/mirro/issues/22)                                                           |
| I29 | [#30](https://github.com/upayanmazumder/mirro/issues/30) | Build container images and release workflow | ci      | –            | P0       | [#26](https://github.com/upayanmazumder/mirro/issues/26)                                                           |

### D5 Deploy and scale

| Key | Issue                                                    | Title                                             | Type    | Requirements | Priority | Depends on                                                                                                         |
| --- | -------------------------------------------------------- | ------------------------------------------------- | ------- | ------------ | -------- | ------------------------------------------------------------------------------------------------------------------ |
| I30 | [#31](https://github.com/upayanmazumder/mirro/issues/31) | Add Helm chart with local and production values   | chore   | –            | P0       | [#30](https://github.com/upayanmazumder/mirro/issues/30)                                                           |
| I31 | [#32](https://github.com/upayanmazumder/mirro/issues/32) | Add AI critique and voice notes                   | feature | B1, B2       | P1       | [#28](https://github.com/upayanmazumder/mirro/issues/28)                                                           |
| I32 | [#33](https://github.com/upayanmazumder/mirro/issues/33) | Add load generator, performance specs, benchmarks | test    | G2, M4       | P1       | [#22](https://github.com/upayanmazumder/mirro/issues/22), [#15](https://github.com/upayanmazumder/mirro/issues/15) |
| I33 | [#34](https://github.com/upayanmazumder/mirro/issues/34) | Free cluster capacity with KEDA HTTP              | chore   | –            | P0       | –                                                                                                                  |
| I34 | [#35](https://github.com/upayanmazumder/mirro/issues/35) | Register Mirro on the cluster                     | chore   | –            | P0       | [#31](https://github.com/upayanmazumder/mirro/issues/31), [#34](https://github.com/upayanmazumder/mirro/issues/34) |
| I35 | [#36](https://github.com/upayanmazumder/mirro/issues/36) | Go public and launch production                   | chore   | –            | P0       | [#35](https://github.com/upayanmazumder/mirro/issues/35)                                                           |

### D6 Ship

| Key | Issue                                                    | Title                                       | Type  | Requirements | Priority | Depends on                                                                                                                                                                   |
| --- | -------------------------------------------------------- | ------------------------------------------- | ----- | ------------ | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I36 | [#37](https://github.com/upayanmazumder/mirro/issues/37) | Add end-to-end test suite                   | test  | –            | P0       | [#28](https://github.com/upayanmazumder/mirro/issues/28), [#24](https://github.com/upayanmazumder/mirro/issues/24), [#25](https://github.com/upayanmazumder/mirro/issues/25) |
| I37 | [#38](https://github.com/upayanmazumder/mirro/issues/38) | Complete README, architecture, guides       | docs  | –            | P0       | [#36](https://github.com/upayanmazumder/mirro/issues/36)                                                                                                                     |
| I38 | [#39](https://github.com/upayanmazumder/mirro/issues/39) | Run production smoke and prepare submission | chore | –            | P0       | [#37](https://github.com/upayanmazumder/mirro/issues/37), [#38](https://github.com/upayanmazumder/mirro/issues/38)                                                           |
