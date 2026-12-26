import type { Context } from "hono";
import { labParams, type Lab, type Session } from "../shared/contracts";
import {
  deliveryCheck,
  stockInput,
  type Delivery,
  type Movement,
  type PostingReceipt,
  type Register,
  type StockCommand,
  type StockPosition,
} from "../shared/stock";
import { can, loadSession, type WorkerEnv } from "./access";
import { currentTokenHash, demoActor, isSyntheticLocal } from "./demo";

type StockContext = Context<WorkerEnv>;
type PositionRow = Omit<StockPosition, "history" | "reconciled"> & {
  reconciled: number;
};

function assignedLab(c: StockContext) {
  const params = labParams.safeParse(c.req.param());
  if (!params.success) return;
  return c.get("session").labs.find((lab) => lab.id === params.data.labId);
}

// The ledger supplies the displayed balance. The mutable projection and inventory
// record must both agree with it before Stores can post another movement.
function positions(scope: string) {
  return `
  SELECT b.id, b.version, b.location_id AS locationId, p.name AS location,
    b.item_code AS itemCode, i.name, i.unit, line.register_from AS registerFrom,
    coalesce(l.code, a.tag, d.tag) AS code,
    CASE WHEN b.lot_code IS NOT NULL THEN 'lot'
         WHEN b.asset_id IS NOT NULL THEN 'asset' ELSE 'incoming' END AS kind,
    coalesce(sum(m.delta), 0) AS balance,
    (b.on_hand = coalesce(sum(m.delta), 0) AND b.version = count(m.sequence)
      AND b.version = coalesce(max(m.version), 0)
      AND CASE WHEN b.lot_code IS NOT NULL THEN l.quantity = b.on_hand AND l.item_code = b.item_code
               WHEN b.asset_id IS NOT NULL THEN a.id IS NOT NULL
               ELSE d.tag IS NOT NULL END) AS reconciled
  FROM stock_balances b
  JOIN locations p ON p.college_id = b.college_id AND p.lab_id = b.lab_id AND p.id = b.location_id
  JOIN catalogue_items i ON i.college_id = b.college_id AND i.code = b.item_code
  LEFT JOIN consumable_lots l ON l.college_id = b.college_id AND l.code = b.lot_code
    AND l.lab_id = b.lab_id AND l.location_id = b.location_id
  LEFT JOIN assets a ON a.college_id = b.college_id AND a.id = b.asset_id
    AND a.lab_id = b.lab_id AND a.location_id = b.location_id
  LEFT JOIN incoming_assets d ON d.college_id = b.college_id AND d.stock_id = b.id
  LEFT JOIN stock_deliveries line ON line.college_id = b.college_id AND line.stock_id = b.id
  LEFT JOIN stock_movements m ON m.college_id = b.college_id AND m.stock_id = b.id
    AND m.lab_id = b.lab_id AND m.location_id = b.location_id
  WHERE ${scope}
  GROUP BY b.id
`;
}
const labPositions = positions("b.college_id = ? AND b.lab_id = ?");
const deliveries = `
  SELECT d.stock_id AS stockId, d.invoice, d.folio, d.archive_reference AS archive,
         d.quantity, d.received_on AS receivedOn, d.revision, d.state, a.serial_number AS serialNumber
  FROM delivery_status d
  JOIN stock_balances b ON b.college_id = d.college_id AND b.id = d.stock_id
  LEFT JOIN incoming_assets a ON a.college_id = d.college_id AND a.stock_id = d.stock_id
  WHERE d.college_id = ? AND b.lab_id = ?
`;

