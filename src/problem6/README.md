# Problem 6 — Live Scoreboard Module (Specification)

Specification for the **Scoreboard module** of the API service. Written for a backend team to implement.

**Stack:** ExpressJS · TypeScript · TypeORM + PostgreSQL · Zod · Vitest. Redis and NATS enter in later phases only.

---

## 1. Scope

| # | Requirement | Covered by |
|---|---|---|
| 1 | Show top 10 user scores | `GET /scoreboard/top` (§3.2) |
| 2 | Live update of the scoreboard | Server-push channel (§3.3) |
| 3 | Action increases the user's score | `POST /scores/increment` (§3.1) |
| 4 | Action dispatches an API call | Same endpoint, with a one-time action token |
| 5 | Prevent unauthorised score increase | Five layers (§5), built in full in Phase A |

Out of scope: what the action is, login/registration (assumed to exist), the frontend.

---

## 2. Roadmap

One architecture in three phases. **Build A now.** Move to the next only when a number crosses a line.

| Phase | Writes/s | Infra | Services | Write path | Returns |
|---|---|---|---|---|---|
| **A** — now | < 200 | Postgres | 1 | sync transaction | `200` + new score |
| **B** — next | 200 – 2,000 | + Redis | 1 | sync transaction | `200` + new score |
| **C** — at scale | > 2,000 | + NATS JetStream | 2 | async, via JetStream | `202 Accepted` |

**Phase A** — top 10 from an indexed Postgres query, live push over SSE via `LISTEN/NOTIFY`.
**Phase B** — top 10 from a Redis ZSET, live push over WebSocket via Redis pub/sub.
**Phase C** — same reads as B; the API only publishes, and a consumer service does the writes.

**Move on from A when** writes exceed 200/s, or more than 2 API instances are needed.
**Move on from B when** writes exceed 2,000/s, or a second service needs score events, or replay becomes necessary.

§3, §4 and §5 are the same in all three phases. Upgrades change internals only. The one client-visible change in the whole roadmap is `200` → `202` at Phase C.

---

## 3. API contract

### 3.1 `POST /api/v1/scores/increment`

```
Authorization: Bearer <JWT>
Idempotency-Key: <uuid v4>        // required
{ "actionToken": "<signed token issued when the action started>" }
```

The client **never** sends a score or a delta — the points value is looked up server-side from the action type inside `actionToken`.

| Code | Meaning |
|---|---|
| `200` `{ score, rank }` | Applied, new total returned (Phase A, B) |
| `202` `{ accepted, eventId }` | Queued, applies within ~1 s (Phase C) |
| `400` | Malformed body, or missing `Idempotency-Key` |
| `401` | Invalid JWT, or invalid/expired `actionToken` |
| `403` | `actionToken.sub` ≠ JWT `userId` — token used by another user |
| `409` | `actionToken` already consumed |
| `429` | Rate limit exceeded |
| `503` | Downstream unavailable; retry with the **same** `Idempotency-Key` |

Same `Idempotency-Key` twice → same response, nothing applied twice.

### 3.2 `GET /api/v1/scoreboard/top?limit=10`

```json
{ "version": 184213, "leaders": [ { "rank": 1, "userId": "u_123", "username": "alice", "score": 4820 } ] }
```

`version` is monotonic; the client uses it to drop stale pushes.

### 3.3 Live channel

Phase A: `GET /api/v1/scoreboard/stream` (SSE). Phase B/C: `WS /ws/scoreboard`. Same payload either way:

```json
{ "type": "scoreboard.update", "version": 184214, "leaders": [ ... ] }
```

Client rules: take one snapshot frame on connect; ignore any frame with `version` ≤ the last applied; reconnect with backoff + jitter; re-fetch `GET /top` every 60 s to heal a wedged connection.

---

## 4. Data model

Created once in Phase A, never migrated again.

