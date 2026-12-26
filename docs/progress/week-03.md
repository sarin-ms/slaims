# Week 3 handoff · Inventory and QR lookup

SLAIMS now browses and searches the synthetic register from the Worker. Search matches asset name, ID, tag, serial, model and location. Lab scope and condition are checked on the server before results are sorted and paged. The desktop table and mobile cards use the same results. The **Consumable lots** view shows catalogue item, lot code, location, quantity in base units and receipt date.

## Lookup and access

- A typed tag or opaque QR locator opens the same asset detail and scoped history. **EL-0248** shows the Electronics Lab receipt of 18 February 2026 at Bay 04 and folio **SR-26 / 048**. **CS-0127** shows its own Computer Lab handover at Desk 12 and reference **TR-032**. Unknown fields appear as **Unknown**.
- Store keepers can preview and print the two synthetic QR labels and view permitted archive references. Faculty and Lab in-charge can read their assigned records and register references. A valid tag or locator outside the selected and assigned labs gives the same lookup response as an unknown one. An explicitly unassigned lab returns 403.
- The app can scan using the browser's own QR detector. **Open sample scan**, a pasted local QR link and the printed tag are available when camera access is unavailable. The printed QR encodes the canonical loopback address and a locator in the URL fragment. [Browser QR detection support](https://developer.mozilla.org/en-US/docs/Web/API/BarcodeDetector)

## Changed paths and setup

- [Inventory client](../../src/Inventory.tsx), [lookup](../../src/Lookup.tsx) and [asset details and labels](../../src/AssetRecord.tsx) use shared API contracts and the existing React workspace.
- [Worker routes](../../worker/index.ts), [inventory queries](../../worker/inventory.ts) and the [capability map](../../worker/access.ts) enforce lab scope and archive-reference access.
- [Migration 0002](../../migrations/0002_inventory.sql) adds the catalogue, lots, asset history and QR labels. The foundation migration is included for fresh checkouts. [The seed](../../seed.sql) adds missing synthetic records without resetting existing values. Start with `npm start` and use [the loopback inventory](http://127.0.0.1:5173/inventory).
- [Import preview](../../scripts/inventory-import.mjs) validates synthetic tagged asset JSON rows against local D1. Use `npm run db:import-preview -- file.json` with the example in the [README](../../README.md). Duplicate IDs, case-insensitive tags and known serials produce row messages, and the preview is read-only.

## Checks run

| Check | Observed |
| --- | --- |
| D1 upgrade and fresh setup | Applied 0002 to the existing local database. Applied both migrations and the seed to a disposable fresh database. The second seed wrote zero changes. Verified nine assets, two lots, two history events, two QR labels and zero foreign-key violations. |
| Build and lint | TypeScript, the Cloudflare build and Oxlint passed. |
| Development smoke | All 12 checks passed, including stable paging, search by serial and ID, separate lots, invalid input and duplicate imports, equivalent tag and QR results, wrong-lab denial, archive-field redaction and demo-session invalidation. |
| Production preview | Five smoke checks passed on loopback. The demo session routes were absent and protected endpoints rejected anonymous requests. The built JavaScript contained neither sample tag, the archive identifier nor the QR locators. |
| Browser | Headless Chrome exercised desktop paging, both QR previews and deep links, the printable label, 320 px mobile lots, manual lookup after camera fallback, both asset histories and wrong-lab denial. Both rendered QR codes decoded to loopback lookup links and Chrome generated a print PDF. |

## Best 30-second demo

As **Store keeper**, open **Find by tag or QR**, enter `EL-0248` and point to its receipt. Use **Preview label → Open sample scan** to return to the same history. Switch to **Faculty** and enter `CS-0127` to show the scoped response. Switch to **Lab in-charge** and enter `CS-0127` to show its own handover.

## Known gaps and Week 4 inputs

- The label is a loopback sample. Physical phones, camera hardware and printers still need a pilot check. Hosted services, institutional sign-in and real data remain disabled. New spend was ₹0.
- Week 4 needs the reconciled opening quantities, receipt and issue rules, role assignments, and approved evidence-reference fields. Use the synthetic EL-0248 receipt and the fuse opening lot until those inputs arrive. The proposed TR-038 transfer is a later workflow and does not change Week 3 custody.
