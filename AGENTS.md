# DropDine
Use Node 24.12+ and Docker Compose v2. Run `npm ci`, then `docker compose up -d` and `docker compose wait seed`. Check seed exit status before testing.
- Build with `npm run build`. Start with `npm start` and rebuild after client edits.
- Verify with `npm run lint`, `npm run typecheck`, `npm test` and `npm run test:ui` (Chrome installed, build first). Run suites sequentially.
- Format with `npx biome format --write server src tests`.
- Keep authorization in server/auth.ts and enforce resource predicates inside each module. Preserve batched reads, keyset cursors and the Redis event contract. Use disposable local services for testing.
