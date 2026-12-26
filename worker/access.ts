import type { Lab, Role, Session } from "../shared/contracts";

export type WorkerEnv = {
  Bindings: { DB: D1Database };
  Variables: { session: Session };
};

type Capability = "inventory" | "labels" | "archive" | "postStock";
const capabilities: Record<Role, readonly Capability[]> = {
  faculty: ["inventory"],
  lab_in_charge: ["inventory"],
  storekeeper: ["inventory", "labels", "archive", "postStock"],
  administrator: [],
  principal: [],
  purchase_officer: [],
  auditor: [],
  technician: [],
  head_of_department: [],
  inspector: [],
  committee_member: [],
  finance_delegate: [],
};

export function can(role: Role, capability: Capability) {
  return capabilities[role]?.includes(capability) ?? false;
}

export type Actor = Omit<Session, "labs">;

export async function loadSession(
  db: D1Database,
  actor: Actor,
): Promise<Session> {
  const { results } = await db
    .prepare(
      `
    SELECT l.id, l.name, d.name AS department, g.role
    FROM role_grants g
    JOIN labs l ON l.college_id = g.college_id AND l.id = g.lab_id
    JOIN departments d ON d.college_id = l.college_id AND d.id = l.department_id
    WHERE g.college_id = ? AND g.user_id = ? AND g.revoked_at IS NULL
      AND g.starts_at <= unixepoch() AND g.expires_at > unixepoch()
    ORDER BY l.id DESC, g.role
  `,
    )
    .bind(actor.college.id, actor.user.id)
    .all<Omit<Lab, "canPreviewLabels" | "canPostStock">>();

  const labs = new Map<string, Lab>();
  for (const row of results) {
    if (!can(row.role, "inventory")) continue;
    const canPreviewLabels = can(row.role, "labels");
    const canPostStock = can(row.role, "postStock");
    if (canPostStock || !labs.has(row.id))
      labs.set(row.id, { ...row, canPreviewLabels, canPostStock });
  }
  return { ...actor, labs: [...labs.values()] };
}
