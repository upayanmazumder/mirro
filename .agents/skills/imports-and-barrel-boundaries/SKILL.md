---
name: imports-and-barrel-boundaries
description: "Use when adding or changing imports, module exports, index files, barrel imports, package entry points, aliases, or dependency boundaries, especially in JavaScript and TypeScript."
---

# Imports and barrel boundaries

## Scope

Use the language's native module conventions.
The barrel rules below apply mainly to JavaScript and TypeScript.
A barrel is a module that re-exports symbols from other modules.
Do not introduce barrels in languages or repositories that do not use them.

## Import rules

- Follow the repository's established alias and relative-path conventions.
- Use explicit, statically resolvable imports.
- Remove imports made unused by the change.
- Preserve intentional side-effect imports and their required ordering.
- Use type-only imports and exports where supported and consistent with the project.
- Do not add aliases that duplicate existing aliases or hide dependency direction.
- Do not rewrite unrelated imports for cosmetic consistency.

## Barrel policy

- Use barrels only for intentional feature or package public interfaces.
- Prefer explicit named re-exports over wildcard exports in new public interfaces.
- Export only symbols that consumers actually need.
- Do not create an `index` file in every folder.
- Inside a feature, import internal files directly instead of importing through that feature's own barrel.
- Across features, use the established public interface rather than reaching into private implementation files.
- Use a direct public subpath when the package intentionally provides one.
- Respect package export maps and published compatibility guarantees.
- Keep barrels free of unrelated executable logic and side effects.
- Avoid chains of barrels that obscure symbol ownership or create circular dependencies.
- Do not mix server-only modules into client entry points.
- Keep distinct runtime environments behind distinct entry points when required.

## Performance and correctness

Barrels are not inherently faster or slower.
Effects depend on bundling, module evaluation, side effects, and dependency graphs.
Do not claim tree shaking eliminates every barrel cost.
Do not claim every barrel loads an entire package in every toolchain.
Inspect the actual toolchain before changing a dependency's import style.
Avoid mixing a boundary refactor with speculative bundle optimization.
Measure a relevant small case when performance motivates the change.

## Safe procedure

1. Inspect package entry points, export maps, and neighboring imports.
2. Find all callers before changing an exported symbol or public path.
3. Choose public imports for external consumers and direct imports for internal consumers.
4. Check for cycles, side effects, and runtime boundary violations.
5. Update every affected caller and existing assertion together.
6. Remove obsolete barrels and exports when they no longer serve a public interface.
7. Run the narrow relevant static checks or behavior tests after the final edit.

Preserve public compatibility when the user or package contract requires it.
Do not add compatibility re-exports by default.
