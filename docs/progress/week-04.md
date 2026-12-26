# Week 4 handoff · Stock register

Stores can now receive **EL-0248**, post the November receipt of **FU-092**, issue whole pieces and return unused pieces against the original issue. A fresh exercise starts both items at zero. The [pilot scenarios](../pilot-scope.md#acceptance-scenarios) A1, A2 and the Week 4 parts of A6 were exercised through the Worker on local synthetic D1. The college register remains authoritative. New spend was ₹0.

## Run locally

- Run `npm start` for persistent local data. [Migration 0004](../../migrations/0004_deliveries.sql) follows the existing ledger migration. [Setup](../../seed.sql) preserves accepted assets, posted movements and edited quantities. An untouched Week 3 placeholder lot becomes the zero-opening FU-092. An upgraded database can already contain the February receipt or completed December entries. Do not post those again.
- For a fresh rehearsal, stop the other development server and run **`npm run demo:stock`**. The [exercise script](../../scripts/stock-exercise.mjs) uses a new disposable directory under `.cache`, local D1 and the loopback server. Ctrl+C ends that session. Restart the command for a new zero opening. No developer database reset is required.
- The [README](../../README.md#stock-register) includes the walkthrough. The first local session is Store keeper. **Stock** and the inventory links work on desktop and phone.

## A1 · 30-second demo

Open [EL-0248 in Electronics](http://127.0.0.1:5173/stock?lab=electronics&stock=a-001), enter `INV-2026-041` and **Save match**. Point to zero on hand. Choose **Receive**, enter a public reason, check the delivery, condition and quantity, then review and confirm. **View register** opens this item's receipt of **1 unit** on 18 February 2026 at Bay 04 under **SR-26 / 048**. Open the asset record to see serial SN-26-0248 and its working condition. The receipt in History links back to the same register.

To test quarantine before acceptance, choose **Quarantine all** after saving the match. One quarantined and zero accepted leaves no usable unit, inventory record or active QR. **Reset example** reopens that line for a new match. It cannot undo an acceptance. Faculty in Electronics can find the accepted unit by tag or QR and see the folio. The Computer Lab identity cannot discover it. Only Stores can see the invoice and archive ID.

## A2 · Reconciliation

Open [FU-092 at Shelf A-04](http://127.0.0.1:5173/stock?lab=electronics&stock=FU-092). Match `INV-2026-092` and confirm all 30 pieces. The November date, invoice, receipt reference and archive ID are synthetic choices for this exercise. For each subsequent entry supply the register date and reference below, a reason and a synthetic evidence ID. A blank date defaults to the posting day in India and a blank reference generates one.

| Effective date | Reference | Movement | Electronics | Computer |
| --- | --- | ---: | ---: | ---: |
| 30 Nov 2026 | GR-092 | Receipt +30 | 30 | 0 |
| 1 Dec 2026 | Opening carried forward | No posting | 30 | 0 |
| 10 Dec 2026 | IS-017 | Issue −12 | 18 | 0 |
| 16 Dec 2026 | RT-034 against IS-017 | Unused return +2 | 20 | 0 |
| 17 Dec 2026 | IS-018 | Issue −8 | **12** | **0** |

The four signed movements produce an opening of 30, December issues of 20 and returns of 2. IS-017 still allows 10 unused pieces. The race consumes the last 12 only in the disposable test.

## Implementation and retry behaviour

- [Delivery checks](../../migrations/0004_deliveries.sql) record actor, time, revision and stage separately from stock. [The Worker](../../worker/stock.ts) reads active grants, limits each register to its college and lab, and checks the live session and Stores grant again during writes. The [contracts](../../shared/stock.ts) require whole base units, a reason, a reference ID for evidence and explicit receipt verification.
- The posting batch guards location, balance, version, invoice match, remaining delivery quantity, unique references and the selected issue's remaining allowance. It writes the command receipt, movement, delivery acceptance, inventory, balance and audit together. Tagged acceptance also creates the catalogue link, history and QR. Import preview reserves incoming identifiers.
- [The register](../../src/Stock.tsx), [posting form](../../src/StockForm.tsx) and [asset history](../../src/AssetRecord.tsx) carry the lab and position into register links. The review calculates the selected lot's resulting balance. If the success response is lost, use **Retry submission** in the open dialog. The same authorised actor and validated payload recover the original result. Changed payloads and stale new commands fail. Closing or reloading discards the draft.

## Checks run

| Check | Observed |
| --- | --- |
| Local D1 | Applied 0004 to the existing synthetic database. Re-seeding reported zero changes. Applied all four migrations in fresh disposable exercises. Re-seeding after the race preserved quantities and a foreign-key check found no violations. |
| `npm run test:stock` | All 9 results passed. Two sessions issued 12 concurrently against the last 12. One returned 200, one 409, and zero remained. A second lot of the same item stayed at 7. A revoked grant blocked replay. |
| [Negative and retry tests](../../tests/stock.mjs) | Wrong labs, duplicate tags and references, unverified receipts, stale delivery checks, fractional issues, an issue of 13, a return of 11 against IS-017 and cross-lot returns failed. Simultaneous retries produced one receipt. Three deliberate final-audit failures rolled back receipt, issue and return. The disposable database ended with 19 movements, 19 audits and 9 successful command receipts. |
| [HTTP smoke tests](../../tests/smoke.mjs) | All 12 development checks passed with pending and accepted stock. All 5 production-preview checks passed on loopback with demo routes disabled. |
| Headless Chrome | Both 1366 px and 320 px views passed invoice matching, quarantine/reset, acceptance, item-specific register links, the December entries, a lost-response retry, inventory refresh and overflow checks. Also checked manual and QR lookup, scoped denial and print layout. |
| Tooling | `npm run lint`, `npm run build` and `git diff --check` passed. No sample tags, scope invoice, archive ID or scope QR locator appeared in the production JavaScript check. |

## Limits and Week 5

Each pilot delivery accepts the full line or quarantines all of it. Partial delivery, formal quarantine release and corrections need college policy. Confirm the opening counts, invoice and folio formats, signatories and archive access before a trial. Phone checks used a narrow browser viewport. Physical devices, live sign-in, real data and deployment were outside this exercise.

Week 5 starts TR-038 with the accepted EL-0248 in Electronics. Provide distinct synthetic request, review, dispatch and destination roles. Keep holds separate from on-hand stock and track the unit in transit until Computer Lab confirms receipt.
