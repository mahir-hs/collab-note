# CollabNote — Roadmap

## Goal
Build a resume-worthy real-time collaborative note editor to demonstrate
WebSocket architecture, distributed systems thinking, and cloud deployment
to international employers.

## Day 1 — Core Real-Time Sync
- [x] Database schema + connection
- [x] Express server + REST API (CRUD documents)
- [x] Socket.io integration
- [x] Frontend — document list + editor UI
- [x] Real-time sync — concurrent editing converges (operational transformation)

## Day 2 — Identity + Polish + React
- [x] User presence (who is viewing/editing)
- [x] Auth (simple JWT, username only)
- [x] Migrate frontend to React
- [x] Conflict handling (server-ordered operational transformation)

## Day 3 — Production Readiness
- [x] Dockerfile (built and run locally)
- [ ] Deploy to AWS (yours)
- [x] README with architecture diagram
- [ ] Resume write-up bullet points
