import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, readdir } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { networkInterfaces } from "node:os";
import { DatabaseSync } from "node:sqlite";

const args = process.argv.slice(2);
const preview = args.includes("--preview");
const lan = args.includes("--lan");
const certFile = process.env.CEREMONY_TLS_CERT;
const keyFile = process.env.CEREMONY_TLS_KEY;
if (!!certFile !== !!keyFile) throw new Error("Set both CEREMONY_TLS_CERT and CEREMONY_TLS_KEY for HTTPS.");
const secure = Boolean(certFile);
const scheme = secure ? "https" : "http";
const portArg = args.find((arg) => arg.startsWith("--port="));
const portPosition = args.indexOf("--port");
const port = Number(portArg?.split("=")[1] ?? (portPosition < 0 ? undefined : args[portPosition + 1]) ?? process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("The port must be an integer from 1 to 65535.");

execFileSync(process.execPath, ["scripts/build.mjs"], { stdio: "inherit" });
const { default: worker } = await import("../dist/server/index.js");
if (!preview) await mkdir(".ceremony-data", { recursive: true, mode: 0o700 });
const db = new DatabaseSync(preview ? ":memory:" : ".ceremony-data/ceremony.sqlite");
db.exec("CREATE TABLE IF NOT EXISTS local_migrations (name TEXT PRIMARY KEY)");
const hasMigration = db.prepare("SELECT name FROM local_migrations WHERE name = ?");
const saveMigration = db.prepare("INSERT INTO local_migrations (name) VALUES (?)");
for (const migration of (await readdir("drizzle")).filter((name) => name.endsWith(".sql")).sort()) {
  if (hasMigration.get(migration)) continue;
  const sql = await readFile("drizzle/" + migration, "utf8");
  db.exec("BEGIN");
  try {
    db.exec(sql);
    saveMigration.run(migration);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

const password = randomBytes(15).toString("base64url");
const env = {
  LOCAL_AUTH: {
    passwordHash: createHash("sha256").update(password).digest("hex"),
    session: randomBytes(32).toString("hex"),
  },
  DB: {
    prepare(sql) {
      const statement = db.prepare(sql);
      return {
        first: () => statement.get(),
        bind(...params) {
          const bindings = Object.fromEntries(params.map((value, i) => ["?" + (i + 1), value]));
          return { first: () => statement.get(bindings) };
        },
      };
    },
  },
};

async function serve(req, res) {
  try {
    const target = new URL(req.url, scheme + "://" + req.headers.host);
    const headers = new Headers(req.headers);
    const options = { method: req.method, headers };
    if (req.method !== "GET" && req.method !== "HEAD") {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 4096) {
          res.writeHead(413).end("Request too large");
          return;
        }
        chunks.push(chunk);
      }
      options.body = Buffer.concat(chunks);
    }

    const response = await worker.fetch(new Request(target, options), env);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    console.error(error);
    res.writeHead(500).end("Could not serve the ceremony.");
  }
}

const server = secure
  ? createHttpsServer({ cert: await readFile(certFile), key: await readFile(keyFile) }, serve)
  : createHttpServer(serve);
const host = lan || preview ? "0.0.0.0" : "127.0.0.1";
server.listen(port, host, () => {
  console.log("Local: " + scheme + "://127.0.0.1:" + port + "/control");
  if (lan) {
    for (const address of Object.values(networkInterfaces()).flat()) {
      if (address.family === "IPv4" && !address.internal) {
        console.log("Tablet: " + scheme + "://" + address.address + ":" + port + "/control");
      }
    }
  }
  console.log("Organizer password: " + password);
});
