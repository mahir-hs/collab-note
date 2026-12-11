# Progress

## Current Status
Feature complete. Ready for AWS deployment.

## Verified
- Backend: 189 tests (unit + integration against real Postgres and Redis)
- Frontend: 35 tests
- End-to-end run against the real server: 17/17 checks, including 3 clients typing at once and a 20-client load check
- Docker image builds and runs

## Known limits
See "Known limits" in README.md (username-only login, no per-document permissions, no rate limiting, operations table grows without compaction).

## Next
- Deploy to AWS
- Resume bullet points
