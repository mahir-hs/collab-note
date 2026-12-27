# CollabNote

Real-time collaborative note editor. Multiple users can edit the same document simultaneously and see changes live.

## Stack
- **Backend** — Node.js, Express, Socket.io
- **Database** — PostgreSQL (native, port 5432)
- **Cache / Presence** — Redis (Docker, port 6379)
- **Frontend** — React + TypeScript + Vite
- **Sync** — operational transformation, server-ordered (see `ARCHITECTURE.md`)

## Project Structure
- `backend/` — Node.js API + WebSocket server (TypeScript, Prisma); `backend/src/ot` is shared with the frontend
- `frontend/` — React client
- `site/` — GitHub Pages site with a live demo; built with `npm run build:site` in `frontend/`
- `docker-compose.yml` — Redis only
- `Dockerfile` — production image (serves API and built frontend)

## Local Setup
1. Start Redis: `docker compose up -d`
2. Copy `backend/.env.example` to `backend/.env` and fill values
3. Run migrations: `cd backend && npx prisma migrate deploy`
4. Start server: `npm run dev` in `backend/`, and `npm run dev` in `frontend/`
5. Tests: `npm test` in `backend/` and `frontend/`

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
