# SLAIMS

Run a synthetic two-lab inventory workspace on your own machine. The mobile and desktop layouts share one React app and one same-origin Worker API. This Week 4 build is for local evaluation. The college's existing register remains authoritative.

## Start locally

Use Node.js 22.19+ with npm. The project was tested with Node 26.13 and npm 11.20. From the repository root run

```sh
npm ci
npm start
```

Open [the inventory](http://127.0.0.1:5173/inventory). The first local visit opens a synthetic Store keeper session. Use **Local demo** in the header to change roles. Stop with Ctrl+C. No Cloudflare account, remote database, API keys or paid resources are needed. After installing the locked dependencies, all app assets, fonts, sample data and API requests are local.

| Command              | Purpose                                                                           |
| -------------------- | --------------------------------------------------------------------------------- |
| `npm start`          | Apply pending migrations, seed missing sample rows and run the local server       |
| `npm run demo:stock` | Rehearse Week 4 from zero on a disposable local D1 database instead of the persistent server |
| `npm run setup`      | Run both database steps without starting the server                               |
| `npm run db:migrate` | Apply new numbered SQL files in order to local D1                                 |
| `npm run db:seed`    | Insert missing synthetic rows without resetting edits or revocations              |
| `npm run db:import-preview -- file.json` | Validate synthetic tagged asset rows against local D1 without writing them |
| `npm run dev`        | Run the server against an already prepared database                               |
| `npm run lint`       | Check the app, Worker, scripts and tests with Oxlint                              |
| `npm run test:stock` | Run posting, concurrency and rollback checks in a disposable local D1 instance    |
| `npm run build`      | Type-check and build the production Worker and Static Assets                      |
| `npm run preview`    | Serve the latest production build on loopback port 4173 with demo access disabled |

If a fresh checkout shows a database error, stop the server, run `npm run setup` and restart. Use the exact loopback URL. If a port is occupied, stop the previous instance before restarting.

## 30-second walkthrough

1. Start as **Store keeper**. On a fresh database, [accept the oscilloscope](#stock-register) first. Choose **Find by tag or QR**, enter `EL-0248` and open its February receipt in History. Choose **Preview label → Open sample scan** to resolve the same record. **Print QR label** opens the print dialog.
2. Switch to **Faculty** and run the same lookup. The register folio is visible. Archive references and label controls are restricted. Enter `CS-0127` or open [its direct link](http://127.0.0.1:5173/inventory/computer/a-006) to check the access boundary.
3. Switch to **Lab in-charge** and look up `CS-0127` to see its Computer Lab handover. Use **Consumable lots** to see quantities by lot and location.

The two QR samples use the documented loopback address. Use **Open sample scan** on that machine, paste its link, or scan with a browser that supports on-device QR detection. If the browser or camera is unavailable, enter the tag printed on the label. A scan from another device requires an app running on that device's loopback address.

## Stock register

Open [Stock](http://127.0.0.1:5173/stock) or follow **Stock register** from an asset record. Select a lot from **Consumable lots** to see its running balance. Stores can post verified receipts, issues and returns. Faculty and Lab in-charge can read the register within their lab. Only Stores can see evidence IDs or pending deliveries.

For a fresh exercise, stop the development server and run `npm run demo:stock`. The command uses a separate temporary D1 directory on loopback. Ctrl+C ends the exercise. Normal `npm start` keeps existing receipts and balances, including any completed Week 3 or Week 4 examples.

1. Open [EL-0248](http://127.0.0.1:5173/stock?lab=electronics&stock=a-001). Enter `INV-2026-041` and choose **Save match**. On hand stays zero. Try **Quarantine all**, then **Reset example** and match again. Choose **Receive**, enter a public reason, verify the single accepted unit, review and confirm. **View register** opens the 18 February 2026 receipt at Bay 04 under `SR-26 / 048`. The asset, serial, history and QR are now available.
2. Open [FU-092](http://127.0.0.1:5173/stock?lab=electronics&stock=FU-092). Match the synthetic invoice `INV-2026-092` and confirm the verified receipt of 30 pieces on 30 November. The same movement supplies the 1 December opening at Shelf A-04.
3. Use **Issue** and **Return** for the rows below. Enter a public reason and a synthetic evidence ID such as `LAB/26/104`. For an unused return, select the original issue. The preview uses only the selected lot and the return limit accounts for earlier returns.

| December 2026 | Register reference | Entry | On hand |
| --- | --- | --- | ---: |
| 10 Dec | IS-017 | Issue 12 | 18 |
| 16 Dec | RT-034 | Return 2 against IS-017 | 20 |
| 17 Dec | IS-018 | Issue 8 | 12 |

If the response is lost, use **Retry submission** in the open dialog. The Worker checks the same command ID, actor, lab and validated payload. A stale version requires another review. Posted movements are append-only. Correction rules await college approval.

Migration 0003 adds the ledger and posting guards. Migration 0004 tracks the delivery and its checks separately from on-hand stock. Only the untouched 24-piece Week 3 fuse placeholder is replaced by the zero-opening exercise. An edited legacy lot retains its existing count as its opening.

## Repository and data

| Path                                                                              | Responsibility                                                                                        |
| --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| [src/](src/)                                                                      | TanStack Router routes, Query session and inventory cache, Table rows, dialogs and responsive layouts |
| [worker/](worker/)                                                                | Hono endpoints, demo sessions and per-request grant checks                                            |
| [shared/contracts.ts](shared/contracts.ts)                                        | TypeScript response types and Zod schemas for identifiers and demo input                              |
| [cloudflare.config.ts](cloudflare.config.ts) and [vite.config.ts](vite.config.ts) | Worker entry, local D1 binding, Static Assets SPA fallback and Worker-first API paths                 |
| [migrations/](migrations/)                                                      | Foundation, inventory catalogue, lots, history, QR labels and stock ledger                            |
| [seed.sql](seed.sql) and [scripts/database.mjs](scripts/database.mjs)             | Synthetic fixtures and local-only Cloudflare CLI commands                                             |
| [public/](public/)                                                                | Logo and equipment SVGs derived from the supplied designs and [art.js](design/art.js)                 |
| [tests/smoke.mjs](tests/smoke.mjs)                                                | Direct HTTP checks for development and production preview                                             |
| [tests/stock.mjs](tests/stock.mjs)                                                | Isolated D1 posting, replay, concurrency, permissions and rollback tests                               |
| [Pilot scope](docs/pilot-scope.md) and [weekly handoffs](docs/progress/)          | Pending policy and acceptance examples                                                                |

A college owns departments, labs and their locations. Composite foreign keys keep locations and assets in the same lab and college. Each asset has a unique college tag, optional serial, model, condition and location. Users have an issuer and stable subject. Lab grants carry a role, start, expiry and optional revocation time. Sessions hold a token hash, user ID and expiry. Time values are Unix seconds.

The fresh seed provides Demo College, two departments, two labs, ten locations, eight registered assets, two pending deliveries, two consumable lots, three users and four current grants. A tagged asset is one individually tracked unit. Each lot has its own code, catalogue item and quantity in base units. Two extra grants exercise expiry and revocation. Unknown serials and dates stay null. Demo archive identifiers are sample text and contain no documents.

To preview an asset import, run setup and pass a JSON array of synthetic rows to `npm run db:import-preview -- file.json`. Use existing lab and location IDs, as in this example.

```json
[
  {
    "id": "preview-1",
    "labId": "electronics",
    "locationId": "bay-04",
    "tag": "EL-9001",
    "name": "Synthetic oscilloscope",
    "model": "Demo model",
    "kind": "scope",
    "condition": "working",
    "serialNumber": null,
    "purchasedOn": null
  }
]
```

The preview reports duplicate tags, asset IDs and known serials against the file and the synthetic database. It also flags invalid values and locations outside the row's lab.

The setup follows the [Cloudflare React and Vite guide](https://developers.cloudflare.com/workers/framework-guides/web-apps/react/) and uses the project-local `cf` CLI. The v4-shaped placeholder in the config identifies the simulator only. The [D1 migration command](https://developers.cloudflare.com/d1/reference/migrations/) and seed script always pass `--local`. Development state lives in ignored `.cloudflare/state/`. Add a new numbered migration for each schema change. Leave applied migrations intact.

## API and access

| Request                                | Access                                                                                              |
| -------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `GET /api/health`                      | Public readiness and local demo availability                                                        |
| `POST /api/demo/session`               | Local only. Same-origin JSON with exactly one persona field, using `stores`, `faculty` or `labLead` |
| `DELETE /api/demo/session`             | Local only. Same-origin sign-out invalidates the cookie and server session                          |
| `GET /api/session`                     | Authenticated user, college and active lab capabilities                                             |
| `GET /api/inventory`                   | Paged search over granted labs, with optional `lab`, `q`, `type`, `condition`, `sort` and `page` |
| `GET /api/labs/:labId/inventory`       | Inventory grant for that lab and college                                                            |
| `GET /api/labs/:labId/assets/:assetId` | Current asset and permitted history within the granted lab                                            |
| `POST /api/lookup`                    | Same-origin JSON with `kind` (`tag` or `qr`), `value` and optional `labId`                              |
| `GET /api/labs/:labId/labels/:assetId` | Store keeper label grant and matching asset, lab and college                                        |
| `GET /api/labs/:labId/stock`          | Assigned lab register, reconciled balances, signed movements and role-filtered history                |
| `POST /api/labs/:labId/stock`         | Store keeper only. Same-origin JSON validated by [the posting schema](shared/stock.ts)              |

The Worker maps local choices to fixed synthetic subjects. It issues a one-hour HttpOnly, SameSite=Strict cookie scoped to `/api` and replaces the old server session on switch. It checks active identity and grants on every protected request. Search, counts and paging run against the resulting college and lab scope. Tag and QR lookup use the same record reader. An unknown locator and one outside the caller's scope produce the same response. Store keepers can view archive references and preview labels in their assigned labs. The [12-role capability map](worker/access.ts) leaves later actions ungranted.

The demo requires a development server build, loopback hostname and a marked synthetic college with no real college present. Production builds exclude the picker and demo routes and deny protected access. Do not expose the developer server, simulator or debug tools to the network.

**Institutional sign-in is pending.** In [requireSession](worker/index.ts), add a separate session resolver after IT approves the issuer, client registration, redirect, scopes and session policy. Validate the provider response and resolve the verified issuer and stable subject to a provisioned active user. Issue a separate secure session, reuse server-side grant checks and support revocation. Keep demo identities out of this flow. No secrets belong in source or browser variables. Hosting, live sign-in and real data each require explicit approval.

## Verify

With `npm start` running, use a second terminal for `npm test`. Run `npm run test:stock`, `npm run lint` and `npm run build`. The isolated posting suite deliberately fails three audit writes to verify rollback. Start `npm run preview` and test its locked configuration from another PowerShell terminal.

```powershell
$env:HOSTED = '1'
npm test
Remove-Item Env:HOSTED
```

On POSIX shells use `HOSTED=1 npm test`. Both suites target loopback only. The production preview should show **Sign-in unavailable**.
