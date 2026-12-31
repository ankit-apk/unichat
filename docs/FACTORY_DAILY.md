# Daily improve loop

Run once a day, or from `.github/workflows/improve.yml`.

1. `npm run lint && npm run typecheck && npm test && npm run test:invariants`
2. `npm run reliability`
3. `npm run test:ui` when Chromium is installed
4. Pick **one** skill or instruction file to edit (never a batch of prompt changes)
5. Run `npm run eval:skills` with the same tasks
6. Keep the edit only if the blind judge wins
7. If a safety invariant failed, fix that before any prompt edit

Do not change DESIGN.md from this loop. Design changes still go through DECISIONS.md.
