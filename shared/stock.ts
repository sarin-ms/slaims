import { z } from "zod";
import { identifier } from "./contracts";

const target = {
  stockId: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/i),
  locationId: identifier,
};
const invoice = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9-]{1,64}$/);
export const deliveryCheck = z.strictObject({
  ...target,
  operation: z.literal("check"),
  invoice,
  revision: z.int().nonnegative(),
  state: z.enum(["matched", "quarantined", "pending"]),
});

export interface Delivery {
  stockId: string;
  invoice: string;
  folio: string;
  archive: string;
  quantity: number;
  receivedOn: string;
  revision: number;
  state: z.infer<typeof deliveryCheck>["state"] | "accepted";
  serialNumber: string | null;
}

const fields = {
  commandId: z.uuid(),
  ...target,
  unit: z.string().trim().min(1).max(32),
  version: z.int().nonnegative(),
  quantity: z.int().positive().max(2147483647),
  reason: z.string().trim().min(1).max(160),
  evidence: z
    .string()
    .trim()
    .regex(/^[a-z0-9]+(?:[-/][a-z0-9]+)*$/i)
    .max(64)
    .toUpperCase(),
};

export const stockInput = z.discriminatedUnion("operation", [
  z.strictObject({
    ...fields,
    operation: z.literal("receipt"),
    verified: z.literal(true),
    delivery: z
      .strictObject({
        invoice,
        revision: z.int().positive(),
        quarantined: z.literal(0),
      })
      .optional(),
  }),
  z.strictObject({
    ...fields,
    operation: z.literal("issue"),
    reference: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^IS-[0-9]{3,10}$/)
      .optional(),
    effectiveOn: z.iso.date().optional(),
  }),
  z.strictObject({
    ...fields,
    operation: z.literal("return"),
    issueReference: z.string().min(1).max(64),
    reference: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^RT-[0-9]{3,10}$/)
      .optional(),
    effectiveOn: z.iso.date().optional(),
  }),
]);

export type StockCommand = z.output<typeof stockInput>;
export type Operation = StockCommand["operation"];
export const operationNames = {
  opening: "Opening",
  receipt: "Receipt",
  issue: "Issue",
  return: "Return",
};

export interface Movement {
  reference: string;
  operation: Operation | "opening";
  delta: number;
  balance: number;
  effectiveOn: string | null;
  actor: string;
  location: string;
  reason: string;
  evidence?: string;
  issueReference: string | null;
}

export interface StockPosition {
  id: string;
  name: string;
  itemCode: string;
  code: string;
  kind: "lot" | "asset" | "incoming";
  unit: string;
  locationId: string;
  location: string;
  version: number;
  balance: number;
  reconciled: boolean;
  registerFrom: string | null;
  delivery?: Delivery;
  history: Movement[];
}

export interface Register {
  labId: string;
  positions: StockPosition[];
}

export interface PostingReceipt {
  labId: string;
  stockId: string;
  reference: string;
  operation: Operation;
  version: number;
  delta: number;
  balance: number;
  unit: string;
}

export function outstandingIssues(history: Movement[]) {
  const issues = new Map<string, number>();
  for (const row of history) {
    if (row.operation === "issue") issues.set(row.reference, -row.delta);
    if (row.issueReference) {
      const remaining = (issues.get(row.issueReference) ?? 0) - row.delta;
      if (remaining > 0) issues.set(row.issueReference, remaining);
      else issues.delete(row.issueReference);
    }
  }
  return issues;
}
