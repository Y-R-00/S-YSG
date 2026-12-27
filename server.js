const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const net = require("node:net");
const crypto = require("node:crypto");
const store = require("./db/store");

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 3000;
const PROVIDERS = [
  {
    name: "OpenRouter",
    key: "OPENROUTER_API_KEY",
    url: "https://openrouter.ai/api/v1/chat/completions",
    model: "openrouter/auto",
    kind: "openai",
  },
  {
    name: "Anthropic",
    key: "ANTHROPIC_API_KEY",
    url: "https://api.anthropic.com/v1/messages",
    model: "claude-3-5-haiku-latest",
    kind: "anthropic",
  },
  {
    name: "Gemini",
    key: "GEMINI_API_KEY",
    url: "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent",
    model: "gemini-2.0-flash",
    kind: "gemini",
  },
  {
    name: "Groq",
    key: "GROQ_API_KEY",
    url: "https://api.groq.com/openai/v1/chat/completions",
    model: "llama-3.3-70b-versatile",
    kind: "openai",
  },
  {
    name: "DeepSeek",
    key: "DEEPSEEK_API_KEY",
    url: "https://api.deepseek.com/chat/completions",
    model: "deepseek-chat",
    kind: "openai",
  },
  {
    name: "xAI",
    key: "XAI_API_KEY",
    url: "https://api.x.ai/v1/chat/completions",
    model: "grok-2-latest",
    kind: "openai",
  },
  {
    name: "Mistral",
    key: "MISTRAL_API_KEY",
    url: "https://api.mistral.ai/v1/chat/completions",
    model: "mistral-small-latest",
    kind: "openai",
  },
];

const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".gif": "image/gif",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".mp4": "video/mp4",
  ".pdf": "application/pdf",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".zip": "application/zip",
  ".webp": "image/webp",
};

const rateLimits = new Map();
let maintenanceMode = process.env.MAINTENANCE_MODE === "true";
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const UPLOAD_TYPES = new Map([
  ["image/jpeg", ".jpg"], ["image/png", ".png"], ["image/webp", ".webp"], ["image/gif", ".gif"],
  ["video/mp4", ".mp4"], ["audio/mpeg", ".mp3"], ["audio/mp4", ".m4a"],
  ["application/pdf", ".pdf"], ["application/zip", ".zip"],
]);

function secureEqual(left, right) {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function signToken(payload) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto.createHmac("sha256", process.env.JWT_SECRET).update(encoded).digest("base64url");
  return `${encoded}.${signature}`;
}

function verifyToken(request) {
  const token = request.headers.authorization?.match(/^Bearer ([A-Za-z0-9_.-]+)$/)?.[1];
  if (!token || !process.env.JWT_SECRET) return false;
  const [encoded, signature] = token.split(".");
  if (!encoded || !signature) return false;
  const expected = crypto.createHmac("sha256", process.env.JWT_SECRET).update(encoded).digest("base64url");
  if (!secureEqual(signature, expected)) return false;
  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    return payload.exp > Date.now() && payload.email === process.env.ADMIN_EMAIL;
  } catch {
    return false;
  }
}

function requireAdmin(request, response) {
  if (!verifyToken(request)) {
    jsonResponse(response, 401, { error: "Admin authentication required." });
    return false;
  }
  return true;
}

function readRawBody(request, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(Object.assign(new Error("Uploaded file is too large."), { status: 413 }));
        request.resume();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => resolve(Buffer.concat(chunks)));
    request.on("error", reject);
  });
}

