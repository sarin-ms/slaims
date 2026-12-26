import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { stockExercise } from "../scripts/stock-exercise.mjs";

test("pilot stock posting on isolated local D1", async (t) => {
  const exercise = stockExercise();
  t.after(exercise.dispose);
  exercise.setup();
  const { sql } = exercise;
  sql(`
    INSERT INTO consumable_lots VALUES ('demo', 'FU-093', 'electronics', 'bay-08', 'FUSE-GLASS', 7, NULL);
    INSERT INTO stock_balances VALUES ('demo', 'FU-093', 'electronics', 'bay-08', 'FUSE-GLASS', 'FU-093', NULL, 7, 1);
    INSERT INTO stock_movements (college_id, lab_id, location_id, stock_id, version, reference,
        operation, delta, unit, actor_id, reason, evidence)
    VALUES ('demo','electronics','bay-08','FU-093',1,'OP-093','opening',7,'pieces','storekeeper','Other lot','TEST/093');
    INSERT INTO stock_audit (college_id, reference, actor_id, before_quantity, after_quantity)
    VALUES ('demo','OP-093','storekeeper',0,7);
    INSERT INTO stock_balances VALUES ('demo','duplicate','electronics','bay-02','DMM-117',NULL,NULL,0,0);
    INSERT INTO incoming_assets (college_id, stock_id, tag, kind, model)
    VALUES ('demo','duplicate','el-0164','meter','Fluke 117');
    CREATE TRIGGER fail_test_audit BEFORE INSERT ON stock_audit
    WHEN EXISTS (SELECT 1 FROM stock_movements WHERE reference = NEW.reference AND reason = 'Injected failure')
    BEGIN SELECT RAISE(ABORT, 'Injected audit failure'); END;
    CREATE TRIGGER revoke_after_race AFTER INSERT ON sessions
    WHEN NEW.user_id = 'storekeeper' AND EXISTS (
      SELECT 1 FROM stock_balances WHERE id = 'FU-092' AND on_hand = 0 AND version > 0
    )
    BEGIN UPDATE role_grants SET revoked_at = unixepoch() WHERE id = 'stores-el'; END;
  `);
  const origin = await exercise.start(5184);
  assert.equal(new URL(origin).hostname, "127.0.0.1");
  async function api(path, cookie, body) {
    const response = await fetch(origin + "/api" + path, {
      redirect: "error",
      method: body ? "POST" : "GET",
      headers: {
        origin,
        "content-type": "application/json",
        ...(cookie && { cookie }),
      },
      body: JSON.stringify(body),
    });
    return {
      status: response.status,
      data: await response.json(),
      headers: response.headers,
    };
  }
  async function login(persona) {
    const response = await api("/demo/session", null, { persona });
    assert.equal(response.status, 200);
    return response.headers.get("set-cookie").split(";")[0];
  }
  const stores = await login("stores");
  const faculty = await login("faculty");
  const lead = await login("labLead");
  const path = (lab) => `/labs/${lab}/stock`;
  const read = async (lab, cookie = stores) => {
    const response = await api(path(lab), cookie);
    assert.equal(response.status, 200);
    return response.data.positions;
  };
  const position = async (lab, id) =>
    (await read(lab)).find((p) => p.id === id);
  const make = (item, operation, quantity, extra) => ({
    stockId: item.id,
    locationId: item.locationId,
    version: item.version,
    unit: item.unit,
    commandId: randomUUID(),
    operation,
    quantity,
    reason: "Practical class",
    evidence: "TEST/" + randomUUID(),
    ...(operation === "receipt" && { verified: true }),
    ...extra,
  });
  async function post(lab, command, expected = 200, cookie = stores) {
    const { status, data } = await api(path(lab), cookie, command);
    assert.equal(status, expected, JSON.stringify(data));
    return data;
  }
  const el = "electronics";
  const cs = "computer";
  const connectors = await position(cs, "RJ45-DEMO-01");
  const other = await position(el, "FU-093");
  const check = (item, state) => ({
    operation: "check",
    stockId: item.id,
    locationId: item.locationId,
    revision: item.delivery.revision,
    invoice: item.delivery.invoice,
    state,
  });
  const receive = (item) =>
    make(item, "receipt", item.delivery.quantity, {
      delivery: {
        invoice: item.delivery.invoice,
        revision: item.delivery.revision,
        quarantined: 0,
      },
      evidence: item.delivery.archive,
      reason: "Verified at delivery",
    });
  await t.test(
    "A1 · matching and quarantine post nothing, and old reviews expire",
    async () => {
      const scope = await position(el, "a-001");
      assert.equal(scope.code, "EL-0248");
      assert.equal(scope.delivery.invoice, "INV-2026-041");
      assert.equal(scope.balance, 0);
      assert.equal((await position(el, "FU-092")).balance, 0);
      await post(el, make(scope, "receipt", 1), 409);
      await post(el, check(scope, "matched"), 403, faculty);
      await post(cs, check(scope, "matched"), 409);
      await post(el, { ...check(scope, "matched"), invoice: "INV-000" }, 409);
      await post(el, check(scope, "matched"));
      const matched = await position(el, scope.id);
      assert.equal(matched.delivery.state, "matched");
      assert.deepEqual(matched.history, []);
      const stale = receive(matched);
      await post(el, { ...stale, verified: false }, 422);
      await post(el, { ...stale, quantity: 2 }, 409);
      await post(el, { ...stale, evidence: "OTHER" }, 409);
      await post(
        el,
        { ...stale, delivery: { ...stale.delivery, quarantined: 1 } },
        422,
      );
      await post(el, check(matched, "quarantined"));
      const held = await position(el, scope.id);
      assert.equal(held.delivery.state, "quarantined");
      await post(el, receive(held), 409);
      assert.equal(held.balance, 0);
      assert.equal(
        (await api("/lookup", faculty, { kind: "tag", value: scope.code }))
          .status,
        404,
      );
      assert.equal((await api("/inventory?q=EL-0248", stores)).data.total, 0);
      assert.equal(
        (await api("/labs/electronics/labels/a-001", stores)).status,
        404,
      );
      assert.doesNotMatch(
        JSON.stringify(await read(el, faculty)),
        /EL-0248|INV-|LAB\/26|"delivery":/,
      );
      await post(el, check(held, "pending"));
      await post(el, check(await position(el, scope.id), "matched"));
      await post(el, stale, 409);
      const duplicate = await position(el, "duplicate");
      await post(el, make(duplicate, "receipt", 1), 409);
      assert.deepEqual(await position(el, duplicate.id), duplicate);
    },
  );

  await t.test(
    "A1/A6 · audit failure rolls back acceptance, concurrent retries create one tag and QR",
    async () => {
      const scope = await position(el, "a-001");
      const command = receive(scope);
      await post(el, { ...command, reason: "Injected failure" }, 503);
      assert.deepEqual(await position(el, scope.id), scope);
      assert.equal(
        (await api("/labs/electronics/assets/a-001", stores)).status,
        404,
      );
      const [accepted, replay] = await Promise.all([
        post(el, command),
        post(el, command),
      ]);
      assert.deepEqual(accepted, replay);
      assert.equal(accepted.reference, "SR-26 / 048");
      await post(el, { ...command, reason: "Changed" }, 409);
      const asset = await position(el, scope.id);
      assert.equal(asset.kind, "asset");
      assert.equal(asset.delivery.state, "accepted");
      await post(el, receive(asset), 409);
      await post(el, make(asset, "receipt", 1), 409);
      const label = await api("/labs/electronics/labels/a-001", stores);
      const tag = { kind: "tag", value: asset.code };
      const qr = { kind: "qr", value: label.data.qr.locator };
      const details = (await api("/lookup", faculty, tag)).data;
      assert.equal(details.asset.serialNumber, "SN-26-0248");
      assert.equal(details.asset.condition, "working");
      assert.deepEqual(
        details.history.map((row) => [row.registerReference, row.occurredOn]),
        [[accepted.reference, "2026-02-18"]],
      );
      assert.deepEqual((await api("/lookup", faculty, qr)).data, details);
      assert.doesNotMatch(
        JSON.stringify(details),
        /INV-|LAB\/26|archiveReference/,
      );
      assert.doesNotMatch(
        JSON.stringify(await read(el, faculty)),
        /INV-|LAB\/26|"delivery":/,
      );
      for (const input of [tag, qr])
        assert.equal((await api("/lookup", lead, input)).status, 404);
      assert.equal((await api("/inventory?q=EL-0248", lead)).data.total, 0);
      assert.equal(
        (await api("/labs/electronics/assets/a-001", lead)).status,
        403,
      );
    },
  );

  await t.test(
    "A2 · post November receipt, December practicals and linked unused return",
    async () => {
      const lot = () => position(el, "FU-092");
      await post(el, check(await lot(), "matched"));
      const delivery = receive(await lot());
      await post(el, { ...delivery, quantity: 31 }, 409);
      assert.equal((await post(el, delivery)).balance, 30);
      await post(el, receive(await lot()), 409);
      const issue = make(await lot(), "issue", 12, {
        reference: "IS-017",
        effectiveOn: "2026-12-10",
      });
      const issued = await post(el, issue);
      assert.equal(issued.balance, 18);
      await post(
        el,
        make(await lot(), "issue", 1, { reference: "IS-017" }),
        409,
      );
      const unused = make(await lot(), "return", 2, {
        reference: "RT-034",
        effectiveOn: "2026-12-16",
        issueReference: issued.reference,
      });
      await post(el, { ...unused, effectiveOn: "2026-12-09" }, 409);
      await post(el, { ...unused, reason: "Injected failure" }, 503);
      const returned = await post(el, unused);
      assert.equal(returned.balance, 20);
      const second = make(await lot(), "issue", 8, {
        reference: "IS-018",
        effectiveOn: "2026-12-17",
      });
      assert.equal((await post(el, second)).balance, 12);
      assert.deepEqual(await post(el, issue), issued);
      assert.deepEqual(await post(el, unused), returned);
      await post(el, { ...unused, quantity: 1 }, 409);
      await post(el, { ...issue, commandId: randomUUID() }, 409);
      assert.equal((await lot()).registerFrom, "2026-12-01");
      assert.deepEqual(
        (await lot()).history.map((row) => [row.reference, row.effectiveOn]),
        [
          ["GR-092", "2026-11-30"],
          ["IS-017", "2026-12-10"],
          ["RT-034", "2026-12-16"],
          ["IS-018", "2026-12-17"],
        ],
      );
      await post(
        el,
        make(other, "return", 1, { issueReference: issued.reference }),
        409,
      );
      assert.deepEqual(await position(el, other.id), other);
    },
  );
  const fuses = await position(el, "FU-092");
  await t.test(
    "opening, receipt, linked return and closing quantities reconcile in both labs",
    async () => {
      assert.deepEqual(
        fuses.history.map((row) => [row.delta, row.balance]),
        [
          [30, 30],
          [-12, 18],
          [2, 20],
          [-8, 12],
        ],
      );
      assert.equal(connectors.balance, 40);
      const scope = await position(el, "a-001");
      assert.deepEqual(
        scope.history.map((row) => [row.operation, row.reference, row.balance]),
        [["receipt", "SR-26 / 048", 1]],
      );
      assert.equal(scope.history[0].evidence, "LAB/26/0048");
      assert.equal(scope.history[0].actor, "Joseph Mathew");
      assert.equal(scope.history[0].location, "Bay 04");
      assert.equal(
        (await read(cs)).some((row) => row.id === fuses.id),
        false,
      );
      for (const lab of [cs, el]) {
        for (const item of await read(lab)) {
          assert.ok(item.reconciled);
          assert.equal(
            item.balance,
            item.history.reduce((sum, row) => sum + row.delta, 0),
          );
        }
      }
    },
  );
  await t.test(
    "scope, actor, verification, evidence and whole units are enforced",
    async () => {
      for (const [cookie, home, away] of [
        [faculty, el, cs],
        [lead, cs, el],
      ]) {
        assert.equal((await api(path(away), cookie)).status, 403);
        assert.doesNotMatch(
          JSON.stringify(await read(home, cookie)),
          /evidence|LAB\/26|"delivery":|"kind":"incoming"/,
        );
        await post(home, make(fuses, "issue", 1), 403, cookie);
        await post(away, make(fuses, "issue", 1), 403, cookie);
      }
      await post(cs, make(fuses, "issue", 1), 404);
      await post(el, make(fuses, "issue", 1, { actor: "storekeeper" }), 422);
      await post(el, make(fuses, "receipt", 1, { verified: false }), 422);
      await post(
        el,
        make(fuses, "receipt", 1, { evidence: "https://example.invalid" }),
        422,
      );
      await post(el, make(fuses, "issue", 1, { unit: "box" }), 422);
      for (const amount of [-1, 0, 0.5])
        await post(el, make(fuses, "issue", amount), 422);
      await post(el, make(fuses, "issue", 13), 409);
      await post(
        el,
        make(fuses, "return", 11, { issueReference: "IS-017" }),
        409,
      );
      await post(
        el,
        make(fuses, "return", 1, { issueReference: "RT-034" }),
        409,
      );
      await post(
        cs,
        make(connectors, "return", 1, { issueReference: "IS-017" }),
        409,
      );
      assert.deepEqual(await position(el, fuses.id), fuses);
    },
  );
  await t.test(
    "simultaneous receipts, replays after later work and conflicting IDs",
    async () => {
      const receive = make(connectors, "receipt", 5);
      const [original, retry] = await Promise.all([
        post(cs, receive),
        post(cs, receive),
      ]);
      assert.deepEqual(retry, original);
      assert.equal(original.balance, 45);
      assert.deepEqual(
        await post(cs, Object.fromEntries(Object.entries(receive).reverse())),
        original,
      );
      await post(cs, { ...receive, quantity: 8 }, 409);
      await post(cs, make(connectors, "issue", 1), 409);
      const updated = await position(cs, connectors.id);
      await post(
        cs,
        make(updated, "receipt", 5, { evidence: receive.evidence }),
        409,
      );
      const issue = make(updated, "issue", 5);
      const issued = await post(cs, issue);
      assert.deepEqual(await post(cs, issue), issued);
      const unused = make(await position(cs, connectors.id), "return", 3, {
        issueReference: issued.reference,
      });
      const returned = await post(cs, unused);
      assert.deepEqual(await post(cs, unused), returned);
      assert.equal(returned.balance, 43);
      assert.deepEqual(await post(cs, receive), original);
      assert.equal((await position(cs, connectors.id)).history.length, 4);
    },
  );
  await t.test(
    "failed audit rolls back lot posting and wrong location is rejected",
    async () => {
      await post(
        el,
        make(fuses, "issue", 2, { reason: "Injected failure" }),
        503,
      );
      await post(
        el,
        make(fuses, "issue", 1, { locationId: other.locationId }),
        404,
      );
      assert.deepEqual(await position(el, fuses.id), fuses);
    },
  );
  await t.test(
    "only one concurrent issue of the final twelve succeeds",
    async () => {
      const sessions = [stores, await login("stores")];
      const commands = sessions.map(() => make(fuses, "issue", 12));
      const results = await Promise.all(
        commands.map((command, index) =>
          api(path(el), sessions[index], command),
        ),
      );
      assert.deepEqual(
        results.map((result) => result.status).sort(),
        [200, 409],
      );
      const remaining = await position(el, fuses.id);
      assert.equal(remaining.balance, 0);
      assert.equal(remaining.reconciled, true);
      assert.equal(remaining.history.length, 5);
      const lot = await api("/inventory?type=lots&lab=electronics", faculty);
      assert.equal(lot.data.lots[0].quantity, 0);
      assert.equal(lot.data.lots[1].quantity, 7);
      const winner = results.findIndex((result) => result.status === 200);
      assert.deepEqual(await post(el, commands[winner]), results[winner].data);
      // The fixture revokes only the Electronics grant on the next login.
      await login("stores");
      await post(el, commands[winner], 403);
      assert.equal((await api(path(el), stores)).status, 403);
      assert.equal((await api(path(cs), stores)).status, 200);
    },
  );
  await exercise.close();
  exercise.seed();
  assert.deepEqual(
    sql(`SELECT (SELECT count(*) FROM stock_movements),
    (SELECT count(*) FROM stock_audit), (SELECT count(*) FROM command_receipts),
    (SELECT quantity FROM consumable_lots WHERE code = 'FU-092'),
    (SELECT quantity FROM consumable_lots WHERE code = 'RJ45-DEMO-01'),
    (SELECT quantity FROM consumable_lots WHERE code = 'FU-093'),
    (SELECT count(*) FROM delivery_checks WHERE state = 'accepted'),
    (SELECT count(*) FROM assets WHERE tag = 'EL-0248'),
    (SELECT count(*) FROM asset_qr_labels WHERE asset_id = 'a-001'),
    (SELECT count(*) FROM asset_history WHERE asset_id = 'a-001'),
    (SELECT after_quantity FROM stock_audit WHERE reference = 'SR-26 / 048')`),
    [[19, 19, 9, 0, 43, 7, 2, 1, 1, 1, 1]],
  );
  assert.deepEqual(sql("PRAGMA foreign_key_check"), []);
});
