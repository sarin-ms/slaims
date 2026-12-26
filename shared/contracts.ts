import { z } from "zod";

export const demoSessionInput = z
  .object({
    persona: z.enum(["faculty", "stores", "labLead"]),
  })
  .strict();

export const identifier = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/);
export const labParams = z.object({ labId: identifier });
export const assetParams = labParams.extend({ assetId: identifier });
export const assetTag = z
  .string()
  .trim()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/i, "Use letters, numbers and hyphens.")
  .max(32)
  .toUpperCase();
export const qrLocator = z.string().regex(/^[0-9a-f]{32}$/);
export const inventoryCondition = z.enum(["working", "in_repair", "faulty"]);
export const inventoryQuery = z.strictObject({
  lab: identifier.optional(),
  q: z.string().max(80).trim().default(""),
  type: z.enum(["assets", "lots"]).default("assets"),
  condition: z.enum(["all", ...inventoryCondition.options]).default("all"),
  sort: z.enum(["default", "name", "tag"]).default("default"),
  page: z
    .string()
    .regex(/^[1-9][0-9]{0,3}$/)
    .default("1")
    .transform(Number),
});
export const lookupInput = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("tag"),
    value: assetTag,
    labId: identifier.optional(),
  }),
  z.strictObject({
    kind: z.literal("qr"),
    value: qrLocator,
    labId: identifier.optional(),
  }),
]);
export type InventoryQuery = z.output<typeof inventoryQuery>;
export type LookupInput = z.input<typeof lookupInput>;

export type Persona = z.infer<typeof demoSessionInput>["persona"];
export type Role =
  | "administrator"
  | "principal"
  | "lab_in_charge"
  | "storekeeper"
  | "purchase_officer"
  | "auditor"
  | "faculty"
  | "technician"
  | "head_of_department"
  | "inspector"
  | "committee_member"
  | "finance_delegate";

export interface Lab {
  id: string;
  name: string;
  department: string;
  role: Role;
  canPreviewLabels: boolean;
  canPostStock: boolean;
}

export interface Session {
  persona: Persona;
  user: { id: string; name: string };
  college: { id: string; name: string };
  labs: Lab[];
}

export type Condition = z.infer<typeof inventoryCondition>;
export const assetKind = z.enum([
  "scope",
  "meter",
  "microscope",
  "pc",
  "supply",
  "printer",
  "board",
]);
export type AssetKind = z.infer<typeof assetKind>;

export interface Asset {
  id: string;
  tag: string;
  name: string;
  model: string;
  kind: AssetKind;
  condition: Condition;
  location: string;
}

export interface Inventory {
  labId: string;
  assets: Asset[];
}

export interface LabelPreview {
  labId: string;
  asset: Pick<Asset, "id" | "tag" | "name" | "model">;
  qr?: { locator: string; modules: string };
}

export type SearchableAsset = Asset & {
  labId: string;
  serialNumber: string | null;
};

export interface ConsumableLot {
  code: string;
  itemCode: string;
  name: string;
  quantity: number;
  unit: string;
  labId: string;
  location: string;
  receivedOn: string | null;
}

export type ConditionCounts = Record<"all" | Condition, number>;

export interface InventoryPage {
  assets: SearchableAsset[];
  lots: ConsumableLot[];
  counts: ConditionCounts;
  pageSize: number;
  total: number;
}

export interface AssetDetail {
  asset: SearchableAsset & {
    purchasedOn: string | null;
    itemCode: string | null;
  };
  history: {
    id: string;
    occurredOn: string | null;
    title: string;
    notes: string;
    registerReference: string | null;
    archiveReference?: string | null;
  }[];
}