async function handlePlatformApi(request, response, url) {
  if (request.method === "POST" && url.pathname === "/api/admin/login") {
    if (!rateLimit(request, response, 10)) return true;
    const body = await readBody(request, 8_000);
    if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD || (process.env.JWT_SECRET || "").length < 32) {
      jsonResponse(response, 503, { error: "Admin login requires ADMIN_EMAIL, ADMIN_PASSWORD, and a JWT_SECRET of at least 32 characters." });
      return true;
    }
    if (!secureEqual(body.email || "", process.env.ADMIN_EMAIL) || !secureEqual(body.password || "", process.env.ADMIN_PASSWORD)) {
      jsonResponse(response, 401, { error: "Invalid email or password." });
      return true;
    }
    jsonResponse(response, 200, {
      token: signToken({ email: process.env.ADMIN_EMAIL, exp: Date.now() + 12 * 60 * 60 * 1000 }),
      email: process.env.ADMIN_EMAIL,
    });
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/projects") {
    const projects = await store.list("projects");
    jsonResponse(response, 200, projects.filter((project) =>
      (!project.tenantId || project.tenantId === "main") && (!project.status || project.status === "published")
    ));
    return true;
  }

  if (url.pathname.startsWith("/api/admin/")) {
    if (!requireAdmin(request, response)) return true;
    if (request.method === "GET" && url.pathname === "/api/admin/session") {
      jsonResponse(response, 200, { email: process.env.ADMIN_EMAIL, resources: store.tables });
      return true;
    }
    if (url.pathname === "/api/admin/health" && request.method === "GET") {
      jsonResponse(response, 200, {
        status: "ok", storage: store.mode(),
        uptimeSeconds: Math.round(process.uptime()), node: process.version,
        aiProviders: providerStatus(), maintenance: maintenanceMode,
      });
      return true;
    }
    if (url.pathname === "/api/admin/maintenance" && request.method === "PUT") {
      const body = await readBody(request, 8_000);
      maintenanceMode = Boolean(body.enabled);
      await store.save("system_settings", { id: "maintenance-mode", enabled: maintenanceMode });
      jsonResponse(response, 200, { enabled: maintenanceMode });
      return true;
    }
    if (url.pathname === "/api/admin/search" && request.method === "GET") {
      const query = (url.searchParams.get("q") || "").trim().toLowerCase();
      if (query.length < 2 || query.length > 100) {
        jsonResponse(response, 400, { error: "Search query must be between 2 and 100 characters." });
        return true;
      }
      const tenantId = url.searchParams.get("tenantId") || "main";
      const groups = await Promise.all(store.tables.map(async (table) => ({
        table,
        records: await store.list(table),
      })));
      const results = groups.flatMap(({ table, records }) => records
        .filter((record) =>
          (tenantId === "main" ? (!record.tenantId || record.tenantId === "main") : record.tenantId === tenantId) &&
          JSON.stringify(record).toLowerCase().includes(query)
        )
        .map((record) => ({
          table, id: record.id,
          title: record.name || record.title || record.content || record.email || record.action || record.id,
          detail: record.description || record.message || record.status || "",
        })))
        .slice(0, 20);
      jsonResponse(response, 200, { results });
      return true;
    }
    if (url.pathname === "/api/admin/upload" && request.method === "POST") {
      const type = String(request.headers["content-type"] || "").split(";")[0].toLowerCase();
      const extension = UPLOAD_TYPES.get(type);
      if (!extension) {
        jsonResponse(response, 415, { error: "Unsupported upload type. Use an image, MP4, MP3, M4A, PDF, or ZIP." });
        return true;
      }
      const content = await readRawBody(request, MAX_UPLOAD_BYTES);
      if (!content.length) {
        jsonResponse(response, 400, { error: "Choose a file before uploading." });
        return true;
      }
      const name = `${crypto.randomUUID()}${extension}`;
      const directory = path.join(ROOT, "uploads");
      await fs.promises.mkdir(directory, { recursive: true });
      await fs.promises.writeFile(path.join(directory, name), content, { flag: "wx", mode: 0o644 });
      const record = await store.save("media_library", {
        id: crypto.randomUUID(), name, type, size: content.length, url: `/uploads/${name}`,
      });
      jsonResponse(response, 201, record);
      return true;
    }
    const resourceMatch = url.pathname.match(/^\/api\/admin\/resources\/([a-z_]+)(?:\/([A-Za-z0-9_-]{1,100}))?$/);
    if (resourceMatch) {
      const [, table, id] = resourceMatch;
      if (!store.tables.includes(table)) {
        jsonResponse(response, 404, { error: "Unknown platform resource." });
        return true;
      }
      if (request.method === "GET") {
        const tenantId = url.searchParams.get("tenantId") || "main";
        const allRecords = await store.list(table);
        const records = allRecords.filter((record) =>
          tenantId === "main" ? (!record.tenantId || record.tenantId === "main") : record.tenantId === tenantId
        );
        const record = id ? records.find((item) => item.id === id) : null;
        if (id && !record) jsonResponse(response, 404, { error: "Resource not found." });
        else jsonResponse(response, 200, id ? record : records);
        return true;
      }
      if (request.method === "POST" && !id) {
        const saved = await store.save(table, await readBody(request, 1_000_000));
        await store.save("audit_logs", { action: "create", resource: table, resourceId: saved.id, actor: process.env.ADMIN_EMAIL });
        jsonResponse(response, 201, saved);
        return true;
      }
      if (request.method === "PUT" && id) {
        const body = await readBody(request, 1_000_000);
        const saved = await store.save(table, { ...body, id });
        await store.save("audit_logs", { action: "update", resource: table, resourceId: id, actor: process.env.ADMIN_EMAIL });
        jsonResponse(response, 200, saved);
        return true;
      }
      if (request.method === "DELETE" && id) {
        const removed = await store.remove(table, id);
        if (!removed) {
          jsonResponse(response, 404, { error: "Resource not found." });
          return true;
        }
        await store.save("audit_logs", { action: "delete", resource: table, resourceId: id, actor: process.env.ADMIN_EMAIL });
        jsonResponse(response, 200, { deleted: true });
        return true;
      }
      response.writeHead(405, { Allow: "GET, POST, PUT, DELETE" });
      response.end();
      return true;
    }
    jsonResponse(response, 404, { error: "Admin API route not found." });
    return true;
  }
  return false;
}

