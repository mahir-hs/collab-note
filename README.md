# CollabNote

A real-time collaborative plain-text editor. Several users can edit the same document at once and see each other's changes and presence live. The server decides the order of edits (operational transformation); clients edit optimistically and rebase against that order.

**[Try the live demo](https://mahir-hs.github.io/collab-note/)**: two editors running this repo's sync engine in your browser, with a simulated server and network.

## Architecture

```mermaid
flowchart LR
  B1[Browser: React + OTClient] <-->|REST + socket.io| S1[Express + socket.io]
  B2[Browser: React + OTClient] <-->|REST + socket.io| S2[Express + socket.io]
  S1 --> PG[(PostgreSQL: users, documents, document_operations)]
  S2 --> PG
  S1 <--> R[(Redis: presence + socket.io adapter)]
  S2 <--> R
```

One instance is enough; the second instance in the diagram is what the Redis adapter and the row lock make possible.

## How it works

- Every document has a `version`, the number of ops committed so far. Each committed op is stored in `document_operations` with a unique, consecutive version.
- A client sends `{ baseVersion, ops }`. In one DB transaction the server locks the document row (`SELECT ... FOR UPDATE`), loads the ops committed after `baseVersion`, transforms the incoming ops over them, applies the result, stores it and bumps the version. The sender gets an ack with the new version; the rest of the room gets the transformed ops.
- The client (`OTClient`, in `backend/src/ot/client.ts`, shared with the frontend through the `@ot` alias) keeps at most one batch in flight, composes further local edits into one pending batch, and transforms incoming remote ops against both. Out-of-order server events are buffered; if a gap lasts 3 seconds, or the socket reconnects, the client re-joins and replaces its text with the server's.
- Presence (who has the document open) is a Redis hash per document, broadcast to the room on join, leave and disconnect.

Details, payloads and rules: [ARCHITECTURE.md](ARCHITECTURE.md).

## Quick start

Requirements: Node.js 22, PostgreSQL, Docker (for Redis).

```bash
docker compose up -d                       # Redis on 6379
cp backend/.env.example backend/.env       # fill in DATABASE_URL, JWT_SECRET, ...
cd backend && npm install && npx prisma migrate deploy
cd ../frontend && npm install
```

Development (two terminals):

```bash
cd backend  && npm run dev     # API + websocket on PORT (default 3000)
cd frontend && npm run dev     # Vite dev server, proxies /api, /health, /socket.io to localhost:3000
```

Production (one port):

```bash
cd frontend && npm run build   # writes frontend/dist
cd ../backend && npm run build && npm start
```

The backend serves `../frontend/dist` relative to its working directory, so start it from `backend/`. If that folder does not exist, only the API runs.

A multi-stage `Dockerfile` at the repo root builds both and runs `node dist/server.js` from `/app/backend` (frontend at `/app/frontend/dist`). It does not run migrations: run `npx prisma migrate deploy` once against the database (for example `docker run --rm --env-file ... <image> npx prisma migrate deploy`). Inside a container, `DATABASE_URL` and `REDIS_HOST` must point at hosts reachable from the container, not `localhost`.

## Environment variables (`backend/.env`)

| Key | Required | Notes |
|---|---|---|
| `NODE_ENV` | no | `development` (default), `production` or `test` |
| `PORT` | no | Default 3000 |
| `DATABASE_URL` | yes | PostgreSQL connection string |
| `TEST_DATABASE_URL` | for tests | Database used when `NODE_ENV=test`; it replaces `DATABASE_URL` |
| `REDIS_HOST` | yes | |
| `REDIS_PORT` | yes | |
| `JWT_SECRET` | yes | At least 16 characters |
| `CORS_ORIGIN` | no | Comma-separated allowed origins. Empty: any origin in non-production, none in production (same-origin only) |

## Testing

```bash
cd backend
npm test                  # everything
npm run test:unit         # OT logic, no services needed
npm run test:integration  # REST + socket tests

cd frontend && npm test
```

Integration tests use a real PostgreSQL database named `collabnote_test` (set `TEST_DATABASE_URL` in `backend/.env`; the database must exist, migrations are applied by the test setup) and the running Redis. Frontend tests run in jsdom and need no services.

## Project page

`site/` is the GitHub Pages site. It imports the OT code from `backend/src/ot`, so the demo always runs the current engine. `npm run build:site` in `frontend/` builds it, and `.github/workflows/pages.yml` deploys it on push to `main`.

## API

REST under `/api/v1` (auth, documents), `GET /health`, and socket.io events `doc:join`, `doc:op`, `doc:leave`, `presence`. Full tables are in [ARCHITECTURE.md](ARCHITECTURE.md).

## Scaling notes

- Server instances hold no document state; ordering is enforced by the row lock in Postgres, and the socket.io Redis adapter carries room events between instances. The integration tests run two instances in one process against the same database and Redis and check that clients on different instances converge; it has not been tried behind a real load balancer.
- The frontend uses socket.io's default transports (HTTP long-polling first, then upgrade), so a load balancer needs sticky sessions. Alternatively configure the client with `transports: ["websocket"]`.
- `document_operations` is never pruned or compacted: it grows with every edit, and each `doc:op` reads the rows after the client's `baseVersion`.
- Presence entries are removed on leave and disconnect. If an instance dies without cleaning up, its entries stay until the per-document Redis key expires (6 hours, refreshed on each join only).

## Known limits

- Login is username-only and issues a 7-day JWT: anyone can log in as any username, there are no passwords. Fine for demos, not for real users.
- Every logged-in user can read, edit, rename and delete every document (no ownership or permissions).
- No rate limiting.
- The JWT is only checked at the socket handshake; an established connection stays authorized until it closes.
- `document_operations` grows without compaction. A client more than 1000 versions behind is rejected with `Resync required` and must rejoin; its unsent edits are discarded.
- Document rename and deletion are not broadcast live to other clients.
- The editor is a plain textarea, so remote edits reset the browser undo stack.
- If a resync or a rejected edit reverts unsent local changes, the editor shows a notice; the changes themselves are not recovered.