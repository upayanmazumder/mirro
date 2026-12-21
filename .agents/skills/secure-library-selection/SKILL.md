---
name: secure-library-selection
description: "Recommend and compare libraries for web applications. Use for dependency selection and replacement in Node.js, Next.js, NestJS, Flask, Django, Go, Rust, and React, especially for security controls."
---

# Secure library selection

1. Identify the required behavior, framework and runtime versions, deployment constraints, and dependency policies.
2. Check whether the standard library or framework provides the required control. Prefer supported built-in functionality when it meets the requirements.
3. Use `context7-mcp` and official project documentation to verify compatibility, safe defaults, and migration requirements.
4. Compare at most three viable options. Check maintenance, license, security policy, advisory history, dependency footprint, and operational cost.
5. Recommend one option and explain when to choose an alternative. State the advisory sources and date checked. Do not treat a missing advisory as proof of safety.

Use [OpenSSF guidance](https://best.openssf.org/Concise-Guide-for-Evaluating-Open-Source-Software.html) and [Scorecard](https://scorecard.dev/) as evidence, not pass criteria. Use [OSV](https://osv.dev/) and project advisories for known issues. Use [Go vulnerability data](https://vuln.go.dev/) or [RustSec](https://rustsec.org/) for the relevant ecosystem. Check resolved versions from lockfiles where available.

For JavaScript, check browser versus server support, Node runtime constraints, and Next.js runtime compatibility. For Python, check supported Python and framework versions. For Go and Rust, check toolchain requirements and optional features.

Do not install packages, run package scripts, upload private manifests, or change lockfiles during a recommendation-only task. Avoid custom cryptography and authentication protocols.
