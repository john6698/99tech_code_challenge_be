# Problem 5 — User API

REST service exposing CRUD over a single **`User`** resource: account fields and profile fields in one record, one table.

**Stack:** ExpressJS · TypeScript · TypeORM + PostgreSQL · Zod validation · OpenAPI 3 + Swagger UI · Vitest + Supertest · Docker Compose.

---

## Quick start (Docker Compose)

```bash
cp .env.example .env      # optional — defaults work as-is
docker compose up --build
```

Migrations run automatically on boot (`applied 1 migration(s)` in the logs).

- API: <http://localhost:3000>
- Swagger UI: <http://localhost:3000/docs>
- OpenAPI JSON: <http://localhost:3000/openapi.json>
- Health: <http://localhost:3000/health>

Stop and wipe the database volume:

```bash
docker compose down -v
```

## Running locally (without Docker)

Needs Node 20+ and a reachable PostgreSQL.

```bash
npm install
docker compose up -d db                 # or point at any PostgreSQL you have
export DATABASE_URL=postgres://tasks:tasks@localhost:5432/tasks
npm run migration:run
npm run dev                             # tsx watch, hot reload
```

Production build:

```bash
npm run build && npm start
```

## Configuration

Every setting is an environment variable.

| Variable | Required | Default | Used by | Description |
| --- | --- | --- | --- | --- |
| `DATABASE_URL` | **yes** | — | api, CLI | PostgreSQL connection string. The app exits at startup if it is missing. |
| `PORT` | no | `3000` | api | HTTP port. |
| `PG_POOL_MAX` | no | `10` | api | Max PostgreSQL pool connections. |
| `TYPEORM_LOGGING` | no | `false` | api | Set to `true` to log every SQL statement. |
| `POSTGRES_USER` | no | `tasks` | compose | DB user; also feeds the api's `DATABASE_URL`. |
| `POSTGRES_PASSWORD` | no | `tasks` | compose | DB password. |
| `POSTGRES_DB` | no | `tasks` | compose | DB name. |
| `POSTGRES_PORT` | no | `5432` | compose | Host port mapped to Postgres. |

Under Compose, `DATABASE_URL` is assembled from the `POSTGRES_*` values — do not set it in `.env` for the containerised run.

## Architecture

```
src/
  entity/user.ts               TypeORM entity — single source of truth for the schema types
  migration/                   Versioned schema changes, each with up() and down()
    1755400000000-CreateUsers.ts
  schema/user.schema.ts        Zod request schemas — validation at the trust boundary
  repository/user.repository.ts  All database access; nothing above this layer touches TypeORM
  service/user.service.ts      Business rules (existence, email uniqueness) — throws HttpError
  controller/user.controller.ts  Express router: parse → call service → HTTP status
  middleware/                  asyncRoute (promise → next), error handler, 404 handler
  data-source.ts               DataSource config, shared by the app and the TypeORM CLI
  app.ts                       Composition root: DataSource → repository → service → router
  index.ts                     Startup: initialize, run migrations, listen, graceful shutdown
```

Request flow: `controller` (validate + HTTP) → `service` (rules) → `repository` (SQL) → PostgreSQL.

## Migrations

The schema is **never** auto-synchronised (`synchronize: false`); every change is a migration with both `up()` and `down()`.

```bash
npm run migration:show      # which migrations have been applied
npm run migration:run       # apply pending migrations (up)
npm run migration:revert    # roll back the last migration (down)
npm run schema:log          # SQL that would sync the schema — should print nothing
```

### Generating schema types / migrations

The entity is the source of truth. Change it, then let TypeORM diff it against the live database and write the migration:

```bash
export DATABASE_URL=postgres://tasks:tasks@localhost:5432/tasks
npm run migration:generate -- src/migration/AddSomething
```

Register the new class in the `migrations` array in [src/data-source.ts](src/data-source.ts). With the schema in sync the command prints
`No changes in database schema were found` — that is the check that the entity and the migrations have not drifted apart.

TypeScript types come from the same entity — import `User` and `UserStatus` rather than redeclaring shapes. Request types are
inferred from the Zod schemas (`CreateUserInput`, `UpdateUserInput`, `ListUsersInput`).

## Resource

```jsonc
{
  "id": "0dace62c-27d8-4e1f-b605-68c5875fa43a", // uuid, server-generated
  "email": "ada@example.com",                   // required, unique, lower-cased, ≤320 chars
  "name": "Ada Lovelace",                       // required, 1–120 chars, trimmed
  "status": "active",                           // active | inactive | suspended (default active)
  "phone": "+61 400 000 000",                   // optional, ≤32 chars
  "address": null,                              // optional, ≤200 chars
  "city": "Melbourne",                          // optional, ≤100 chars
  "country": "Australia",                       // optional, ≤100 chars
  "date_of_birth": "1990-05-17",                // optional, YYYY-MM-DD
  "bio": "Engineer.",                           // optional, ≤2000 chars
  "created_at": "2026-08-17T05:23:55.681Z",
  "updated_at": "2026-08-17T05:23:55.681Z"
}
```

## Endpoints

| Method | Path | Description | Success |
| --- | --- | --- | --- |
| `POST` | `/users` | Create a user, account and profile fields together | `201` + user |
| `GET` | `/users` | List users with filters | `200` + `{ data, total, limit, offset }` |
| `GET` | `/users/:id` | Get one user | `200` + user |
| `PATCH` | `/users/:id` | Update any subset of fields | `200` + user |
| `DELETE` | `/users/:id` | Delete a user | `204` |
| `GET` | `/health` | Liveness + DB check | `200` |
| `GET` | `/docs`, `/openapi.json` | API documentation | `200` |

`PATCH` is partial: omitted fields are left untouched, and an explicit `null` clears an optional field.

### List filters (`GET /users`)

| Query param | Type | Notes |
| --- | --- | --- |
| `status` | `active \| inactive \| suspended` | Exact match |
| `email` | string | Exact match, case-insensitive |
| `q` | string | Case-insensitive substring of `name` **or** `email` |
| `city` / `country` | string | Case-insensitive exact match |
| `created_before` / `created_after` | ISO-8601 | Range on `created_at` |
| `limit` | integer 1–100 | Default `20` |
| `offset` | integer ≥0 | Default `0` |
| `sort` | `created_at \| updated_at \| name \| email \| status` | Default `created_at` |
| `order` | `asc \| desc` | Default `desc` |

Filters combine with `AND`. `total` is the count *before* pagination. Unknown query params are rejected.

### Errors

| Status | When |
| --- | --- |
| `400` | Validation failed (bad body, bad query param, malformed uuid, invalid JSON). Body carries `details[]` with `path` + `message`. |
| `404` | User or route not found |
| `409` | Email already registered |
| `500` | Unexpected server error (details logged, never returned) |

## Examples

```bash
# Create — account and profile in one call
curl -X POST localhost:3000/users -H 'Content-Type: application/json' -d '{
  "email":"ada@example.com","name":"Ada Lovelace","phone":"+61 400 000 000",
  "city":"Melbourne","country":"Australia","date_of_birth":"1990-05-17","bio":"Engineer."
}'

# List with filters
curl "localhost:3000/users?q=ada&status=active&city=melbourne&sort=name&order=asc&limit=10"

# Get one
curl localhost:3000/users/<id>

# Update — any mix of fields; null clears an optional one
curl -X PATCH localhost:3000/users/<id> -H 'Content-Type: application/json' \
  -d '{"name":"Ada L.","city":"Sydney","bio":null}'

# Delete
curl -i -X DELETE localhost:3000/users/<id>
```

