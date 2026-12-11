# CollabNote Architecture

Real-time collaborative plain-text editor. The server is the single authority on edit order (operational transformation, "Jupiter" style). Clients edit optimistically and rebase against the server's order.

## Layout

```
backend/src/ot/        pure OT logic, shared with the frontend (no I/O, no imports from outside ot/)
backend/src/auth/      JWT sign/verify, auth middleware
backend/src/routes/    REST routes
backend/src/socket/    socket.io server, handlers, presence
backend/tests/         integration tests (real Postgres test DB + real Redis)
frontend/              React + TypeScript + Vite; imports OT code through alias `@ot` -> ../backend/src/ot
```

## OT module (`backend/src/ot`)

```ts
export type Op =
  | { type: "insert"; pos: number; text: string }
  | { type: "delete"; pos: number; length: number };

apply(doc: string, ops: Op[]): string                       // ops applied in order; throws RangeError if out of bounds
transform(op: Op, against: Op, opWins: boolean): Op[]       // rewrite `op` as if `against` happened first; may return 0, 1 or 2 ops
transformOps(ops: Op[], against: Op[], opsWin: boolean): Op[]
transformIndex(index: number, ops: Op[]): number            // move a caret/selection offset through ops
diff(before: string, after: string): Op[]                   // 0-2 ops (common prefix/suffix -> one delete and/or one insert)
```

Tie rule: when two inserts hit the same position, the side with `opWins = true` ends up first (left). The server passes `opWins = false` for the incoming op, so already-committed history wins.

Property that must hold and be tested: for any doc and concurrent ops a, b: `apply(apply(d,[a]), transform(b,a,false)) === apply(apply(d,[b]), transform(a,b,true))`.

### Client state machine (`backend/src/ot/client.ts`)

```ts
class OTClient {
  constructor(version: number, send: (msg: { baseVersion: number; ops: Op[] }) => void)
  readonly version: number                          // number of server ops incorporated
  local(ops: Op[]): void                            // user edit, already applied to the editor
  receive(msg: { ops: Op[]; version: number }): Op[]  // remote batch (version = version AFTER the batch); returns ops to apply to the editor
  ack(version: number, count: number): Op[]         // our inflight batch was committed (version = version AFTER it, count = ops committed); returns [] or ops from buffered remote events now applicable
  hasGap(): boolean                                 // true while buffered server events cannot be applied yet
  reset(version: number): void                      // after re-join
}
```

Rules: at most one batch in flight; further local edits are composed into one pending batch and sent on ack. Every server event (remote batch or our ack) occupies the version range `(version - opCount, version]` and is applied only when its start equals `client.version`; early events are buffered, duplicates dropped. Remote ops are transformed against inflight then pending (remote wins ties); inflight and pending are transformed against the remote ops (they lose ties).

## REST (`/api/v1`), JSON, errors are `{ "error": string, "code": string }`

| Method | Path | Auth | Body | Success |
|---|---|---|---|---|
| POST | /auth/login | no | `{ username }` (2-24 chars, `[A-Za-z0-9_-]`) | 200 `{ token, user }` (creates user if new) |
| GET | /auth/me | yes | | 200 `{ user }` |
| GET | /documents | yes | | 200 `[{ id, title, createdAt, updatedAt }]` newest update first |
| POST | /documents | yes | `{ title }` (1-100 chars) | 201 document |
| GET | /documents/:id | yes | | 200 `{ id, title, content, version, createdAt, updatedAt }` |
| PATCH | /documents/:id | yes | `{ title }` only | 200 document |
| DELETE | /documents/:id | yes | | 204 |
| GET | /health (not under /api/v1) | no | | 200 `{ status: "ok", db: "up", redis: "up" }` or 503 with the failing part `"down"` |

`user` = `{ id, username, color }`. Color is picked from a fixed palette of 10 readable colors. Auth header: `Authorization: Bearer <jwt>`. Unknown id = 404 `NOT_FOUND`, bad input = 400 `VALIDATION_ERROR`, missing/invalid token = 401 `UNAUTHORIZED`. A malformed UUID id must be 404, not 500.

JWT: HS256, payload `{ sub: userId, username, color }`, expires in 7 days, secret from `JWT_SECRET` (required, at least 16 chars).

## Socket.io

Handshake: `io(url, { auth: { token } })`. Invalid or missing token: connection refused with error message `UNAUTHORIZED`. `socket.data.user = { id, username, color }`.

Room per document: `doc:<id>`. Every handler validates its payload and answers via ack callback, never throws.

Client to server:

| Event | Payload | Ack |
|---|---|---|
| `doc:join` | `{ docId }` | `{ ok: true, doc: { id, title, content, version }, users: User[] }` or `{ ok: false, error }` |
| `doc:op` | `{ docId, baseVersion, ops: Op[] }` | `{ ok: true, version, count }` (version after the batch, number of ops committed after transformation, which can differ from the number sent) or `{ ok: false, error }` |
| `doc:leave` | `{ docId }` | `{ ok: true }` |

Server to clients (room, excluding sender for `doc:op`):

| Event | Payload |
|---|---|
| `doc:op` | `{ docId, ops: Op[], version, userId }` ops already transformed, `version` is the version after the batch |
| `presence` | `{ docId, users: User[] }` full list, sent to the whole room on join, leave, disconnect |

Server algorithm for `doc:op` (one DB transaction): lock the document row (`SELECT ... FOR UPDATE`), reject if `baseVersion` is greater than current version or negative, load `document_operations` with `version > baseVersion` ordered by version, `transformOps(incoming, thoseOps, false)`, apply to content, insert one `document_operations` row per resulting op with consecutive versions, update `documents.content` and `documents.version`, commit, then emit. Row lock makes this correct across several server instances; the socket.io Redis adapter delivers room events across instances. Limits: at most 100 ops per batch, insert text at most 100000 chars, document content at most 500000 chars.

Client resync: if `hasGap()` stays true for 3 seconds, or the socket reconnects, emit `doc:join` again, take the returned doc as truth, call `reset(version)` and replace the editor text.

Presence lives in Redis: hash `presence:<docId>`, field = socket id, value = JSON user. Removed on leave and disconnect. The 6 hour key TTL is only a safety net for crashed instances and is refreshed on join, not on activity. Presence calls time out after 3 seconds and ack `{ ok: false, error: "Presence service unavailable" }`. `doc:op` is rejected with `Resync required` when the client is more than 1000 versions behind. `doc:join` joins the room and updates presence first and reads the document last, so the ack snapshot is as fresh as possible; ops broadcast before the ack arrives must be buffered by the client.

## Known limits

- Login is username-only: anyone can log in as any username, there are no passwords.
- Every logged-in user can read, edit, rename and delete every document (no ownership or permissions).
- No rate limiting.
- The JWT is only checked at the socket handshake; an established connection stays authorized until it closes.
- `document_operations` grows without compaction. A client more than 1000 versions behind is rejected with `Resync required` and must rejoin; its unsent edits are discarded.
- Document rename and deletion are not broadcast live to other clients.
- The editor is a plain textarea, so remote edits reset the browser undo stack.
- Running several instances needs sticky sessions or a websocket-only client (the frontend currently starts with long-polling).
## Rules for everyone

- No comments unless the reason is non-obvious. No dead code, no speculative abstractions, no unused dependencies.
- Never print or copy values from `backend/.env`.
- Nothing is installed outside `D:\Personal\Projects\collabnote` (no global installs).
- Do not git commit.