function jsonResponse(response, status, data) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(JSON.stringify(data));
}

function readBody(request, maxBytes = 32_000) {
  return new Promise((resolve, reject) => {
    let body = "";
    let size = 0;
    request.setEncoding("utf8");
    request.on("data", (chunk) => {
      size += Buffer.byteLength(chunk);
      if (size > maxBytes) {
        reject(Object.assign(new Error("Request body is too large"), { status: 413 }));
        request.resume();
        return;
      }
      body += chunk;
    });
    request.on("end", () => {
      if (!body) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(Object.assign(new Error("Request body must be valid JSON"), { status: 400 }));
      }
    });
    request.on("error", reject);
  });
}

function rateLimit(request, response, limit = 20) {
  const now = Date.now();
  const address = request.socket.remoteAddress || "unknown";
  let entry = rateLimits.get(address);
  if (!entry || entry.resetAt < now) {
    entry = { count: 0, resetAt: now + 60_000 };
    rateLimits.set(address, entry);
  }
  entry.count += 1;
  if (rateLimits.size > 5_000) {
    for (const [key, value] of rateLimits) {
      if (value.resetAt < now) rateLimits.delete(key);
    }
  }
  if (entry.count > limit) {
    jsonResponse(response, 429, { error: "Rate limit exceeded. Please wait a minute and try again." });
    return false;
  }
  return true;
}

function providerStatus() {
  return PROVIDERS.filter((provider) => process.env[provider.key]).map((provider) => provider.name);
}

function decodeProviderReply(provider, payload) {
  if (provider.kind === "anthropic") {
    return (payload.content || [])
      .filter((item) => item.type === "text")
      .map((item) => item.text)
      .join("\n")
      .trim();
  }
  if (provider.kind === "gemini") {
    return (payload.candidates?.[0]?.content?.parts || [])
      .map((part) => part.text || "")
      .join("\n")
      .trim();
  }
  return payload.choices?.[0]?.message?.content?.trim() || "";
}

async function askProvider(provider, messages) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25_000);
  const systemText =
    "You are the helpful portfolio assistant for SHAHEEN - YS, a bilingual Arabic and English creative developer portfolio. " +
    "Answer clearly and concisely. Never claim to publish projects or deploy changes unless the user uses the secured Telegram admin bot.";
  const conversation = messages.slice(-12);
  let url = provider.url;
  let headers = { "Content-Type": "application/json" };
  let body;

  if (provider.kind === "anthropic") {
    headers = {
      ...headers,
      "x-api-key": process.env[provider.key],
      "anthropic-version": "2023-06-01",
    };
    body = {
      model: provider.model,
      max_tokens: 1200,
      system: systemText,
      messages: conversation.map(({ role, content }) => ({ role, content })),
    };
  } else if (provider.kind === "gemini") {
    headers["x-goog-api-key"] = process.env[provider.key];
    body = {
      systemInstruction: { parts: [{ text: systemText }] },
      contents: conversation.map(({ role, content }) => ({
        role: role === "assistant" ? "model" : "user",
        parts: [{ text: content }],
      })),
      generationConfig: { maxOutputTokens: 1200 },
    };
  } else {
    headers.Authorization = `Bearer ${process.env[provider.key]}`;
    body = {
      model: provider.model,
      messages: [{ role: "system", content: systemText }, ...conversation],
      max_tokens: 1200,
      temperature: 0.6,
    };
  }

  try {
    const result = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!result.ok) {
      throw new Error(`Provider returned ${result.status}`);
    }
    const reply = decodeProviderReply(provider, await result.json());
    if (!reply) throw new Error("Provider returned an empty response");
    return reply;
  } finally {
    clearTimeout(timeout);
  }
}