```sql
CREATE TABLE user_scores (
  user_id     UUID PRIMARY KEY REFERENCES users(id),
  score       BIGINT NOT NULL DEFAULT 0 CHECK (score >= 0),
  frozen      BOOLEAN NOT NULL DEFAULT false,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_user_scores_score ON user_scores (score DESC) WHERE NOT frozen;

-- append-only audit trail: anti-fraud record + rebuild source
CREATE TABLE score_events (
  event_id    UUID PRIMARY KEY,        -- == Idempotency-Key; dedupe happens here
  user_id     UUID NOT NULL REFERENCES users(id),
  action_type TEXT NOT NULL,
  delta       INT  NOT NULL CHECK (delta > 0),
  token_jti   TEXT NOT NULL,
  ip          INET,
  user_agent  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_score_events_user_time ON score_events (user_id, created_at DESC);

-- Phase A only; Phase B/C move this to a Redis key
CREATE TABLE action_nonces (jti TEXT PRIMARY KEY, used_at TIMESTAMPTZ NOT NULL DEFAULT now());
```

`event_id` as PRIMARY KEY **is** the idempotency mechanism. Retries, redeliveries and double-clicks all collide on the unique index, and the handler treats that collision as success. A constraint, not an `if (alreadyProcessed)` check — the latter has a race window.

---

## 5. Security (requirement 5)

Built in full in Phase A. Later phases move where layers 3 and 5 are stored, never what they guarantee.

1. **JWT auth.** `userId` comes from the verified claim, never from the body. Validate signature, `exp`, `iss`, `aud`.
2. **Server-authoritative points.** `delta` comes from a server-side map keyed by `action_type`. A fully reverse-engineered client can replay a legitimate action at worst; it can never invent a value.
3. **Single-use action token.** Issued when the action *starts*: `{ jti, sub: userId, action_type, exp: +5min }`, HMAC-signed server-side. On completion: verify signature and `exp`, check `sub === jwt.userId` else `403`, then burn `jti` (`INSERT action_nonces` in A, `SET nonce:{jti} NX EX 900` in B/C) — collision means already spent, so `409`.
4. **Idempotency key.** Becomes `score_events.event_id`, and the NATS `Nats-Msg-Id` in Phase C.
5. **Rate limiting.** Per user (e.g. 10/min, 200/day) and per IP at the edge. `429` and logged.

Plus, always: an append-only `score_events` audit trail; an offline job that freezes accounts with impossible patterns (too many events per minute, many users from one IP, completions faster than physically possible); TLS on every hop; signing secrets in a secret manager with N/N−1 rotation.

**Not a defence:** client-side validation, obfuscation, an undocumented endpoint. Assume a hostile client.

---

## 6. Phase A — build now

**What it is.** One API service, one Postgres. The increment is a single transaction and the response carries the new score. Live updates ride `LISTEN/NOTIFY` out to SSE clients. No cache, no broker, no second process.

```mermaid
flowchart LR
    U["User completes action"] -->|"1. POST /scores/increment<br/>JWT + actionToken + Idempotency-Key"| API["API Service<br/>auth · verify token · burn nonce"]
    API -->|"2. one transaction:<br/>INSERT score_events<br/>UPDATE user_scores RETURNING score"| PG[("PostgreSQL")]
    API -.->|"3. 200 OK { score: 120 }"| U
    API -->|"4. NOTIFY scoreboard"| PG
    PG -->|"5. LISTEN wakes the service"| SSE["SSE broadcaster<br/>(in-process)"]
    SSE -->|"6. push top-10"| B["All connected browsers"]
    API -->|"GET /top → ORDER BY score DESC LIMIT 10"| PG
```

