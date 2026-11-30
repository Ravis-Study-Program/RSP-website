# RSP Website

RSP Website is the second-generation platform for Ravi's Study Program. It is
a React application backed by a Go modular monolith, a separate Better Auth
service, and PostgreSQL 18. Caddy presents the browser with one origin.

The repository intentionally contains no license, production credentials,
database exports, or legacy C# runtime.

## Repository map

```text
apps/web/       React, Vite, shadcn/ui (Base UI), Tailwind CSS, TanStack Query and Table
apps/auth/      Better Auth TypeScript service
backend/        Go API, worker, and administration CLI
scripts/        One-time operational scripts, including legacy import tooling
api/            OpenAPI 3 contract used to generate the TypeScript API client
db/             Goose database migrations
deploy/         Caddy, observability, and local-runtime configuration
docs/           Architecture, migration, security and operations runbooks
compose.yaml    Local development stack
```

## Prerequisites

- Docker Desktop, Colima, or another Compose v2 compatible engine (at least 4 GiB RAM recommended so Vite dev bundling does not OOM)
- `just`
- Go 1.26.11 for native development
- Node 24.19.0 and pnpm 10.15.0 for native development

The language versions are also recorded in `.tool-versions`. All production
containers are multi-stage, run as non-root where the upstream image permits,
and are available for common amd64 and arm64 Docker hosts.

## Start locally

```sh
cp .env.example .env
just bootstrap
just dev
```

Open <http://localhost:8080>. Mailpit is available at
<http://localhost:8025>, Prometheus at <http://localhost:9090>, and Grafana at
<http://localhost:3000>. PostgreSQL and observability ports bind to loopback;
Caddy is the browser application origin.

## Standard commands

| Command           | Purpose                                                                                                   |
| ----------------- | --------------------------------------------------------------------------------------------------------- |
| `just bootstrap`  | Install pinned Go and pnpm dependencies.                                                                  |
| `just dev`        | Start the application, PostgreSQL, Mailpit, Prometheus, and Grafana.                                      |
| `just generate`   | Regenerate the browser API client.                                                                        |
| `just migrate-up` | Apply app Goose migrations and the pinned Better Auth schema.                                             |
| `just seed`       | Load deterministic local-only fixture data.                                                               |
| `just reset-data` | Wipe local data, including accounts, and rebuild the fake accounts and fixture.                           |
| `just fake-data`  | Create local email/password Student, Mentor, Coordinator and Site Admin accounts with fixture data.       |
| `just fake-totp`  | Generate the current TOTP code from a fake account secret.                                                |
| `just check`      | Run non-mutating formatting, static, TypeScript and Compose checks.                                       |
| `just test`       | Run Go and TypeScript tests.                                                                              |
| `just e2e`        | Run desktop/mobile Playwright and axe checks.                                                             |
| `just e2e-real`   | Rebuild an isolated test stack and run authenticated Student, Coordinator and Director browser mutations. |

`just fake-data` also adds 24 clearly labelled local sample job listings across
all four company categories, 24 opt-ins to refer, and
12 private applications per fake account and cohort member. Histories include
assessments, interviews, rejections and offers, alongside open and closed jobs,
multiple locations and empty details. Sample application links use
`example.invalid`. Rerunning the command adds this fixture to older local data
once and preserves subsequent edits and deletions; `just seed` does not add it.

## Contracts and safety

- The browser calls `/api/auth/*` and `/api/v2/*` through Caddy. It never sends
  an actor ID; identity comes from a short-lived access JWT.
- Public requests to metrics paths receive `404`.
- The API owns PostgreSQL schema `app`, and Better Auth owns `auth`. Legacy
  import bookkeeping is created separately by the one-time import scripts.
- Application and audit history use UTC. The UI renders the member's saved IANA
  timezone.
- `.env.example` contains local placeholders only. Production validation rejects
  them; deployment secrets must come from the platform secret store.

Start with [architecture](docs/architecture.md), then use the
[operations runbook](docs/operations.md) for health, logs and observability.
Data and identity cutovers are deliberately separate runbooks:
[data migration](docs/data-migration.md) and
[auth cutover](docs/auth-cutover.md). Any pull request can opt in to its own
[canary](docs/canary.md) with fake data and self-service roles.

## Frontend components

Shared controls live in `apps/web/src/components/ui` and use the shadcn/ui
Base Nova design with Base UI primitives. `apps/web/components.json` configures
component generation; run `pnpm dlx shadcn@latest add <component>` from
`apps/web` to add components. Theme tokens are in `src/styles/tokens.css`,
with Tailwind theme mappings in `src/styles/global.css`. Pages and components
style with Tailwind utilities only; there are no CSS modules.
The segmented date picker retains React Aria for timezone-aware date/time entry.
To live edit any part of the frontend with your own coding agent, run
`/skill:impeccable live` (omp) or `/impeccable live` (Claude Code); see
[frontend design workflow](docs/frontend-design-workflow.md).
