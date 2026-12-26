import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { localDatabase } from "../cloudflare.config.ts";
import { previewImport } from "./inventory-import.mjs";

const cli = fileURLToPath(
  new URL("../node_modules/cf/bin/cf", import.meta.url),
);
const action = process.argv[2];

function runLocal(args, output = "inherit") {
  return execFileSync(process.execPath, [cli, "d1", ...args, "--local"], {
    encoding: "utf8",
    stdio: ["ignore", output, "inherit"],
    env: { ...process.env, CI: "true" },
  });
}

if (action === "migrate") {
  runLocal(["migrations", "apply", localDatabase]);
} else if (action === "seed") {
  runLocal([
    "raw",
    localDatabase,
    "--body",
    JSON.stringify({
      sql: readFileSync("seed.sql", "utf8"),
    }),
  ]);
} else if (action === "import-preview") {
  previewImport(
    process.argv[3],
    (sql) =>
      JSON.parse(
        runLocal(
          ["raw", localDatabase, "--body", JSON.stringify({ sql })],
          "pipe",
        ),
      )[0].results.rows,
  );
} else {
  throw new Error("Expected migrate, seed or import-preview");
}