Failure branches:

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant A as API Service
    participant P as PostgreSQL

    C->>A: POST /scores/increment
    A->>A: verify JWT, then actionToken
    alt token invalid / wrong subject
        A-->>C: 401 / 403
    else valid
        A->>P: BEGIN · INSERT action_nonces (jti)
        alt jti exists
            A-->>C: 409 token already used
        else fresh
            A->>P: INSERT score_events (event_id PK)
            alt event_id exists
                A-->>C: 200 OK (retry, score unchanged)
            else new
                A->>P: UPDATE user_scores SET score = score + delta RETURNING score
                A->>P: COMMIT · NOTIFY scoreboard
                A-->>C: 200 OK { score }
                P->>C: SSE frame to every client
            end
        end
    end
```

**What the dev team handles**

- **Transaction order:** nonce insert → event insert → `UPDATE ... RETURNING score` → commit. `NOTIFY` fires *after* commit, never inside it.
- **Two unique violations, opposite meanings.** `action_nonces` conflict → `409`. `score_events` conflict → `200` with the current score, because that is a legitimate retry. Swapping these two is the most likely bug in this phase.
- **`WHERE NOT frozen`** on the `UPDATE`, so a frozen account's increments no-op.
- **One dedicated `LISTEN` connection per instance**, outside the TypeORM pool. On notify: re-read the top 10, bump the version, write one SSE frame per client.
- **SSE hygiene:** `text/event-stream`, no compression on that route, drop the client on `req.on('close')` — a leaked client set is a slow memory leak.
- All five security layers from §5, and the `score_increment_total` / `scoreboard_read_duration_seconds` metrics that decide whether Phase B ever happens.

**Files**
```
src/controller/score.controller.ts     # POST /increment, GET /top, GET /stream
src/service/score.service.ts           # the transaction, delta lookup
src/service/action-token.service.ts    # issue + verify HMAC tokens
src/sse/scoreboard.stream.ts           # LISTEN connection + SSE broadcaster
src/entity/{user-score,score-event,action-nonce}.ts
src/schema/score.schema.ts             # zod
src/migration/*-CreateScoreTables.ts
```

**Pros** — one place to look when a number is wrong; strong consistency, so no eventual-consistency window for the frontend; the score exists in exactly one place, so no drift job and no rebuild routine; ~7 files and one container for tests.

**Cons** — low write ceiling, and it is Postgres row contention rather than anything tunable; `LISTEN/NOTIFY` ties the push channel to a per-instance connection, which blocks horizontal scaling; reads compete with writes on the same database; no event replay.

---

## 7. Phase B — next

**What it is.** Phase A plus Redis. Still one service, still a synchronous transaction. Redis does two jobs: the ZSET serves the top 10, and pub/sub fans updates out to every API instance — which is what allows running more than two of them.

```mermaid
flowchart LR
    U["User completes action"] -->|"1. POST /scores/increment"| API["API Service<br/>(N instances)"]
    API -->|"2. transaction commits FIRST"| PG[("PostgreSQL<br/>source of truth")]
    API -->|"3. ZINCRBY scoreboard:global"| REDIS[("Redis<br/>ZSET + pub/sub")]
    API -.->|"4. 200 OK { score: 120 }"| U
    API -->|"5. PUBLISH scoreboard.updated<br/>(only if top 10 changed)"| REDIS
    REDIS -->|"6. fan-out to every instance"| WS["WebSocket gateways"]
    WS -->|"7. push top-10 frame"| B["All connected browsers"]
    API -->|"GET /top → ZREVRANGE 0 9"| REDIS
```

**What the dev team handles**

- **Postgres commits first, `ZINCRBY` second.** The single most important rule in this phase: a `ZINCRBY` issued before a transaction that then rolls back inflates the cache permanently, and nothing notices until the nightly drift job.
- **Rebuild routine** — `SELECT user_id, score FROM user_scores WHERE NOT frozen ORDER BY score DESC LIMIT 10000` pipelined into the ZSET. A callable admin operation, **with a test**: code that only runs during an incident is code that only breaks during an incident.
- **Nightly drift check** — `SUM(score_events.delta)` per user vs `user_scores.score` vs the ZSET. Mismatch pages; Postgres wins.
- **Postgres read fallback** on `GET /top` while the ZSET is missing, so a cold Redis costs latency rather than availability.
- **Publish only when the top 10 actually changed** — a user at rank 500 gaining points is not an event.
- Move nonce and rate-limit storage to Redis, and **delete** the `LISTEN` connection and SSE broadcaster — leaving both running means two code paths pushing the same update.

**New files:** `scoreboard.service.ts` (ZSET reads + rebuild), `ws/scoreboard.gateway.ts` (WebSocket server + Redis subscriber), `jobs/drift-check.ts`.

**Pros** — solves the genuinely hard part of this feature (one update, N stateless instances) in a few lines, with infrastructure the ZSET already required; reads fully decoupled from writes; still `200` + new score, so no frontend rework; still one deployable service.

**Cons** — the score now lives in two places, and that is the entire cost of this phase: it buys a drift job, a rebuild routine and a read fallback that Phase A did not need; Redis pub/sub is fire-and-forget, so a lost fan-out message is never redelivered (the 60 s client re-fetch is what covers this); writes are still synchronous, so a slow Postgres still surfaces as timeouts; still no replay.

---

## 8. Phase C — at scale

**What it is.** The API stops writing: it authenticates, verifies, publishes, returns `202`. A separate `score-consumer` does the persistence, the cache update and the broadcast. Stream `SCORES`, subject `score.increment.<userId>` — the per-user subject keeps ordering within a user while different users process in parallel.

```mermaid
flowchart LR
    U["User completes action"] -->|"1. POST /scores/increment"| API["API Service<br/>auth · verify · publish only"]
    API -->|"2. publish score.increment.userId<br/>Nats-Msg-Id = Idempotency-Key"| NATS[("NATS JetStream<br/>stream: SCORES")]
    API -.->|"3. 202 Accepted"| U
    NATS -->|"4. pull (durable consumer)"| CON["Consumer Service"]
    CON -->|"5. transaction FIRST"| PG[("PostgreSQL")]
    CON -->|"6. ZINCRBY"| REDIS[("Redis ZSET")]
    CON -->|"7. publish scoreboard.updated"| NATS2[("NATS core pub/sub")]
    NATS2 -->|"8. fan-out"| WS["WebSocket gateways"]
    WS -->|"9. push top-10 frame"| B["All connected browsers"]
    API -->|"GET /top"| REDIS
```

**What the dev team handles**

- **ACK discipline.** ACK only after Postgres commits *and* the ZSET is updated. ACK early and a crash loses the increment silently; the un-ACKed path is what makes redelivery safe.
- **Same ordering rule as Phase B**, now inside the consumer: Postgres first, Redis second.
- **`Nats-Msg-Id = Idempotency-Key`** on publish, so JetStream suppresses duplicate publishes on top of the `event_id` constraint.
- **Publish failure → `503`, nothing persisted.** Never return `202` for a message the broker did not acknowledge.
- **Trace id through NATS headers**, so one trace spans request → consumer → push. Without it, debugging the async path means correlating by timestamp.
- **NATS auth** per service: `score-api` may only publish `score.increment.>`, `score-consumer` may only consume it.
- **The `202` contract change, agreed with the frontend team before implementation** — not after.

**Pros** — burst absorption: the API answers once the message is durably accepted, so a slow database becomes queue depth instead of failed requests; replay, so a consumer bug that mis-scored for two hours is fixed by correcting the code and reprocessing; multiple independent consumers (analytics, achievements, anti-fraud) on the same stream without touching the write path; API and consumer scale independently.

**Cons** — `200` → `202`: the API can no longer return the new score, the only client-visible regression in the roadmap and a product decision as much as a technical one; two services and three stateful systems to run and to test against; debugging is materially harder, since a missing increment could be queued, failing in the consumer, or applied but not broadcast; more operational surface — stream retention, consumer config, ACK timeouts, dead letters.

---

## 9. Performance targets

| Phase | Writes/s | `GET /top` p99 | Push latency | Push clients | Consistency |
|---|---|---|---|---|---|
| **A** | ~200 | < 100 ms | < 100 ms | ~2k | strong |
| **B** | ~2,000 | < 50 ms | < 200 ms | ~50k | strong |
| **C** | > 2,000 | < 50 ms | p95 < 1 s | ~50k | eventual |

- **`GET /top`** — Phase A is a sub-10 ms indexed query behind a 5 s CDN cache; B and C read the ZSET and never touch the database.
- **Push latency** — action completed → other clients see the new top 10. Phase C's figure is bounded by consumer lag, which is the promotion's real cost.
- **Push clients** — Phase A is SSE across 1–2 instances; B and C are WebSocket across N instances, no sticky sessions.
- **Burst behaviour** — A and B surface a slow database as request timeouts; C turns the same burst into queue depth.

Postgres is the source of truth in every phase; Redis is a derived view that can always be rebuilt.

---

## 10. Testing

- **Unit** — action-token verification (expired, wrong `sub`, tampered signature, reused `jti`); `delta` lookup per action type.
- **Integration** (Testcontainers) — same `Idempotency-Key` twice changes the score exactly once; same `actionToken` twice → `409`; frozen user's increment rejected and absent from the top 10. B/C: rebuild reproduces the ZSET exactly, and the drift job catches a deliberately corrupted one. C: a replayed message is a no-op.
- **E2E** — two clients see the same update within 1 s; a client that drops its connection converges after reconnect.
- **Security** — valid JWT with no `actionToken` → `401`; replayed token → `409`; user A's token used by user B → `403`; 100 rapid calls → `429`. Runs in every phase, must never regress.
- **Load** — drive the current phase's ceiling for 5 minutes, assert no lost events. This is also how a promotion trigger gets confirmed instead of assumed.

---

## 11. Comments and suggested improvements

1. **Start at A and resist skipping ahead.** The argument is debuggability, not cost: in Phase A a wrong number has one possible location, and each phase multiplies the candidates. B is also the likely permanent home — most systems of this shape never outgrow it, and A → B is cheap (add Redis, no contract change, no new service). Jumping A → C skips the phase that solves the actual problem.

2. **Settle the `202` question with the frontend team before Phase C.** If the UI must show the new total immediately, Phase C should keep the write synchronous and use NATS only for fan-out.

3. **Consider staying on SSE permanently.** The board is strictly server-to-client, and SSE reconnects automatically with no upgrade handshake, no ping/pong and no sticky sessions. Nothing else in Phase B depends on the transport, so switch to WebSocket only when something genuinely bidirectional (chat, presence, reactions) appears.

4. **Coalesce broadcasts from B onward.** At high volume the top 10 changes faster than clients can render. Publish at most every 250 ms with the latest snapshot instead of once per event — cheap, and it prevents a self-inflicted client-side DoS. Keep the payload to the top 10 plus a version; if per-user rank is needed, add `GET /scoreboard/me` backed by `ZREVRANK` rather than fattening every broadcast.

5. **Namespace the cache key as `scoreboard:{scope}:{period}` from day one.** Daily/weekly/friends boards are a near-certain follow-up; one parameter now avoids a migration later. Do not build the periods until asked.

6. **`ZINCRBY` assumes deltas only.** A future "set score to X", fraud rollback or seasonal reset must go through the rebuild path, never the increment path — another reason the rebuild routine is a tested first-class operation. Similarly, `CHECK (score >= 0)` is deliberate: it stops a future penalty feature from silently going negative, and lifting it should be an explicit decision.

7. **Phase C's separate consumer is optional at first.** Running the JetStream consumer in-process still buys burst absorption and replay with one fewer deployment unit. Split it out when consumer and API scaling genuinely diverge.

8. **Re-measure the §2 thresholds.** They assume a standard Postgres instance and a typical contention profile. Correct them here as the real workload is learned — a roadmap with stale triggers is worse than none, because it gets trusted.
