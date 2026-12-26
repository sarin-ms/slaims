import type {
  AssetDetail,
  ConditionCounts,
  ConsumableLot,
  InventoryPage,
  InventoryQuery,
  Lab,
  SearchableAsset,
  Session,
} from "../shared/contracts";
import { can } from "./access";

const assetColumns = `
  a.id, a.tag, a.name, a.model, a.kind, a.condition, a.lab_id AS labId,
  a.serial_number AS serialNumber, p.name AS location
`;
const assetsWithLocation = `
  FROM assets a
  JOIN locations p ON p.id = a.location_id AND p.college_id = a.college_id AND p.lab_id = a.lab_id
`;

function scope(session: Session, labs: Lab[], alias: "a" | "l") {
  return {
    where: `${alias}.college_id = ? AND ${alias}.lab_id IN (${labs.map(() => "?").join(", ")})`,
    args: [session.college.id, ...labs.map((lab) => lab.id)],
  };
}

export async function browse(
  db: D1Database,
  session: Session,
  labs: Lab[],
  query: InventoryQuery,
): Promise<InventoryPage> {
  const assets = scope(session, labs, "a");
  const pageSize = 5;
  const offset = (query.page - 1) * pageSize;
  const countsQuery = db
    .prepare(
      `
    SELECT COUNT(*) AS "all",
      COUNT(CASE WHEN condition = 'working' THEN 1 END) AS working,
      COUNT(CASE WHEN condition = 'in_repair' THEN 1 END) AS in_repair,
      COUNT(CASE WHEN condition = 'faulty' THEN 1 END) AS faulty
    FROM assets a WHERE ${assets.where}
  `,
    )
    .bind(...assets.args)
    .first<ConditionCounts>();

  if (query.type === "lots") {
    const lots = scope(session, labs, "l");
    const source = `
      FROM consumable_lots l
      JOIN catalogue_items i ON i.college_id = l.college_id AND i.code = l.item_code
      JOIN locations p ON p.id = l.location_id AND p.college_id = l.college_id AND p.lab_id = l.lab_id
      WHERE ${lots.where} AND (
        instr(lower(i.name), lower(?)) > 0 OR instr(lower(l.code), lower(?)) > 0
        OR instr(lower(i.code), lower(?)) > 0 OR instr(lower(p.name), lower(?)) > 0
      )
    `;
    const args = [...lots.args, query.q, query.q, query.q, query.q];
    const order =
      query.sort === "name" ? "i.name COLLATE NOCASE, l.code" : "l.code";
    const [counts, total, { results }] = await Promise.all([
      countsQuery,
      db
        .prepare(`SELECT COUNT(*) AS total ${source}`)
        .bind(...args)
        .first<number>("total"),
      db
        .prepare(
          `
        SELECT l.code, i.code AS itemCode, i.name, l.quantity, i.unit,
          l.lab_id AS labId, p.name AS location, l.received_on AS receivedOn
        ${source} ORDER BY ${order} LIMIT ? OFFSET ?
      `,
        )
        .bind(...args, pageSize, offset)
        .all<ConsumableLot>(),
    ]);
    return {
      assets: [],
      lots: results,
      counts: counts!,
      total: total!,
      pageSize,
    };
  }

  const source = `
    ${assetsWithLocation} WHERE ${assets.where} AND (? = 'all' OR a.condition = ?) AND (
      instr(lower(a.name), lower(?)) > 0 OR instr(lower(a.tag), lower(?)) > 0
      OR instr(lower(a.id), lower(?)) > 0 OR instr(lower(a.model), lower(?)) > 0
      OR instr(lower(coalesce(a.serial_number, '')), lower(?)) > 0
      OR instr(lower(p.name), lower(?)) > 0
    )
  `;
  const args = [
    ...assets.args,
    query.condition,
    query.condition,
    ...Array<string>(6).fill(query.q),
  ];
  const order = {
    default: "a.id",
    name: "a.name COLLATE NOCASE, a.id",
    tag: "a.tag, a.id",
  }[query.sort];
  const [counts, total, { results }] = await Promise.all([
    countsQuery,
    db
      .prepare(`SELECT COUNT(*) AS total ${source}`)
      .bind(...args)
      .first<number>("total"),
    db
      .prepare(
        `SELECT ${assetColumns} ${source} ORDER BY ${order} LIMIT ? OFFSET ?`,
      )
      .bind(...args, pageSize, offset)
      .all<SearchableAsset>(),
  ]);
  return {
    assets: results,
    lots: [],
    counts: counts!,
    total: total!,
    pageSize,
  };
}

export async function readAsset(
  db: D1Database,
  session: Session,
  labs: Lab[],
  by: "id" | "tag" | "qr",
  value: string,
): Promise<AssetDetail | null> {
  const { where, args } = scope(session, labs, "a");
  const match = {
    id: "a.id = ?",
    tag: "a.tag = ?",
    qr: `a.id = (SELECT q.asset_id FROM asset_qr_labels q WHERE q.college_id = a.college_id AND q.locator = ?)`,
  }[by];
  const asset = await db
    .prepare(
      `
    SELECT ${assetColumns}, a.purchased_on AS purchasedOn, ac.item_code AS itemCode
    ${assetsWithLocation}
    LEFT JOIN asset_catalogue ac ON ac.college_id = a.college_id AND ac.asset_id = a.id
    WHERE ${where} AND ${match}
  `,
    )
    .bind(...args, value)
    .first<AssetDetail["asset"]>();
  if (!asset) return null;

  const mayViewArchive = labs.some(
    (lab) => lab.id === asset.labId && can(lab.role, "archive"),
  );
  const { results: history } = await db
    .prepare(
      `
    SELECT id, occurred_on AS occurredOn, title, notes, register_reference AS registerReference
      ${mayViewArchive ? ", archive_reference AS archiveReference" : ""}
    FROM asset_history WHERE college_id = ? AND lab_id = ? AND asset_id = ?
    ORDER BY occurred_on DESC NULLS LAST, id
  `,
    )
    .bind(session.college.id, asset.labId, asset.id)
    .all<AssetDetail["history"][number]>();
  return { asset, history };
}
