---
name: modular-codebase-structure
description: "Use when creating, extending, or refactoring a codebase, choosing file or folder placement, defining feature boundaries, or reviewing modular architecture."
---

# Modular codebase structure

## Scope

Apply this skill when adding features, organizing files, or refactoring module boundaries.
Use the repository's established language and framework conventions first.
Do not reorganize unrelated code to apply this skill.

## Inspect before changing

1. Read the manifest, relevant entry points, and neighboring modules.
2. Identify the feature owner, public interfaces, and dependency direction.
3. Locate the relevant checks and affected callers.
4. Choose the smallest structure that supports the current requirement.

## File and folder placement

- Group code by feature or domain when related code changes together.
- Preserve framework-owned route, package, and entry-point locations.
- Keep feature-specific components, validation, helpers, and tests near their owner when repository conventions permit.
- Create subfolders only when they represent a real responsibility or improve navigation.
- Use descriptive names that identify the domain concept or operation.
- Avoid miscellaneous collections named `common`, `helpers`, `utils`, or `manager` without a specific responsibility.
- Extract shared code only when actual consumers need the same behavior and ownership is clear.
- Prefer a small amount of duplication over an incorrect shared abstraction.
- Do not create empty layers, speculative packages, or one-file wrappers without a concrete purpose.

## Boundaries and dependencies

- Give each module one cohesive responsibility and a small public interface.
- Keep implementation details internal.
- Keep dependency direction consistent with the repository architecture.
- Prevent circular dependencies between modules.
- Keep business rules independent of transport, persistence, or UI details when those boundaries already exist or provide concrete value.
- Put application composition and dependency wiring at entry points, not inside domain modules.
- Prefer explicit dependencies over hidden globals and service locators.
- Do not introduce an architecture framework merely to arrange folders.

## Safe changes

1. Identify callers before moving or renaming exported symbols.
2. Preserve behavior unless the requested change modifies it.
3. Update affected imports, entry points, exports, configuration, and existing assertions together.
4. Remove obsolete paths and compatibility exports unless compatibility is an explicit requirement.
5. Run the narrowest relevant checks after the final edit.

## Acceptance

- A new contributor can identify the feature owner from the file path.
- Files contain related responsibilities rather than unrelated code with similar syntax.
- Public interfaces expose intentional behavior without exposing implementation details.
- No circular dependencies or speculative abstraction layers are introduced.
- Report changed boundaries and the checks that passed.
