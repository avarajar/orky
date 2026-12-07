# Docker infra: one place to see, stop and clean containers, and per-session environments

Status: phase 1 being built (December 2026). Phase 2 is designed here and built after phase 1 ships.

## Why

People run several sessions of the same project at once. Each session's `docker compose up` fights for the same container names and host ports (5432, 6379). Environments also come up slowly. Nobody cleans up after a session ends: on one machine Docker held 95 images, 632 volumes (565 orphaned) and 510 build cache entries, about 159 GB reclaimable. Eleven of its nineteen compose stacks pointed at worktrees that no longer existed.

## Runtime: Kiri first

Orky talks to the Docker Engine API over a Unix socket and does not depend on a product. It finds the socket in this order:

1. `FORGE_DOCKER_SOCKET`
2. Kiri: `~/.kiri/run/docker.sock`
3. `/var/run/docker.sock`

Kiri is the recommended runtime. Benchmarks on one Mac, Kiri 0.3.0 against OrbStack:

| Measure | Kiri | OrbStack |
|---|---|---|
| Container start and remove, bridge network | 32–48 ms | 290–300 ms |
| Postgres + Redis compose until healthy | 0.75–1.1 s | 2.9–3.7 s |
| `docker build` without cache (copy a Django repo, compile it) | 2.0–2.2 s | 2.35–2.4 s |
| Read every file of a 2 400-file bind-mounted repo | 0.22 s | 0.09 s |
| Write and delete 3 000 small files on a bind mount | 0.85–1.05 s | 0.38–0.46 s |
| Host file change seen by inotify in the container | 34 ms | 140 ms |

Kiri wins what Orky does most: bringing environments up and down. OrbStack wins bulk bind-mount I/O.

Kiri 0.3.0's bridge networking failed with `netlink recv: No buffer space available` until `kiri vm set --shared-nat off` and `kiri engine restart`. Kiri's `/system/df` returns empty build cache rows, so the build cache figure can be zero there.

## Phase 1: the Infra page

### What it shows

Everything on the runtime is grouped by **stack**:

- A container with `com.docker.compose.project` belongs to that compose project's stack.
- Its folder comes from `com.docker.compose.project.working_dir`, or `com.supabase.cli.workdir` for stacks the Supabase CLI starts.
- A container without compose labels is a stack of one.

Each stack is matched to CW: the CW project whose path holds the folder, and the session whose worktree holds it.

Each stack gets one **verdict**:

| Verdict | When | Suggested action |
|---|---|---|
| `orphan` | Its folder no longer exists; or its session is done; or the folder is under a project's `.tasks/` with no session | Remove (containers and their volumes) |
| `idle` | Something runs, and no active session owns the folder | Stop |
| `in-use` | Something runs in a folder an active session owns | None |
| `stopped` | Nothing runs, and its folder still belongs to a project or an active session | None (Remove offered) |

Outside stacks:

- **Unused images:** no container uses them. Offered: Remove.
- **Loose volumes:** no container mounts them (`RefCount` 0). Offered: Remove, unless the volume is protected.
- **Build cache:** offered: Prune.

The page's header says the runtime, the socket and the total that the suggestions would free.

### Safety

- Nothing is removed without a click. Every removal names what goes and its size in a confirmation.
- Destructive routes require `confirm: true` in the body. They act only on ids and names the last inventory listed, so a stale page cannot remove something new.
- Protected volumes (`<dataDir>/infra.json` → `protectedVolumes`) are never removed. That includes as part of a stack. The page marks them.
- Images are removed without force, so Docker refuses one a container still uses.

### Warning

The sidebar's Infra entry shows how many suggestions there are. It turns warm when the reclaimable total passes `warnBytes` (default 20 GB, in `infra.json`).

### API (`/api/infra`)

- `GET /status`: `{ runtime, socket, reachable, error?, report }`. 30 s cache; `?fresh=1` reads again.
- `POST /stop`: `{ containers: string[] }`.
- `POST /remove`: `{ confirm: true, containers?: string[], volumes?: string[], images?: string[] }`.
- `POST /prune-build-cache`: `{ confirm: true }`.
- `GET|PUT /settings`: `{ protectedVolumes: string[], warnBytes: number }`.

Every route sits behind the same origin guard and token as the rest of Forge.

### Code

- `packages/core/src/docker-api.ts`: socket discovery and a small Engine API client (`node:http` with `socketPath`, no dependency).
- `packages/core/src/docker-infra.ts`:
  - `buildReport(df, ctx)`: a pure function, unit-tested.
  - The actions, which check ids against the last report.
  - Settings.
- `packages/core/src/infra-routes.ts`.
- Console:
  - `pages/Infra.tsx`
  - `hooks/useInfra.ts` (5 min polling, 30 s while the page is open)
  - The `infra` entry in `Sidebar.tsx`.

## Phase 2: environments per session (designed, not built)

### Detection

A project gets an environment when its repo has `docker-compose.yml`, `compose.yaml` or `docker-compose.local.yaml`. It can also have `.orky/env.yml` (in the repo, or a personal copy in `<dataDir>/envs/<project>.yml`, which wins).

### Shared mode (default)

Each project runs one long-lived stack of its stateful services: `orky-<project>-shared`, with Postgres, Redis and the like. A session gets its own resources inside it:

- **Postgres:** `CREATE DATABASE <project>_<session> TEMPLATE <project>_template`. This takes seconds even for gigabytes. The template is seeded once, by the project's seed command or from a dump.
- **Redis:** a database index per session, or a key prefix.
- **The agent's environment:** the session gets `DATABASE_URL`, `REDIS_URL` and the rest, written from `.orky/env.yml`'s templates.

Shared mode does not suit a task that changes a service itself, for example a Postgres version or its configuration.

### Isolated mode

The whole compose file runs per session as `orky-<project>-<session>`:

- Nothing is published on host ports. Services are reached through Kiri's domains (`<service>.<compose project>.kiri.local`, after `kiri setup --domains`). A runtime without domains gets a free port block per session.
- Data is copied from the template volume.
- It is chosen per project, or per session from New task.

### Lifecycle

- **Opening a session:** brings up its resources, or the shared stack if it is down.
- **Mark done:** drops the session's database and index, or brings an isolated stack down with its volumes.
- **No open session for N hours:** the shared stack stops. Kiri wakes it in about a second when needed.
- **Status:** the session page shows an Infra chip with the state, logs, Restart and Down.

### `.orky/env.yml` (sketch)

```yaml
mode: shared            # shared | isolated
compose: docker-compose.local.yaml
shared:
  postgres: { service: postgres, template: app_template, seed: "make seed" }
  redis: { service: redis }
env:
  DATABASE_URL: "postgres://postgres:postgres@{postgres.host}:{postgres.port}/{postgres.db}"
  REDIS_URL: "redis://{redis.host}:{redis.port}/{redis.index}"
```

A "Suggest config" button runs an agent that reads the compose file, `.env.example` and the README. It proposes this file for the person to review.
