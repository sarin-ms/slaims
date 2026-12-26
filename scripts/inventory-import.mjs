import { readFileSync } from "node:fs";
import { z } from "zod";
import {
  assetKind,
  assetTag,
  identifier,
  inventoryCondition,
} from "../shared/contracts.ts";

const field = z.string().trim().min(1).max(120);
const rowSchema = z.strictObject({
  id: identifier,
  labId: identifier,
  locationId: identifier,
  name: field,
  tag: assetTag,
  model: field,
  kind: assetKind,
  condition: inventoryCondition,
  serialNumber: field.nullable().default(null),
  purchasedOn: z.iso.date().nullable().default(null),
});

const existingInventory = `
  SELECT
    (SELECT json_group_array(json_object('id', id, 'tag', tag, 'serialNumber', serial_number))
     FROM (
       SELECT id, tag, serial_number FROM assets WHERE college_id = c.id
       UNION ALL
       SELECT stock_id, tag, serial_number FROM incoming_assets WHERE college_id = c.id
     )),
    (SELECT json_group_array(json_object('id', id, 'labId', lab_id))
     FROM locations WHERE college_id = c.id)
  FROM colleges c
  WHERE c.id = 'demo' AND c.synthetic = 1
    AND NOT EXISTS (SELECT 1 FROM colleges WHERE synthetic = 0)
`;

export function previewImport(file, query) {
  try {
    if (!file) throw new Error("Provide a path to a synthetic JSON file.");
    const rows = JSON.parse(readFileSync(file, "utf8"));
    if (!Array.isArray(rows) || !rows.length)
      throw new Error("Use a nonempty JSON array of asset rows.");
    const [data] = query(existingInventory);
    if (!data) throw new Error("Set up the synthetic local database first.");
    const [assets, places] = data.map((value) => JSON.parse(value));
    const locations = new Map(places.map((place) => [place.id, place.labId]));
    const errors = [];
    const keys = [
      { field: "id", name: "asset ID" },
      { field: "tag", name: "tag" },
      { field: "serialNumber", name: "serial number" },
    ].map((key) => ({
      ...key,
      known: new Set(
        assets.flatMap((row) =>
          row[key.field] == null ? [] : [row[key.field].toUpperCase()],
        ),
      ),
      seen: new Map(),
    }));
    rows.forEach((input, index) => {
      const row = index + 1;
      const result = rowSchema.safeParse(input);
      if (!result.success) {
        for (const issue of result.error.issues) {
          const fieldName = issue.path.join(".");
          errors.push(
            `Row ${row} · ${fieldName ? fieldName + " · " : ""}${issue.message}`,
          );
        }
        return;
      }
      if (locations.get(result.data.locationId) !== result.data.labId) {
        errors.push(
          `Row ${row} · Location does not belong to the specified lab.`,
        );
      }
      for (const key of keys) {
        const value = result.data[key.field]?.toUpperCase();
        if (value == null) continue;
        const firstRow = key.seen.get(value);
        if (firstRow)
          errors.push(
            `Row ${row} · Duplicate ${key.name} also appears in row ${firstRow}.`,
          );
        else key.seen.set(value, row);
        if (key.known.has(value))
          errors.push(`Row ${row} · ${key.name} is already registered.`);
      }
    });
    if (errors.length) throw new Error(errors.join("\n"));
    console.log(
      `${rows.length} asset rows passed validation. No rows were written.`,
    );
  } catch (error) {
    // JSON parser exceptions can include input excerpts.
    console.error(
      error instanceof SyntaxError ? "Invalid JSON." : error.message,
    );
    process.exitCode = 1;
  }
}
