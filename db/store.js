"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const PROJECTS_FILE = path.join(ROOT, "data", "projects.json");
const PLATFORM_FILE = path.join(ROOT, "data", "platform.json");
const TABLES = new Set([
  "tenants", "sites", "users", "roles", "permissions", "pages", "posts", "projects",
  "services", "products", "media_library", "comments", "reports", "blocked_words",
  "ratings", "notifications", "notification_preferences", "backups", "system_settings",
  "site_settings", "audit_logs", "plugins", "licenses", "plugin_logs", "plugin_versions",
  "subscriptions", "plans", "invoices", "payments", "coupons", "taxes",
  "page_builder_layouts", "ai_providers", "ai_usage", "ai_conversations", "ai_tasks",
  "scheduled_posts",
]);

let pool = null;
let initialized = false;
let fallbackWriteQueue = Promise.resolve();

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return fallback;
    throw error;
  }
}

async function writeJson(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  await fs.writeFile(temporary, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
  await fs.rename(temporary, file);
}

async function init() {
  if (initialized) return;
  initialized = true;
  if (!process.env.DATABASE_URL) {
    console.log("DATABASE_URL is not configured; using local JSON storage.");
    return;
  }
  try {
    const { Pool } = require("pg");
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.PGSSL === "disable" ? false : { rejectUnauthorized: true },
      max: 5,
      connectionTimeoutMillis: 5_000,
    });
    await pool.query(await fs.readFile(path.join(__dirname, "schema.sql"), "utf8"));
    console.log("PostgreSQL storage connected.");
  } catch (error) {
    if (pool) await pool.end().catch(() => {});
    pool = null;
    console.error("PostgreSQL unavailable; continuing with local JSON storage:", error.message);
  }
}

function assertTable(table) {
  if (!TABLES.has(table)) throw Object.assign(new Error("Unknown platform resource."), { status: 404 });
}

async function readFallback(table) {
  if (table === "projects") {
    const projects = await readJson(PROJECTS_FILE, []);
    return Array.isArray(projects) ? projects : [];
  }
  const store = await readJson(PLATFORM_FILE, {});
  return Array.isArray(store[table]) ? store[table] : [];
}

async function writeFallback(table, records) {
  if (table === "projects") return writeJson(PROJECTS_FILE, records);
  const store = await readJson(PLATFORM_FILE, {});
  store[table] = records;
  return writeJson(PLATFORM_FILE, store);
}

function updateFallback(table, update) {
  const operation = fallbackWriteQueue.then(async () => {
    const records = await readFallback(table);
    const next = update(records);
    await writeFallback(table, next);
    return next;
  });
  fallbackWriteQueue = operation.catch(() => {});
  return operation;
}

async function list(table) {
  assertTable(table);
  await init();
  if (pool) {
    const result = await pool.query(`SELECT id, data, created_at, updated_at FROM ${table} ORDER BY updated_at DESC`);
    return result.rows.map((row) => ({ id: row.id, ...row.data, createdAt: row.created_at, updatedAt: row.updated_at }));
  }
  return readFallback(table);
}

async function save(table, record) {
  assertTable(table);
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    throw Object.assign(new Error("Resource must be a JSON object."), { status: 400 });
  }
  const id = typeof record.id === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(record.id)
    ? record.id
    : require("node:crypto").randomUUID();
  const data = { ...record, id };
  delete data.createdAt;
  delete data.updatedAt;
  await init();
  if (pool) {
    await pool.query(
      `INSERT INTO ${table} (id, data, updated_at) VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
      [id, JSON.stringify(data)]
    );
    return { ...data };
  }
  await updateFallback(table, (records) => {
    const index = records.findIndex((item) => item.id === id);
    if (index === -1) records.unshift(data);
    else records[index] = data;
    return records;
  });
  return data;
}

async function remove(table, id) {
  assertTable(table);
  await init();
  if (pool) {
    const result = await pool.query(`DELETE FROM ${table} WHERE id = $1`, [id]);
    return result.rowCount > 0;
  }
  let removed = false;
  await updateFallback(table, (records) => {
    const filtered = records.filter((record) => record.id !== id);
    removed = filtered.length !== records.length;
    return removed ? filtered : records;
  });
  return removed;
}

module.exports = { init, list, save, remove, tables: [...TABLES], mode: () => pool ? "postgresql" : "json" };
