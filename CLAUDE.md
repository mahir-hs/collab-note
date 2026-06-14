# CollabNote

Real-time collaborative note editor. Multiple users can edit the same document simultaneously and see changes live.

## Stack
- **Backend** — Node.js, Express, Socket.io
- **Database** — PostgreSQL (native, port 5432)
- **Cache / Presence** — Redis (Docker, port 6379)
- **Frontend** — Vanilla JS (Day 1) -> React (Day 2)

## Project Structure
- `backend/` — Node.js API + WebSocket server
- `frontend/` — Static HTML/CSS/JS client
- `docker-compose.yml` — Redis only

## Local Setup
1. Start Redis: `docker compose up -d`
2. Copy `backend/.env.example` to `backend/.env` and fill values
3. Run migrations: `node backend/migrate.js`
4. Start server: `node backend/index.js`

## Rules
- Always show code before writing or running anything — wait for approval
- No comments unless the WHY is non-obvious
- No over-engineering — build only what is needed

## Learning Philosophy
This project is a learning journey, not just a build. Before writing any code:
- Explain the concept behind what we are about to build
- Explain why we are making each technical decision
- Explain what would happen if we did it differently
- Connect concepts to real-world usage (how companies use this at scale)
- After each major milestone, summarize what was learned
