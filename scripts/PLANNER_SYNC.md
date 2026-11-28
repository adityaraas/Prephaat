# Planner and Today sync

Planner settings, study/revision blocks and the four Today tasks are stored in
PostgreSQL under the signed-in account. Existing accounts are migrated by the
idempotent startup schema in `schema.ts`; no account roles change.

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/api/planner` | Settings, active blocks and checklist history |
| GET | `/api/planner/blocks` | List own active blocks |
| GET | `/api/planner/blocks/:id` | Read one own block |
| POST | `/api/planner/blocks` | Create a block |
| PATCH / PUT | `/api/planner/blocks/:id` | Update a block |
| DELETE | `/api/planner/blocks/:id` | Delete a block |
| PUT | `/api/planner/blocks/:id/complete` | Set completion explicitly |
| PATCH / PUT | `/api/planner/settings` | Update exam date/daily hours |
| PUT | `/api/planner/checklist` | Set one task's completion for a date |
| POST | `/api/planner/migrate` | One-time browser import |

All routes require a valid session. The account comes from that session, never
from submitted data. The client also sends `X-Planner-Account`; a changed login
cannot accidentally send another account's queued data to the current account.

Mutations use `{operationId, data}`. The operation ID is generated once and kept
with a queued mutation. Per-account transaction locks and operation receipts
make retries safe, including when the server committed but the response was lost.
Deletes retain a tombstone so old imports cannot resurrect a deleted block.

`public/planner-store.js` is shared by Planner, Today and the standalone Today
preview. PostgreSQL is authoritative. IndexedDB keeps an account-scoped offline
snapshot and durable pending mutations. Browser locks and BroadcastChannel
coordinate tabs. Network errors remain visible; retries run automatically and
on reconnect/focus. Rejected changes stay queued until retried or explicitly
discarded. A browser that cannot persist its queue reports an error rather than
pretending a change was saved.

On first use for an account on a browser, existing `crack-ias-planner-<id>-v1`
and `crack-ias-today-<id>-<date>` keys are captured into a durable import operation.
The server imports them transactionally once per browser/account. Existing
server settings, task decisions and block IDs take precedence. Legacy keys are
removed only after acknowledgement; malformed entries retain their old backup
and a visible warning. Normal planner/checklist reads and writes no longer use
localStorage. Unrelated lesson progress and the Preparation Desk revision queue
remain outside this migration.

Dates and start times retain their existing calendar-date/local-time meaning.
Completion of a block linked to a Today task stays synchronized with that task
on the block's date. Editing different fields is merged; edits to the same field
use the last accepted server operation. Deleted-block conflicts remain visible.

Verification: `node --import tsx scripts/check-planner-api.ts` tests against a
running local server with two temporary accounts. It leaves fixtures in `tmp`
for browser checks; run the same command with `--cleanup` afterward. Browser
checks covered two separate devices, legacy import, offline edits across reload,
reconnection without duplicate blocks, drag-and-drop, Today completion, deletion
and account isolation. Type-check with `node node_modules/typescript/bin/tsc --noEmit`.
