# Test Intelligence Traceability Fixture (F10.3)

Focused React + ASP.NET Core synthetic fixture for evidence-backed test traceability.

## Contents

- Frontend validation helper, component, hook, mocked API client
- Backend service, handler, validation / authorization / state-transition rules
- Shared infrastructure (`AuthService`) that must not merge create vs publish features
- Docs JSON for rules, features, approved requirements (including superseded + NL-only)
- Negative controls (imported-unused, setup helper, ambiguous name, polarity conflict, etc.)

Analyzer-derived observations come from `@fssync/react-analyzer` + Roslyn when available.
Catalog / documentation overlays are supplied by `packages/test-intelligence/src/traceability-fixture.ts`.

Do not execute these tests as a product suite; they exist for static analysis only.
