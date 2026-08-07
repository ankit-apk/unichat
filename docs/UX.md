# UniChat UX — mode spine

**Status:** Implemented (product spine)  
**Related:** [STRATEGY.md](STRATEGY.md), [AGENTS.md](../AGENTS.md)

## User journey

```
Ask → Plan → Approve → Tickets → Execute (per ticket) → Apply
         ↘ optional Workflow recipes
```

| Mode | Intent | Files | Second harness | Tickets |
|------|--------|-------|----------------|--------|
| **Ask** | Understand | RO | Optional answer review | Suggest only (`propose_only`) |
| **Plan** | Propose work | RO | Default plan review | Full draft rewrite |
| **Tickets** | Edit board | RO | Optional | Board edit ops |
| **Execute** | Implement one ticket | RW isolation | Concrete review (default) | Active ticket status |
| **Workflow** | Custom cast | Per step | Per step | Shared board + gates |

Legacy: `change` / `implement` / `full` / `fast` → **Execute**.

## Approve gate

After Plan, board is `approvalStatus: draft` until the human:

- **Approve plan** → `approved` (clean Execute path)
- **Request changes** → iterate in Plan
- Execute may still run (with soft warn) or create **ad-hoc** single ticket (auto-approved)

## Ticket bus

Every run gets the board in the prompt. Agents may return:

```json
{
  "ticket_ops": [
    { "op": "upsert", "ticket": { "id": "t1", "title": "...", "status": "queued" } },
    { "op": "set_status", "id": "t1", "status": "review", "activity": "..." }
  ],
  "tickets": []
}
```

Ops are applied **deterministically** under mode policy (`src/orchestrator/ticket_ops.ts`).

## Apply

Nothing lands on the live project until **Apply**. Execute ends in isolation → gates → Ready to apply → journaled apply → ticket `done`.
