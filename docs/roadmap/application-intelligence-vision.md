# Application Intelligence Vision

- **Status:** Documentation-only roadmap (architect-approved direction)
- **Updated:** 2026-12-05 (F11.3)
- **Public alpha readiness:** NOT READY (unchanged)
- **Boundary:** These directions are post-alpha candidates. They are **not** prerequisites for `v0.1.0-alpha`.

## Product direction

FullStack Sync AI is a local-first, open-source **Application Knowledge Infrastructure** platform for developers and AI agents.

The platform should progressively increase its knowledge of applications by integrating existing engineering tools and standardized evidence formats — preferring open formats, local artifact ingestion, and explicit user authorization.

## Future knowledge sources (candidates)

These are candidates, not implemented capabilities. Do not assert license compatibility or technical feasibility without separate evaluation.

- Git and pull-request history
- OpenTelemetry and OTLP
- Sentry
- Storybook and CSF
- React Docgen
- Playwright and Cypress
- Istanbul, LCOV and Cobertura
- JUnit XML and TRX
- Stryker and Stryker.NET
- SARIF
- Semgrep
- SonarQube
- ESLint and Roslyn analyzers
- CodeQL and Trivy
- CycloneDX and SPDX
- EF Core, SQL migrations and database schemas
- Figma and design tokens
- axe-core and Lighthouse
- Jira, Linear and GitHub Issues
- GitHub Actions and other CI systems
- AsyncAPI, GraphQL and Protobuf
- OpenFeature and feature-flag metadata
- Docker, Kubernetes and Terraform
- BPMN and DMN

## Future knowledge-source architecture

Proposed adapter stages (informed by future real adapters; **no plugin SDK in F11.3**):

1. Discovery
2. Ingestion
3. Validation
4. Normalization
5. Canonical identity correlation
6. Evidence provenance
7. Source and version compatibility
8. Freshness
9. Graph enrichment
10. Bounded context projection
11. Incremental updates
12. Privacy and redaction

## Future Application Intelligence Dashboard

Local-first dashboard proposal (not implemented):

- Project overview
- Architecture Explorer
- Feature Explorer
- API Explorer
- Business rules
- Requirements
- Test Intelligence
- UI Intelligence
- Database Intelligence
- Runtime Intelligence
- Security and quality findings
- Knowledge gaps
- Improvement recommendations
- Analysis history
- Developer onboarding

The dashboard should reuse existing intelligence artifacts and engines. It must not duplicate MCP or analysis business logic. An initial dashboard may visualize existing static artifacts before external integrations exist.

Potential future CLI surface: `fssync dashboard` (proposal only).

## Future Improvement Intelligence

Evidence-backed improvement recommendations should cover:

- Finding classification
- Deduplication
- Business impact
- Technical impact
- Evidence confidence
- Dependencies
- Prioritization
- Reviewable implementation tasks
- Acceptance criteria
- Relevant test scenarios

Do not introduce unsupported aggregate project-quality scores.

## Future Developer Onboarding Intelligence

- Role-based onboarding
- Architecture walkthroughs
- Business-domain learning
- Project-specific microlearning
- Feature-level explanations
- Task-specific onboarding
- Knowledge transfer
- Evidence-backed learning material
- Freshness and drift detection for onboarding content

Initial onboarding workflows may be documented in F12 using existing MCP capabilities. Do not implement a dedicated onboarding engine in F11.3.

## Immediate objective

Ship the first usable public release (`v0.1.0-alpha`) with coherent CLI artifact lifecycle (F11.3), critical remediation (F11.4), packaging (F11.5), clean-environment verification (F11.6), documentation (F12), and authorized private pilot / public alpha (F13).

Do not assign definitive delivery dates without subsequent architect review.