async function agentReply(messages) {
  const available = PROVIDERS.filter((provider) => process.env[provider.key]);
  if (available.length === 0) {
    throw Object.assign(
      new Error("AI chat is not configured yet. Add at least one supported AI provider key in Railway Variables."),
      { status: 503 }
    );
  }
  const errors = [];
  for (const provider of available) {
    try {
      return { reply: await askProvider(provider, messages), provider: provider.name };
    } catch (error) {
      console.error(`AI provider ${provider.name} failed:`, error.message);
      errors.push(provider.name);
    }
  }
  throw Object.assign(
    new Error(`All configured AI providers are temporarily unavailable (${errors.join(", ")}). Try again shortly.`),
    { status: 502 }
  );
}

function isPublicWebUrl(value) {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (!["http:", "https:"].includes(url.protocol)) return false;
    if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return false;
    if (net.isIP(host) === 6 && !/^2(?!001:db8:)[0-9a-f]{3}:/i.test(host)) return false;
    if (host === "169.254.169.254" || host === "100.100.100.200") return false;
    if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host)) return false;
    const private172 = host.match(/^172\.(\d+)\./);
    if (private172 && Number(private172[1]) >= 16 && Number(private172[1]) <= 31) return false;
    return true;
  } catch {
    return false;
  }
}

async function searchWeb(query) {
  if (typeof query !== "string" || query.trim().length < 2 || query.length > 500) {
    throw Object.assign(new Error("Search query must be between 2 and 500 characters."), { status: 400 });
  }
  const text = query.trim();

  if (process.env.TAVILY_API_KEY) {
    const result = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ api_key: process.env.TAVILY_API_KEY, query: text, max_results: 5 }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!result.ok) throw new Error(`Tavily returned ${result.status}`);
    const data = await result.json();
    return (data.results || []).map(({ title, url, content }) => ({ title, url, snippet: content }));
  }

  if (process.env.EXA_API_KEY) {
    const result = await fetch("https://api.exa.ai/search", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": process.env.EXA_API_KEY },
      body: JSON.stringify({ query: text, numResults: 5, contents: { text: { maxCharacters: 800 } } }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!result.ok) throw new Error(`Exa returned ${result.status}`);
    const data = await result.json();
    return (data.results || []).map(({ title, url, text: snippet }) => ({ title, url, snippet }));
  }

  if (process.env.GOOGLE_SEARCH_API_KEY && process.env.GOOGLE_SEARCH_ENGINE_ID) {
    const url = new URL("https://www.googleapis.com/customsearch/v1");
    url.search = new URLSearchParams({
      key: process.env.GOOGLE_SEARCH_API_KEY,
      cx: process.env.GOOGLE_SEARCH_ENGINE_ID,
      q: text,
      num: "5",
    });
    const result = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    if (!result.ok) throw new Error(`Google Search returned ${result.status}`);
    const data = await result.json();
    return (data.items || []).map(({ title, link, snippet }) => ({ title, url: link, snippet }));
  }

  throw Object.assign(
    new Error("Web search is not configured. Add TAVILY_API_KEY, EXA_API_KEY, or both Google Search keys."),
    { status: 503 }
  );
}

