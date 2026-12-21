---
name: file-size-and-cohesion
description: "Use when adding or editing source files, assessing file or function length, splitting large modules, or preventing oversized files and excessive fragmentation."
---

# File size and cohesion

## Principle

There is no universally correct line count.
Use responsibility, complexity, and change patterns to decide file boundaries.
Respect explicit repository limits before these defaults.
Do not compress formatting or remove useful comments to satisfy a count.

## Default review thresholds

These numbers trigger review, not automatic rejection or mandatory splitting.
Count physical source lines, including comments and blank lines, unless the repository defines another measure.

| Scope | Review trigger | Question |
| --- | --- | --- |
| Function or method | Above 50 lines | Does it mix operations or obscure the main control flow? |
| Handwritten source file | Above 300 lines | Does it contain independently owned responsibilities? |
| Handwritten source file | Above 500 lines | Is there a cohesive extraction that improves comprehension? |

Do not turn these thresholds into lint errors without explicit user approval.
Do not add a new dependency or CI gate merely to count lines.

## When to split

- Split when a file mixes distinct responsibilities, changes for unrelated reasons, or exposes an unclear interface.
- Extract a cohesive operation with a meaningful name and explicit inputs.
- Keep private helpers near their only consumer unless extraction improves comprehension or testing.
- Prefer functions before classes or packages when functions express the responsibility.
- Separate IO orchestration from computation when that improves testing or dependency boundaries.
- Preserve error propagation, transaction scope, ordering, and resource cleanup during extraction.
- Avoid new copies, allocations, repeated computation, or extra IO merely to shorten code.

## When not to split

- Keep related logic together when extraction forces readers through several files to understand one operation.
- Do not extract a trivial wrapper used once without a concrete readability benefit.
- Do not fragment a cohesive algorithm merely because it exceeds a threshold.
- Do not apply source thresholds to generated code, lockfiles, snapshots, migrations, data tables, or vendored code.
- Keep cohesive tests readable. Split test files by behavior or ownership, not arbitrary counts.
- Use stricter existing rules when the repository defines them.

## Procedure

1. Inspect the file and its callers.
2. Identify distinct responsibilities and state dependencies.
3. Leave a cohesive long file intact when no useful extraction exists.
4. Otherwise extract the smallest independently meaningful responsibility.
5. Update affected callers and existing assertions in the same change.
6. Run the repository's narrow relevant checks after the final edit.

Report any retained oversized file with a concrete reason when size review was requested.
Do not claim that shorter code is automatically more maintainable.
