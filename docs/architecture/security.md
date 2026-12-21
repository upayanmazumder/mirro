# Security architecture

This page gives an overview of the Mirro security design.
The threat model holds the full list of controls and their tests.
Issue #38 (I37) completes this page.

## Scope

This page covers these topics:

- Authentication and the token lifecycle.
- Role enforcement in api and sync.
- Network boundaries and egress rules.
- Secret handling.

## Related

- [Threat model](../security/threat-model.md)
- [Roles](../reference/roles.md)
