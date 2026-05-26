#!/usr/bin/env node
// Smoke test: spawns the MCP server as a subprocess over stdio and exercises
// the protocol just enough to verify tool registration. Does NOT call any
// tools that hit the OpenHands API — those are tested separately.
//
// Usage: OPENHANDS_BASE_URL=http://100.87.211.76:3000 node scripts/smoke.mjs

import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const entry = resolve(__dirname, "..", "dist", "index.js");

if (!process.env.OPENHANDS_BASE_URL) {
  console.error("OPENHANDS_BASE_URL is required");
  process.exit(2);
}

const child = spawn("node", [entry], {
  stdio: ["pipe", "pipe", "inherit"],
  env: { ...process.env },
});

const send = (msg) => {
  child.stdin.write(JSON.stringify(msg) + "\n");
};

let buffer = "";
const pending = new Map();
let nextId = 1;

child.stdout.on("data", (chunk) => {
  buffer += chunk.toString("utf8");
  let nl;
  while ((nl = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, nl).trim();
    buffer = buffer.slice(nl + 1);
    if (!line) continue;
    let parsed;
    try {
      parsed = JSON.parse(line);
    } catch (e) {
      console.error("[smoke] non-JSON line from server:", line);
      continue;
    }
    if (parsed.id !== undefined && pending.has(parsed.id)) {
      pending.get(parsed.id)(parsed);
      pending.delete(parsed.id);
    } else {
      console.log("[smoke] unmatched notification:", parsed);
    }
  }
});

const call = (method, params) =>
  new Promise((resolveFn) => {
    const id = nextId++;
    pending.set(id, resolveFn);
    send({ jsonrpc: "2.0", id, method, params });
  });

const main = async () => {
  // 1. initialize
  const init = await call("initialize", {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "smoke", version: "0" },
  });
  console.log("[smoke] initialize:", JSON.stringify(init.result?.serverInfo));

  send({ jsonrpc: "2.0", method: "notifications/initialized" });

  // 2. list tools
  const tools = await call("tools/list", {});
  const list = tools.result?.tools ?? [];
  console.log(`[smoke] tools/list: ${list.length} tools`);
  for (const t of list) console.log(`  - ${t.name}: ${(t.description ?? "").slice(0, 70)}`);

  child.kill("SIGTERM");
  process.exit(list.length >= 6 ? 0 : 1);
};

main().catch((err) => {
  console.error("[smoke] error:", err);
  child.kill("SIGTERM");
  process.exit(2);
});
