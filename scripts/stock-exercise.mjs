import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { createServer } from "vite";
import { localDatabase } from "../cloudflare.config.ts";
import viteConfig from "../vite.config.ts";

// A fresh disposable D1 directory per rehearsal. Never reset the normal demo.
export function stockExercise() {
  const cache = resolve(".cache");
  mkdirSync(cache, { recursive: true });
  const state = mkdtempSync(join(cache, "stock-exercise-"));
  const local = (...args) =>
    execFileSync(
      process.execPath,
      [
        "node_modules/cf/bin/cf",
        "d1",
        ...args,
        "--local",
        "--persist-to",
        state,
      ],
      { encoding: "utf8", env: { ...process.env, CI: "true" } },
    );
  const sql = (query) =>
    JSON.parse(
      local("raw", localDatabase, "--body", JSON.stringify({ sql: query })),
    )[0].results.rows;
  const seed = () => sql(readFileSync("seed.sql", "utf8"));
  let server;
  async function start(port = 5173) {
    const config = viteConfig({
      command: "serve",
      mode: "development",
      isPreview: false,
    });
    server = await createServer({
      ...config,
      configFile: false,
      plugins: [
        react(),
        cloudflare({
          remoteBindings: false,
          persistState: { path: state },
          inspectorPort: false,
        }),
      ],
      server: {
        ...config.server,
        port,
        strictPort: port === 5173,
        open: false,
      },
      logLevel: "error",
    });
    await server.listen();
    return new URL(server.resolvedUrls.local[0]).origin;
  }
  async function close() {
    if (server?.httpServer?.listening) await server.close();
  }
  async function dispose() {
    await close();
    if (
      dirname(state) === cache &&
      state.startsWith(join(cache, "stock-exercise-"))
    )
      rmSync(state, { recursive: true, force: true, maxRetries: 3 });
  }
  function setup() {
    local("migrations", "apply", localDatabase);
    seed();
  }
  return { setup, sql, seed, start, close, dispose };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const exercise = stockExercise();
  try {
    exercise.setup();
    const origin = await exercise.start();
    console.log(
      `Fresh synthetic register · ${origin}/stock?lab=electronics&stock=a-001`,
    );
    console.log("Ctrl+C ends this exercise and discards its temporary data.");
    await new Promise((done) => {
      process.once("SIGINT", done);
      process.once("SIGTERM", done);
    });
  } finally {
    await exercise.dispose();
  }
}