export async function getRegister(c: StockContext) {
  const lab = assignedLab(c);
  if (!lab) return c.json({ error: "Outside your lab assignment." }, 403);
  const db = c.env.DB;
  const args = [c.get("session").college.id, lab.id];
  const history = `
    SELECT m.stock_id AS stockId, m.reference, m.operation, m.delta, m.effective_on AS effectiveOn,
      m.issue_reference AS issueReference, m.reason, u.name AS actor, l.name AS location,
      sum(m.delta) OVER (PARTITION BY m.stock_id ORDER BY m.version) AS balance
      ${can(lab.role, "archive") ? ", m.evidence" : ""}
    FROM stock_movements m
    JOIN users u ON u.college_id = m.college_id AND u.id = m.actor_id
    JOIN locations l ON l.college_id = m.college_id AND l.lab_id = m.lab_id AND l.id = m.location_id
    WHERE m.college_id = ? AND m.lab_id = ?
    ORDER BY m.sequence
  `;
  const [items, movements, lines] = await db.batch([
    db
      .prepare(labPositions + " ORDER BY b.lot_code IS NULL, i.name, b.id")
      .bind(...args),
    db.prepare(history).bind(...args),
    ...(lab.canPostStock ? [db.prepare(deliveries).bind(...args)] : []),
  ]);
  const byId = new Map<string, StockPosition>();
  for (const item of items.results as PositionRow[]) {
    if (item.kind === "incoming" && !lab.canPostStock) continue;
    byId.set(item.id, {
      ...item,
      reconciled: item.reconciled === 1,
      history: [],
    });
  }
  for (const { stockId, ...movement } of movements.results as (Movement & {
    stockId: string;
  })[]) {
    byId.get(stockId)?.history.push(movement);
  }
  for (const line of (lines?.results ?? []) as Delivery[]) {
    const position = byId.get(line.stockId);
    if (position) position.delivery = line;
  }
  return c.json({
    labId: lab.id,
    positions: [...byId.values()],
  } satisfies Register);
}