async function scrapeUrl(url) {
  if (!process.env.FIRECRAWL_API_KEY) {
    throw Object.assign(new Error("Scraping is unavailable until FIRECRAWL_API_KEY is configured."), { status: 503 });
  }
  if (!isPublicWebUrl(url)) {
    throw Object.assign(new Error("Only public HTTP or HTTPS URLs can be scraped."), { status: 400 });
  }
  const result = await fetch("https://api.firecrawl.dev/v1/scrape", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.FIRECRAWL_API_KEY}`,
    },
    body: JSON.stringify({ url, formats: ["markdown"] }),
    signal: AbortSignal.timeout(25_000),
  });
  if (!result.ok) throw Object.assign(new Error(`Scraping provider returned ${result.status}.`), { status: 502 });
  const data = await result.json();
  return { title: data.data?.metadata?.title || "", markdown: data.data?.markdown || "" };
}

async function synthesizeSpeech(text) {
  if (!process.env.ELEVENLABS_API_KEY) {
    throw Object.assign(new Error("Voice is unavailable until ELEVENLABS_API_KEY is configured."), { status: 503 });
  }
  if (typeof text !== "string" || text.trim().length < 1 || text.length > 2_000) {
    throw Object.assign(new Error("Text must be between 1 and 2,000 characters."), { status: 400 });
  }
  const voiceId = /^[A-Za-z0-9_-]{1,64}$/.test(process.env.ELEVENLABS_VOICE_ID || "")
    ? process.env.ELEVENLABS_VOICE_ID
    : "EXAVITQu4vr4xnSDxMaL";
  const result = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "xi-api-key": process.env.ELEVENLABS_API_KEY,
      Accept: "audio/mpeg",
    },
    body: JSON.stringify({ text: text.trim(), model_id: "eleven_multilingual_v2" }),
    signal: AbortSignal.timeout(25_000),
  });
  if (!result.ok) throw Object.assign(new Error(`Voice provider returned ${result.status}.`), { status: 502 });
  return Buffer.from(await result.arrayBuffer());
}

function allowedAdminChat(chatId) {
  return Boolean(process.env.TELEGRAM_ADMIN_CHAT_ID) &&
    String(chatId) === String(process.env.TELEGRAM_ADMIN_CHAT_ID);
}

async function telegramCall(method, payload) {
  if (!process.env.TELEGRAM_BOT_TOKEN) return;
  const response = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Telegram ${method} returned ${response.status}`);
}

function validateProject(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Project must be a JSON object.");
  }
  const { id, name, image, description, link, tags = [] } = input;
  if (
    typeof id !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(id) ||
    typeof name !== "string" || name.trim().length < 1 || name.length > 120 ||
    typeof image !== "string" || !isPublicWebUrl(image) ||
    typeof description !== "string" || description.trim().length < 1 || description.length > 2_000 ||
    typeof link !== "string" || !isPublicWebUrl(link) ||
    !Array.isArray(tags) || tags.length > 12 ||
    tags.some((tag) => typeof tag !== "string" || tag.length > 40)
  ) {
    throw new Error("Project requires a safe id, name, public image/link URLs, description, and up to 12 string tags.");
  }
  return { id, name: name.trim(), image, description: description.trim(), link, tags };
}

