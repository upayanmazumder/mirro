---
name: web-security-audit
description: "Audit authorized web application source and fix security defects in Node.js, Next.js, NestJS, Flask, Django, Go, Rust, and React. Use for defensive website and API security reviews, remediation, and secure defaults."
---

# Web security audit and fixes

Use [OWASP ASVS](https://asvs.owasp.org/) to select controls. Use the [OpenAI security review workflow](https://github.com/openai/skills/tree/main/skills/.curated/security-best-practices) for review and remediation structure.

1. Identify frameworks, versions, entry points, deployment boundaries, identities, and sensitive assets from repository evidence.
2. Trace authentication, authorization, input validation, output encoding, and secret handling across browser, server, worker, and storage boundaries.
3. Check sessions, cookies, CSRF, CORS, CSP, uploads, outbound requests, cache isolation, and dependency advisories where applicable.
4. Report each finding with file and line, affected control, impact, confidence, and smallest safe fix. Mark unverified assumptions and unreviewed surfaces.
5. If the user requests fixes, correct the root cause and run targeted tests for the intended security control and normal behavior.

Use `context7-mcp` for version-specific documentation. Consult these primary references by stack:

- Node.js: [Security best practices](https://nodejs.org/en/learn/getting-started/security-best-practices). Check middleware order, proxy trust, and resource limits.
- Next.js: [OWASP guidance](https://cheatsheetseries.owasp.org/cheatsheets/Nextjs_Security_Cheat_Sheet.html). Check Route Handlers, Server Actions, and server-to-client data.
- NestJS: [Security documentation](https://docs.nestjs.com/security/authentication). Check guard coverage, validation pipes, and public route exceptions.
- Flask: [Security considerations](https://flask.palletsprojects.com/en/stable/web-security/). Check cookie configuration, host trust, template escaping, and request limits.
- Django: [OWASP guidance](https://cheatsheetseries.owasp.org/cheatsheets/Django_Security_Cheat_Sheet.html). Check production settings, CSRF, and object permissions.
- Go: [Go security](https://go.dev/security/). Check request limits, deadlines, contextual escaping, and vulnerable dependencies.
- Rust: [RustSec](https://rustsec.org/). Check route middleware, resource limits, enabled features, dependencies, and unsafe boundaries.
- React: [React DOM documentation](https://react.dev/reference/react-dom/components/common). Check raw HTML, untrusted navigation URLs, and secrets in client bundles.

Prefer local source and configuration review. Do not generate exploit payloads, reproduce attacks, probe live targets, or automate offensive actions. Do not transmit repository contents or secrets to external services.
