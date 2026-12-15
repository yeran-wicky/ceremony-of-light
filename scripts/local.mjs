import { execFileSync } from "node:child_process";
import { createHash, randomBytes, randomInt } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const args = process.argv.slice(2);
const preview = args.includes("--preview");
const lan = args.includes("--lan");
const autoPort = args.includes("--auto-port");
const prebuilt = args.includes("--prebuilt");
const certFile = process.env.CEREMONY_TLS_CERT;
const keyFile = process.env.CEREMONY_TLS_KEY;
if (!!certFile !== !!keyFile) throw new Error("Set both CEREMONY_TLS_CERT and CEREMONY_TLS_KEY for HTTPS.");
const secure = Boolean(certFile);
const scheme = secure ? "https" : "http";
const portArg = args.find((arg) => arg.startsWith("--port="));
const portPosition = args.indexOf("--port");
const port = Number(portArg?.split("=")[1] ?? (portPosition < 0 ? undefined : args[portPosition + 1]) ?? process.env.PORT ?? 3000);
if (!autoPort && (!Number.isInteger(port) || port < 0 || port > 65535)) {
  throw new Error("The port must be an integer from 0 to 65535.");
}

if (!prebuilt) execFileSync(process.execPath, ["scripts/build.mjs"], { stdio: "inherit" });
const { default: worker } = await import("../dist/server/index.js");
const dataDirectory = process.env.CEREMONY_DATA_DIR || ".ceremony-data";
if (!preview) await mkdir(dataDirectory, { recursive: true, mode: 0o700 });
const db = new DatabaseSync(preview ? ":memory:" : dataDirectory + "/ceremony.sqlite");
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

const organizerCode = String(randomInt(100_000, 1_000_000));
const organizerAttempts = new Map();

function beginOrganizerAttempt(clientAddress) {
  const now = Date.now();
  for (const [address, attempt] of organizerAttempts) {
    if (attempt.expiresAt <= now) organizerAttempts.delete(address);
  }
  const attempt = organizerAttempts.get(clientAddress) ?? { count: 0, expiresAt: now + 60_000 };
  if (attempt.count >= 8) return Math.ceil((attempt.expiresAt - now) / 1000);
  attempt.count++;
  organizerAttempts.set(clientAddress, attempt);
  return 0;
}

const env = {
  LOCAL_AUTH: {
    codeHash: createHash("sha256").update(organizerCode).digest("hex"),
    session: randomBytes(32).toString("hex"),
    beginAttempt: beginOrganizerAttempt,
    clearAttempts: (clientAddress) => organizerAttempts.delete(clientAddress),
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

    const response = await worker.fetch(new Request(target, options), {
      ...env,
      LOCAL_CLIENT: req.socket.remoteAddress,
    });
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

function listen(portToBind) {
  return new Promise((resolve, reject) => {
    function onError(error) {
      server.off("listening", onListening);
      reject(error);
    }
    function onListening() {
      server.off("error", onError);
      resolve();
    }
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(portToBind, host);
  });
}

const savedPortFile = join(dataDirectory, "server-port");
const savedPort = autoPort && !preview
  ? Number(await readFile(savedPortFile, "utf8").catch(() => ""))
  : 0;
const preferredPort = autoPort
  ? (Number.isInteger(savedPort) && savedPort > 0 && savedPort <= 65535 ? savedPort : 0)
  : port;
try {
  await listen(preferredPort);
} catch (error) {
  if (!autoPort || preferredPort === 0 || !["EADDRINUSE", "EACCES"].includes(error.code)) throw error;
  await listen(0);
}

const boundPort = server.address().port;
if (autoPort && !preview && boundPort !== savedPort) {
  await writeFile(savedPortFile, String(boundPort), { mode: 0o600 }).catch((error) => {
    console.warn("Could not remember the ceremony port:", error.message);
  });
}
console.log("Local: " + scheme + "://127.0.0.1:" + boundPort + "/control");
console.log("Organizer code: " + organizerCode);
if (lan) {
  try {
    for (const address of Object.values(networkInterfaces()).flat()) {
      if (address.family === "IPv4" && !address.internal) {
        console.log("Tablet: " + scheme + "://" + address.address + ":" + boundPort + "/control");
      }
    }
  } catch (error) {
    console.warn("Could not list local network adapters:", error.message);
  }
}