async function publishProject(project, mode) {
  const token = process.env.GITHUB_TOKEN;
  const repository = process.env.GITHUB_REPOSITORY || "Y-R-00/S-YSG";
  const branch = process.env.GITHUB_BRANCH || "main";
  if (!token) {
    throw Object.assign(
      new Error("Project publishing is disabled. Configure GITHUB_TOKEN with repository Contents write permission."),
      { status: 503 }
    );
  }
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository) || !/^[A-Za-z0-9._/-]+$/.test(branch)) {
    throw new Error("GITHUB_REPOSITORY or GITHUB_BRANCH is invalid.");
  }

  const apiUrl = `https://api.github.com/repos/${repository}/contents/data/projects.json?ref=${encodeURIComponent(branch)}`;
  const headers = {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "shaheen-ys-telegram-publisher",
  };
  const current = await fetch(apiUrl, { headers, signal: AbortSignal.timeout(15_000) });
  if (!current.ok) throw Object.assign(new Error(`GitHub content lookup returned ${current.status}.`), { status: 502 });
  const file = await current.json();
  const projects = JSON.parse(Buffer.from(file.content.replace(/\s/g, ""), "base64").toString("utf8"));
  if (!Array.isArray(projects)) throw new Error("The repository projects.json file must contain an array.");

  const position = projects.findIndex((item) => item.id === project.id);
  if (mode === "add" && position !== -1) throw new Error(`Project id ${project.id} already exists.`);
  if (mode === "update" && position === -1) throw new Error(`Project id ${project.id} was not found.`);
  if (position === -1) projects.push(project);
  else projects[position] = project;

  const title = project.name.replace(/[\r\n]/g, " ").slice(0, 80);
  const content = Buffer.from(`${JSON.stringify(projects, null, 2)}\n`).toString("base64");
  const update = await fetch(`https://api.github.com/repos/${repository}/contents/data/projects.json`, {
    method: "PUT",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      message: `${mode === "add" ? "feat" : "fix"}(projects): ${mode === "add" ? "✨ add" : "🐛 update"} ${title}`,
      content,
      sha: file.sha,
      branch,
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!update.ok) throw Object.assign(new Error(`GitHub publish returned ${update.status}.`), { status: 502 });

  if (process.env.RAILWAY_DEPLOY_HOOK_URL) {
    try {
      await fetch(process.env.RAILWAY_DEPLOY_HOOK_URL, {
        method: "POST",
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      console.error("Railway deploy hook failed after GitHub publish:", error.message);
    }
  }
  return { action: mode, id: project.id, repository, branch };
}

async function handleTelegramUpdate(update) {
  const message = update.message;
  const chatId = message?.chat?.id;
  if (!chatId || !message.text) return;
  if (!allowedAdminChat(chatId)) {
    console.warn("Rejected Telegram command from an unapproved chat.");
    return;
  }

  const [command, ...parts] = message.text.trim().split(/\s+/);
  const argument = parts.join(" ");
  let reply;

  try {
    if (command === "/start" || command === "/help") {
      reply = "SHAHEEN portfolio publisher\n/status — configuration status\n/projects — list projects\n/add_project {JSON} — publish a project\n/update_project <id> {JSON} — update a project\n/deploy — trigger Railway deploy hook";
    } else if (command === "/status") {
      reply = `Server: online\nAI providers: ${providerStatus().join(", ") || "none configured"}\nGitHub publishing: ${process.env.GITHUB_TOKEN ? "enabled" : "disabled"}\nRailway deploy hook: ${process.env.RAILWAY_DEPLOY_HOOK_URL ? "enabled" : "not configured"}`;
      if (process.env.GITHUB_TOKEN) {
        const repository = process.env.GITHUB_REPOSITORY || "Y-R-00/S-YSG";
        const statusResponse = await fetch(
          `https://api.github.com/repos/${repository}/actions/runs?per_page=1`,
          {
            headers: {
              Accept: "application/vnd.github+json",
              Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
              "X-GitHub-Api-Version": "2022-11-28",
            },
            signal: AbortSignal.timeout(10_000),
          }
        );
        if (statusResponse.ok) {
          const data = await statusResponse.json();
          const run = data.workflow_runs?.[0];
          if (run) reply += `\nLatest workflow: ${run.name} — ${run.status}${run.conclusion ? ` (${run.conclusion})` : ""}`;
        }
      }
    } else if (command === "/projects") {
      const contents = await fetch(
        `https://raw.githubusercontent.com/${process.env.GITHUB_REPOSITORY || "Y-R-00/S-YSG"}/${encodeURIComponent(process.env.GITHUB_BRANCH || "main")}/data/projects.json`,
        { signal: AbortSignal.timeout(10_000) }
      );
      if (!contents.ok) throw new Error("Unable to read the current project list.");
      const projects = await contents.json();
      reply = projects.map((project) => `${project.id}: ${project.name}`).join("\n") || "No projects found.";
    } else if (command === "/add_project") {
      const result = await publishProject(validateProject(JSON.parse(argument)), "add");
      reply = `Project ${result.id} published to ${result.repository}@${result.branch}. Railway will deploy from the updated branch.`;
    } else if (command === "/update_project") {
      const match = argument.match(/^([A-Za-z0-9_-]{1,64})\s+(.+)$/s);
      if (!match) throw new Error("Usage: /update_project <id> {JSON}");
      const project = validateProject(JSON.parse(match[2]));
      if (project.id !== match[1]) throw new Error("The project id in the JSON must match the requested id.");
      const result = await publishProject(project, "update");
      reply = `Project ${result.id} updated in ${result.repository}@${result.branch}. Railway will deploy from the updated branch.`;
    } else if (command === "/deploy") {
      if (!process.env.RAILWAY_DEPLOY_HOOK_URL) {
        throw new Error("RAILWAY_DEPLOY_HOOK_URL is not configured. Pushes to the configured GitHub branch deploy automatically.");
      }
      const result = await fetch(process.env.RAILWAY_DEPLOY_HOOK_URL, {
        method: "POST",
        signal: AbortSignal.timeout(10_000),
      });
      if (!result.ok) throw new Error(`Railway deploy hook returned ${result.status}.`);
      reply = "Railway deployment trigger accepted.";
    } else {
      reply = "Unknown command. Send /help to see available commands.";
    }
  } catch (error) {
    console.error("Telegram admin command failed:", error.message);
    reply = `Command failed: ${error.message}`;
  }

  await telegramCall("sendMessage", { chat_id: chatId, text: reply.slice(0, 4000) });
}

async function handleApi(request, response, url) {
  if (maintenanceMode && !["/api/health"].includes(url.pathname)) {
    if (!url.pathname.startsWith("/api/admin/")) {
      jsonResponse(response, 503, { error: "Site maintenance in progress." });
      return;
    }
  }
  if (await handlePlatformApi(request, response, url)) return;

  if (request.method === "GET" && url.pathname === "/api/health") {
    jsonResponse(response, 200, {
      status: "ok",
      ai: { available: providerStatus().length > 0, providers: providerStatus() },
      tools: {
        search: Boolean(
          process.env.TAVILY_API_KEY ||
          process.env.EXA_API_KEY ||
          (process.env.GOOGLE_SEARCH_API_KEY && process.env.GOOGLE_SEARCH_ENGINE_ID)
        ),
        scrape: Boolean(process.env.FIRECRAWL_API_KEY),
        voice: Boolean(process.env.ELEVENLABS_API_KEY),
      },
      telegram: Boolean(
        process.env.TELEGRAM_BOT_TOKEN &&
        process.env.TELEGRAM_ADMIN_CHAT_ID &&
        process.env.TELEGRAM_WEBHOOK_SECRET
      ),
      publishing: Boolean(process.env.GITHUB_TOKEN),
    });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/agent") {
    if (!rateLimit(request, response, 20)) return;
    const body = await readBody(request);
    const messages = body?.messages;
    if (
      !Array.isArray(messages) ||
      messages.length < 1 ||
      messages.length > 12 ||
      messages.some((message) =>
        !message ||
        !["user", "assistant"].includes(message.role) ||
        typeof message.content !== "string" ||
        message.content.length > 4_000
      ) ||
      messages[messages.length - 1].role !== "user"
    ) {
      jsonResponse(response, 400, { error: "Send between 1 and 12 valid user/assistant messages." });
      return;
    }
    const lastMessage = messages[messages.length - 1].content;
    if (/^(search|ابحث)\s*[:：]/i.test(lastMessage)) {
      const results = await searchWeb(lastMessage.replace(/^(search|ابحث)\s*[:：]/i, "").trim());
      messages[messages.length - 1].content += `\n\nWeb search results:\n${JSON.stringify(results)}`;
    } else if (/^(scrape|استخرج)\s*[:：]/i.test(lastMessage)) {
      const target = lastMessage.replace(/^(scrape|استخرج)\s*[:：]/i, "").trim();
      const result = await scrapeUrl(target);
      messages[messages.length - 1].content += `\n\nScraped page (${result.title}):\n${result.markdown.slice(0, 8_000)}`;
    }
    jsonResponse(response, 200, await agentReply(messages));
    return;
  }

  if (request.method === "POST" && ["/api/search", "/api/tools/search"].includes(url.pathname)) {
    if (!rateLimit(request, response, 15)) return;
    const body = await readBody(request);
    jsonResponse(response, 200, { results: await searchWeb(body?.query) });
    return;
  }

  if (request.method === "POST" && ["/api/scrape", "/api/tools/scrape"].includes(url.pathname)) {
    if (!rateLimit(request, response, 10)) return;
    const body = await readBody(request);
    jsonResponse(response, 200, await scrapeUrl(body?.url));
    return;
  }

  if (request.method === "POST" && ["/api/tts", "/api/tools/voice"].includes(url.pathname)) {
    if (!rateLimit(request, response, 10)) return;
    const body = await readBody(request, 8_000);
    const audio = await synthesizeSpeech(body?.text);
    response.writeHead(200, {
      "Content-Type": "audio/mpeg",
      "Content-Length": audio.length,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    response.end(audio);
    return;
  }

  if (url.pathname === "/api/telegram/webhook" && request.method === "POST") {
    if (!process.env.TELEGRAM_BOT_TOKEN || !process.env.TELEGRAM_ADMIN_CHAT_ID || !process.env.TELEGRAM_WEBHOOK_SECRET) {
      jsonResponse(response, 503, { error: "Telegram webhook is not configured." });
      return;
    }
    if (
      request.headers["x-telegram-bot-api-secret-token"] !== process.env.TELEGRAM_WEBHOOK_SECRET
    ) {
      jsonResponse(response, 401, { error: "Invalid Telegram webhook secret." });
      return;
    }
    const update = await readBody(request, 64_000);
    jsonResponse(response, 200, { ok: true });
    handleTelegramUpdate(update).catch((error) => {
      console.error("Telegram update failed:", error.message);
    });
    return;
  }

  jsonResponse(response, 404, { error: "API route not found." });
}

function serveStatic(request, response, url) {
  if (!["GET", "HEAD"].includes(request.method)) {
    response.writeHead(405, { Allow: "GET, HEAD" });
    response.end();
    return;
  }

  let requested;
  try {
    requested = decodeURIComponent(url.pathname);
  } catch {
    response.writeHead(400);
    response.end("Bad request");
    return;
  }

  if (requested === "/") requested = "/index.html";
  if (requested === "/admin" || requested === "/admin/") requested = "/admin.html";
  const adminAssets = ["/admin.html", "/css/admin.css", "/js/admin.js"];
  if (maintenanceMode && !adminAssets.includes(requested)) {
    response.writeHead(503, { "Content-Type": "text/html; charset=utf-8", "Retry-After": "300" });
    response.end("<!doctype html><title>Maintenance</title><h1>Site maintenance in progress</h1>");
    return;
  }
  const relative = path.normalize(requested).replace(/^[/\\]+/, "");
  const filePath = path.resolve(ROOT, relative);
  if (!filePath.startsWith(`${ROOT}${path.sep}`)) {
    response.writeHead(403);
    response.end("Forbidden");
    return;
  }

  const topLevel = relative.split(path.sep)[0];
  if (topLevel.startsWith(".") || ["node_modules", "db", "server.js", "package.json", "package-lock.json"].includes(topLevel)) {
    response.writeHead(404);
    response.end("Not found");
    return;
  }
  if (relative === "data/platform.json") {
    response.writeHead(404);
    response.end("Not found");
    return;
  }

  fs.stat(filePath, (error, stats) => {
    if (error || !stats.isFile()) {
      response.writeHead(404);
      response.end("Not found");
      return;
    }
    response.writeHead(200, {
      "Content-Type": MIME_TYPES[path.extname(filePath).toLowerCase()] || "application/octet-stream",
      "Content-Length": stats.size,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": [".html", ".css", ".js"].includes(path.extname(filePath).toLowerCase())
        ? "no-cache"
        : "public, max-age=300",
    });
    if (request.method === "HEAD") response.end();
    else fs.createReadStream(filePath).pipe(response);
  });
}

const server = http.createServer(async (request, response) => {
  const requestUrl = new URL(request.url, `http://${request.headers.host || "localhost"}`);
  try {
    if (requestUrl.pathname.startsWith("/api/")) {
      await handleApi(request, response, requestUrl);
    } else {
      serveStatic(request, response, requestUrl);
    }
  } catch (error) {
    const status = error.status || 500;
    if (status === 500) console.error("Request failed:", error);
    if (!response.headersSent) {
      jsonResponse(response, status, {
        error: status === 500 ? "The request could not be completed." : error.message,
      });
    } else {
      response.destroy();
    }
  }
});

async function processScheduledPosts() {
  const due = (await store.list("scheduled_posts")).filter((post) =>
    post.status !== "published" && post.publishAt && Date.parse(post.publishAt) <= Date.now()
  );
  for (const post of due) {
    const projectId = post.projectId || post.id;
    const project = (await store.list("projects")).find((item) => item.id === projectId);
    await store.save("projects", {
      ...(project || post),
      id: projectId,
      status: "published",
      publishedAt: new Date().toISOString(),
    });
    await store.save("scheduled_posts", { ...post, projectId, status: "published" });
  }
}

store.init()
  .then(async () => {
    const savedMode = (await store.list("system_settings")).find((setting) => setting.id === "maintenance-mode");
    if (savedMode) maintenanceMode = Boolean(savedMode.enabled);
    await processScheduledPosts();
    setInterval(() => {
      processScheduledPosts().catch((error) => console.error("Scheduled publishing failed:", error.message));
    }, 60_000).unref();
  })
  .catch((error) => console.error("Storage initialization failed:", error.message))
  .finally(() => {
    server.listen(PORT, "0.0.0.0", () => {
      console.log(`SHAHEEN - YS server listening on port ${PORT}`);
    });
  });

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
