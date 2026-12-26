import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import {
  assetParams,
  demoSessionInput,
  inventoryQuery,
  labParams,
  lookupInput,
} from "../shared/contracts";
import type { Asset, Inventory, LabelPreview } from "../shared/contracts";
import { loadSession, type WorkerEnv } from "./access";
import { demoActor, isSyntheticLocal, rotateSession } from "./demo";
import { browse, readAsset } from "./inventory";
import { getRegister, postStock } from "./stock";

const app = new Hono<WorkerEnv>();
const localBuild = import.meta.env.DEV && __SLAIMS_LOCAL_DEMO__;

app.use("*", async (c, next) => {
  c.header("Cache-Control", "private, no-store");
  await next();
});
app.notFound((c) => c.json({ error: "Not found." }, 404));
app.onError((cause, c) => {
  console.error("SLAIMS request failed", cause.name);
  return c.json({ error: "Service unavailable. Try again." }, 503);
});

app.get("/api/health", async (c) =>
  c.json({ ok: true, demo: localBuild && (await isSyntheticLocal(c)) }),
);

if (localBuild) {
  app.use("/api/demo/session", async (c, next) => {
    if (!(await isSyntheticLocal(c))) return c.notFound();
    if (c.req.header("Origin") !== new URL(c.req.url).origin) {
      return c.json({ error: "Use the local app to change sessions." }, 403);
    }
    await next();
  });
  app.post("/api/demo/session", async (c) => {
    if (
      c.req.header("Content-Type")?.split(";")[0].trim().toLowerCase() !==
      "application/json"
    ) {
      return c.json({ error: "Expected JSON." }, 415);
    }
    const input = demoSessionInput.safeParse(
      await c.req.json().catch(() => null),
    );
    if (!input.success)
      return c.json({ error: "Choose a demo identity." }, 422);
    const actor = await demoActor(c, input.data.persona);
    if (!actor) return c.json({ error: "Demo identity unavailable." }, 403);
    const session = await loadSession(c.env.DB, actor);
    if (!session.labs.length)
      return c.json({ error: "No active lab assignment." }, 403);
    await rotateSession(c, actor);
    return c.json(session);
  });
  app.delete("/api/demo/session", async (c) => {
    await rotateSession(c);
    return c.body(null, 204);
  });
}

const requireSession = createMiddleware<WorkerEnv>(async (c, next) => {
  const actor =
    localBuild && (await isSyntheticLocal(c)) ? await demoActor(c) : null;
  if (!actor) return c.json({ error: "Sign in to continue." }, 401);
  const session = await loadSession(c.env.DB, actor);
  if (!session.labs.length)
    return c.json({ error: "No active lab assignment." }, 403);
  if (c.req.path !== "/api/inventory" && new URL(c.req.url).search)
    return c.json({ error: "Unexpected query parameters." }, 422);
  c.set("session", session);
  await next();
});

app.get("/api/session", requireSession, (c) => c.json(c.get("session")));

app.get("/api/labs/:labId/stock", requireSession, getRegister);
app.post("/api/labs/:labId/stock", requireSession, postStock);

app.get("/api/inventory", requireSession, async (c) => {
  const params = inventoryQuery.safeParse(c.req.query());
  if (
    !params.success ||
    Object.values(c.req.queries()).some((values) => values?.length !== 1)
  ) {
    return c.json({ error: "Check the inventory search and filters." }, 422);
  }
  const session = c.get("session");
  const labs = session.labs.filter(
    (lab) => !params.data.lab || lab.id === params.data.lab,
  );
  if (!labs.length)
    return c.json({ error: "Outside your lab assignment." }, 403);
  return c.json(await browse(c.env.DB, session, labs, params.data));
});

app.get("/api/labs/:labId/assets/:assetId", requireSession, async (c) => {
  const params = assetParams.safeParse(c.req.param());
  if (!params.success)
    return c.json({ error: "Invalid lab or asset identifier." }, 422);
  const session = c.get("session");
  const labs = session.labs.filter((lab) => lab.id === params.data.labId);
  if (!labs.length)
    return c.json({ error: "Outside your lab assignment." }, 403);
  const record = await readAsset(
    c.env.DB,
    session,
    labs,
    "id",
    params.data.assetId,
  );
  return record ? c.json(record) : c.notFound();
});

app.post("/api/lookup", requireSession, async (c) => {
  if (c.req.header("Origin") !== new URL(c.req.url).origin) {
    return c.json({ error: "Use the local app to look up assets." }, 403);
  }
  if (
    c.req.header("Content-Type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  ) {
    return c.json({ error: "Expected JSON." }, 415);
  }
  const input = lookupInput.safeParse(await c.req.json().catch(() => null));
  if (!input.success)
    return c.json(
      { error: "Check the asset tag or QR code and try again." },
      422,
    );
  const { kind, value, labId } = input.data;
  const session = c.get("session");
  const labs = session.labs.filter((lab) => !labId || lab.id === labId);
  if (!labs.length)
    return c.json({ error: "Outside your lab assignment." }, 403);
  const record = await readAsset(c.env.DB, session, labs, kind, value);
  return record
    ? c.json(record)
    : c.json(
        {
          error:
            "No matching asset in your selected laboratories. Check the tag or QR code and laboratory.",
        },
        404,
      );
});

app.get("/api/labs/:labId/inventory", requireSession, async (c) => {
  const params = labParams.safeParse(c.req.param());
  if (!params.success) return c.json({ error: "Invalid lab identifier." }, 422);
  const session = c.get("session");
  const lab = session.labs.find((l) => l.id === params.data.labId);
  if (!lab) return c.json({ error: "Outside your lab assignment." }, 403);
  const { results } = await c.env.DB.prepare(
    `
    SELECT a.id, a.tag, a.name, a.model, a.kind, a.condition, p.name AS location
    FROM assets a
    JOIN locations p ON p.id = a.location_id AND p.college_id = a.college_id AND p.lab_id = a.lab_id
    WHERE a.college_id = ? AND a.lab_id = ? ORDER BY a.id
  `,
  )
    .bind(session.college.id, lab.id)
    .all<Asset>();
  return c.json({ labId: lab.id, assets: results } satisfies Inventory);
});

app.get("/api/labs/:labId/labels/:assetId", requireSession, async (c) => {
  const params = assetParams.safeParse(c.req.param());
  if (!params.success)
    return c.json({ error: "Invalid lab or asset identifier." }, 422);
  const session = c.get("session");
  const lab = session.labs.find((l) => l.id === params.data.labId);
  if (!lab?.canPreviewLabels)
    return c.json({ error: "Label preview is restricted." }, 403);
  const row = await c.env.DB.prepare(
    `
    SELECT a.id, a.tag, a.name, a.model, q.locator, q.modules
    FROM assets a
    LEFT JOIN asset_qr_labels q ON q.college_id = a.college_id AND q.asset_id = a.id
    WHERE a.college_id = ? AND a.lab_id = ? AND a.id = ?
  `,
  )
    .bind(session.college.id, lab.id, params.data.assetId)
    .first<
      LabelPreview["asset"] & { locator: string | null; modules: string | null }
    >();
  if (!row) return c.notFound();
  const { locator, modules, ...asset } = row;
  return c.json({
    labId: lab.id,
    asset,
    ...(locator && modules ? { qr: { locator, modules } } : {}),
  } satisfies LabelPreview);
});

export default app;