async function payloadHash(session: Session, lab: Lab, command: StockCommand) {
  const canonical = JSON.stringify([
    session.college.id,
    session.user.id,
    lab.id,
    command,
  ]);
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(canonical),
  );
  return Array.from(new Uint8Array(bytes), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

// Both delivery checks and postings recheck the authenticated grant at write time.
const liveGrant = `
  SELECT 1 FROM role_grants g
  JOIN users u ON u.college_id = g.college_id AND u.id = g.user_id AND u.active = 1
  JOIN sessions auth ON auth.user_id = u.id AND auth.token_hash = ?1 AND auth.expires_at > unixepoch()
  JOIN colleges c ON c.id = g.college_id AND c.synthetic = 1
  WHERE g.college_id = ?2 AND g.user_id = ?3 AND g.lab_id = ?4 AND g.role = 'storekeeper'
    AND g.revoked_at IS NULL AND g.starts_at <= unixepoch() AND g.expires_at > unixepoch()
    AND NOT EXISTS (SELECT 1 FROM colleges WHERE synthetic = 0)
`;

async function checkDelivery(
  c: StockContext,
  lab: Lab,
  token: string,
  input: unknown,
) {
  const parsed = deliveryCheck.safeParse(input);
  if (!parsed.success)
    return c.json({ error: "Check the invoice and delivery." }, 422);
  const { stockId, locationId, state, revision, invoice } = parsed.data;
  const session = c.get("session");
  const result = await c.env.DB.prepare(
    `
    INSERT INTO delivery_checks (college_id, stock_id, actor_id, revision, state)
    SELECT ?2, ?5, ?3, d.revision + 1, ?6
    FROM delivery_status d
    JOIN stock_balances b ON b.college_id = d.college_id AND b.id = d.stock_id
    WHERE d.college_id = ?2 AND d.stock_id = ?5 AND b.lab_id = ?4 AND b.location_id = ?7
      AND b.version = 0 AND d.invoice = ?8 AND d.revision = ?9
      AND ((d.state = 'pending' AND ?6 = 'matched')
        OR (d.state = 'matched' AND ?6 = 'quarantined')
        OR (d.state = 'quarantined' AND ?6 = 'pending'))
      AND EXISTS (${liveGrant})
  `,
  )
    .bind(
      token,
      session.college.id,
      session.user.id,
      lab.id,
      stockId,
      state,
      locationId,
      invoice,
      revision,
    )
    .run();
  if (!result.meta.changes)
    return c.json(
      { error: "Check the invoice or refresh the delivery status." },
      409,
    );
  return c.json({ stockId, state, revision: revision + 1 });
}

// This check executes in the same write batch as the movement. A failed
// predicate must violate the receipt CHECK, even when the position disappeared.
const guard = `
  INSERT INTO command_receipts
    (college_id, command_id, actor_id, lab_id, payload_hash, result, guard_ok)
  VALUES (?2, ?5, ?3, ?4, ?6, ?7, EXISTS (
    SELECT 1 FROM (${positions("b.college_id = ?2 AND b.lab_id = ?4 AND b.id = ?8")}) s
    LEFT JOIN delivery_status d ON d.college_id = ?2 AND d.stock_id = s.id
    WHERE s.locationId = ?9 AND s.version = ?10 AND s.balance = ?11 AND s.unit = ?12
      AND s.reconciled = 1 AND s.balance + ?13 BETWEEN 0 AND 2147483647
      AND (s.kind = 'lot' OR (s.kind = 'incoming' AND ?14 = 'receipt' AND ?13 = 1))
      AND ((d.stock_id IS NULL AND ?16 IS NULL)
        OR (?14 <> 'receipt' AND d.state = 'accepted')
        OR (?14 = 'receipt' AND d.state = 'matched' AND s.version = 0
          AND d.revision = ?16 AND d.invoice = ?17 AND d.quantity = ?13
          AND d.archive_reference = ?18 AND d.folio = ?19 AND d.received_on = ?20))
      AND NOT EXISTS (
        SELECT 1 FROM stock_movements m WHERE m.college_id = ?2 AND m.stock_id = ?8
          AND m.effective_on > ?20
      )
      AND (?14 <> 'return' OR EXISTS (
        SELECT 1 FROM stock_movements issued
        WHERE issued.college_id = ?2 AND issued.lab_id = ?4 AND issued.stock_id = ?8
          AND issued.location_id = ?9 AND issued.operation = 'issue' AND issued.reference = ?15
          AND -issued.delta >= ?13 + (
            SELECT coalesce(sum(delta), 0) FROM stock_movements
            WHERE college_id = ?2 AND stock_id = ?8 AND issue_reference = ?15
          )
      ))
      AND EXISTS (${liveGrant})
  ))
`;

function acceptAsset(
  db: D1Database,
  college: string,
  lab: string,
  id: string,
  receipt: PostingReceipt,
  command: StockCommand,
  effectiveOn: string,
) {
  return [
    db
      .prepare(
        `
      INSERT INTO assets (id, college_id, lab_id, location_id, kind, tag, name, model, serial_number, condition)
      SELECT b.id, b.college_id, b.lab_id, b.location_id, d.kind, d.tag, i.name, d.model, d.serial_number, 'working'
      FROM stock_balances b
      JOIN incoming_assets d ON d.college_id = b.college_id AND d.stock_id = b.id
      JOIN catalogue_items i ON i.college_id = b.college_id AND i.code = b.item_code
      WHERE b.college_id = ? AND b.lab_id = ? AND b.id = ?
    `,
      )
      .bind(college, lab, id),
    db
      .prepare(
        `
      INSERT INTO asset_catalogue (college_id, asset_id, item_code)
      SELECT college_id, id, item_code FROM stock_balances WHERE college_id = ? AND lab_id = ? AND id = ?
    `,
      )
      .bind(college, lab, id),
    db
      .prepare(
        `
      INSERT INTO asset_history (id, college_id, asset_id, lab_id, occurred_on, title, notes, register_reference, archive_reference)
      VALUES (?, ?, ?, ?, ?, 'Received into stock', ?, ?, ?)
    `,
      )
      .bind(
        receipt.reference,
        college,
        id,
        lab,
        effectiveOn,
        command.reason,
        receipt.reference,
        command.evidence,
      ),
    db
      .prepare(
        `
      INSERT INTO asset_qr_labels (college_id, asset_id, locator, modules)
      SELECT college_id, stock_id, locator, modules FROM incoming_assets
      WHERE college_id = ? AND stock_id = ? AND locator IS NOT NULL
    `,
      )
      .bind(college, id),
  ];
}

export async function postStock(c: StockContext) {
  if (!import.meta.env.DEV || !__SLAIMS_LOCAL_DEMO__) return c.notFound();
  const lab = assignedLab(c);
  if (!lab?.canPostStock)
    return c.json(
      { error: "Posting requires a Store keeper assignment." },
      403,
    );
  if (c.req.header("Origin") !== new URL(c.req.url).origin)
    return c.json({ error: "Use the local app to post stock." }, 403);
  if (
    c.req.header("Content-Type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    return c.json({ error: "Expected JSON." }, 415);
  const token = await currentTokenHash(c);
  if (!token) return c.json({ error: "Sign in to continue." }, 401);
  const body = await c.req.json().catch(() => null);
  if (
    body &&
    typeof body === "object" &&
    "operation" in body &&
    body.operation === "check"
  )
    return checkDelivery(c, lab, token, body);
  const parsed = stockInput.safeParse(body);
  if (!parsed.success)
    return c.json(
      {
        error:
          "Check the quantity, unit, reason, evidence ID and verification.",
      },
      422,
    );
  const command = parsed.data;
  const {
    stockId,
    commandId,
    operation,
    version,
    quantity,
    locationId,
    unit,
    reason,
    evidence,
  } = command;
  const session = c.get("session");
  const college = session.college.id;
  const actor = session.user.id;
  const db = c.env.DB;
  const hash = await payloadHash(session, lab, command);

  async function replay() {
    const stored = await db
      .prepare(
        `
      SELECT payload_hash, result FROM command_receipts WHERE college_id = ? AND command_id = ?
    `,
      )
      .bind(college, commandId)
      .first<{ payload_hash: string; result: string }>();
    if (!stored) return;
    if (stored.payload_hash !== hash)
      return c.json(
        { error: "This command ID was already used for a different posting." },
        409,
      );
    return c.json(JSON.parse(stored.result) as PostingReceipt);
  }
  const existing = await replay();
  if (existing) return existing;
  const position = await db
    .prepare(positions("b.college_id = ? AND b.lab_id = ? AND b.id = ?"))
    .bind(college, lab.id, stockId)
    .first<PositionRow>();
  if (!position || position.locationId !== locationId) return c.notFound();
  if (position.unit !== unit)
    return c.json({ error: "Use the item's base unit." }, 422);
  const delta = operation === "issue" ? -quantity : quantity;
  const issue = operation === "return" ? command.issueReference : null;
  const match = operation === "receipt" ? command.delivery : undefined;
  const line =
    operation === "receipt"
      ? await db
          .prepare(deliveries + " AND d.stock_id = ?")
          .bind(college, lab.id, stockId)
          .first<Delivery>()
      : null;
  const effectiveOn =
    (operation === "receipt" ? line?.receivedOn : command.effectiveOn) ??
    new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  const prefix = { receipt: "GR", issue: "IS", return: "RT" }[operation];
  const reference =
    (operation === "receipt" ? line?.folio : command.reference) ??
    prefix +
      "-" +
      crypto.randomUUID().replaceAll("-", "").slice(0, 16).toUpperCase();
  const receipt: PostingReceipt = {
    labId: lab.id,
    stockId,
    reference,
    operation,
    version: version + 1,
    delta,
    balance: position.balance + delta,
    unit,
  };
  const incoming = position.kind === "incoming";
  try {
    await db.batch([
      db
        .prepare(guard)
        .bind(
          token,
          college,
          actor,
          lab.id,
          commandId,
          hash,
          JSON.stringify(receipt),
          stockId,
          locationId,
          version,
          position.balance,
          unit,
          delta,
          operation,
          issue,
          match?.revision ?? null,
          match?.invoice ?? null,
          evidence,
          reference,
          effectiveOn,
        ),
      db
        .prepare(
          `
        INSERT INTO stock_movements (college_id, lab_id, location_id, stock_id, version, command_id,
          reference, operation, delta, unit, actor_id, reason, evidence, issue_reference, effective_on)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
        )
        .bind(
          college,
          lab.id,
          locationId,
          stockId,
          receipt.version,
          commandId,
          reference,
          operation,
          delta,
          unit,
          actor,
          reason,
          evidence,
          issue,
          effectiveOn,
        ),
      ...(match
        ? [
            db
              .prepare(
                `
        INSERT INTO delivery_checks (college_id, stock_id, actor_id, revision, state, reference)
        VALUES (?, ?, ?, ?, 'accepted', ?)
      `,
              )
              .bind(college, stockId, actor, match.revision + 1, reference),
          ]
        : []),
      ...(incoming
        ? acceptAsset(
            db,
            college,
            lab.id,
            stockId,
            receipt,
            command,
            effectiveOn,
          )
        : [
            db
              .prepare(
                `
          UPDATE consumable_lots SET quantity = quantity + ?,
            received_on = coalesce(received_on, ?)
          WHERE college_id = ? AND lab_id = ? AND code = ? AND location_id = ?
        `,
              )
              .bind(
                delta,
                operation === "receipt" ? effectiveOn : null,
                college,
                lab.id,
                stockId,
                locationId,
              ),
          ]),
      db
        .prepare(
          `
        UPDATE stock_balances SET on_hand = on_hand + ?, version = version + 1,
          asset_id = CASE WHEN lot_code IS NULL THEN id END
        WHERE college_id = ? AND lab_id = ? AND id = ?
      `,
        )
        .bind(delta, college, lab.id, stockId),
      db
        .prepare(
          `
        INSERT INTO stock_audit (college_id, reference, actor_id, before_quantity, after_quantity)
        VALUES (?, ?, ?, ?, ?)
      `,
        )
        .bind(college, reference, actor, position.balance, receipt.balance),
    ]);
    return c.json(receipt);
  } catch (error) {
    // Concurrent retries can lose the unique-key race after the initial read.
    const current = (await isSyntheticLocal(c)) ? await demoActor(c) : null;
    if (!current || current.user.id !== actor)
      return c.json({ error: "Sign in to continue." }, 401);
    const refreshed = await loadSession(db, current);
    if (
      !refreshed.labs.some((entry) => entry.id === lab.id && entry.canPostStock)
    )
      return c.json({ error: "Posting permission expired." }, 403);
    const completed = await replay();
    if (completed) return completed;
    const message = error instanceof Error ? error.message : "";
    if (/UNIQUE constraint failed/i.test(message))
      return c.json(
        {
          error: "This tag, serial number or reference is already registered.",
        },
        409,
      );
    if (/stock_precondition/i.test(message)) {
      if (position.version !== version || !position.reconciled)
        return c.json(
          {
            error:
              "The register changed. Review the current balance before posting.",
          },
          409,
        );
      if (line || position.kind !== "lot")
        return c.json(
          {
            error:
              "Match the current delivery and accept its full quantity only once.",
          },
          409,
        );
      if (operation === "return")
        return c.json(
          {
            error:
              "Choose an issue from this lot and return only the outstanding quantity.",
          },
          409,
        );
      return c.json(
        {
          error: "Check the available balance, quantity and posting date.",
        },
        409,
      );
    }
    throw error;
  }
}
