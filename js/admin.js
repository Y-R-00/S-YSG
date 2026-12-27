(() => {
  "use strict";

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const labels = {
    dashboard: ["لوحة القيادة", "Dashboard", "نظرة موحدة على منصتك ومحتواك.", "A unified view of your platform and content."],
    projects: ["المشاريع والمحتوى", "Projects & content", "أنشئ المحتوى وجدوله وانشره.", "Create, schedule, and publish content."],
    comments: ["إدارة التعليقات والتفاعلات", "Comments & engagement", "راجع التعليقات والتقارير والكلمات المحظورة.", "Review comments, reports, and blocked words."],
    notifications: ["الإشعارات", "Notifications", "مركز الإشعارات وتفضيلات التنبيه.", "Notification center and delivery preferences."],
    plugins: ["الإضافات", "Plugins", "استكشف الإضافات وإدارة التراخيص والإصدارات.", "Explore plugins and manage licenses and versions."],
    api: ["مفاتيح API", "API keys", "حالة مزودي الذكاء الاصطناعي وأدوات التكامل.", "AI provider and integration status."],
    settings: ["الإعدادات", "Settings", "إعدادات المنصة ومساحات العمل.", "Platform settings and workspaces."],
    design: ["المظهر والتصميم", "Appearance & design", "أنشئ مخططات الصفحات بصرياً.", "Compose page layouts visually."],
    "site-settings": ["إعدادات الموقع", "Site settings", "هوية الموقع والعلامة التجارية.", "Site identity and branding."],
    backups: ["النسخ الاحتياطي", "Backups", "سجل النسخ الاحتياطية واستعادتها.", "Backup history and restore records."],
    audit: ["سجل العمليات", "Audit log", "أحداث الإدارة والتغييرات الأخيرة.", "Recent administrative events and changes."],
    general: ["الإعدادات العامة", "General settings", "الصيانة والأمان والاشتراكات والمدفوعات.", "Maintenance, security, subscriptions, and payments."],
  };
  const sectionTables = {
    projects: "projects", comments: "comments", notifications: "notifications", plugins: "plugins",
    "site-settings": "site_settings", backups: "backups", audit: "audit_logs",
  };

  let token = localStorage.getItem("shaheen_admin_token") || "";
  let language = localStorage.getItem("shaheen_admin_language") || "ar";
  let currentSection = "dashboard";
  let currentRecords = [];
  let currentTable = "projects";
  let availableTables = [];
  let editingRecord = null;
  let searchQuery = "";
  let globalSearchTimer = null;
  let globalSearchSequence = 0;

  async function api(path, options = {}) {
    const headers = { ...(options.body instanceof FormData ? {} : { "Content-Type": "application/json" }), ...options.headers };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(path, { ...options, headers });
    const type = response.headers.get("content-type") || "";
    const result = type.includes("application/json") ? await response.json() : await response.text();
    if (!response.ok) throw new Error(result.error || `Request failed (${response.status})`);
    return result;
  }

  function toast(message) {
    const node = $("#toast");
    node.textContent = message;
    node.classList.add("show");
    setTimeout(() => node.classList.remove("show"), 2800);
  }

  function escape(value = "") {
    return String(value).replace(/[&<>"']/g, (character) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[character]);
  }

  function useLanguage(next) {
    language = next;
    localStorage.setItem("shaheen_admin_language", language);
    document.documentElement.lang = language;
    document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
    $$("[data-ar][data-en]").forEach((node) => { node.textContent = node.dataset[language]; });
    $$(".nav-item").forEach((node) => {
      if (node.dataset.section === currentSection) $("#sectionName").textContent = node.textContent;
    });
    $("#languageButton").textContent = language.toUpperCase();
    updateHeading();
    if (!$("#appShell").hidden && currentSection) renderSection();
  }

  function updateHeading() {
    const [arTitle, enTitle, arDescription, enDescription] = labels[currentSection];
    $("#sectionName").textContent = language === "ar" ? arTitle : enTitle;
    $("#pageTitle").textContent = language === "ar" ? arTitle : enTitle;
    $("#pageDescription").textContent = language === "ar" ? arDescription : enDescription;
  }

  function setSection(section) {
    currentSection = section;
    $$(".nav-item").forEach((item) => item.classList.toggle("active", item.dataset.section === section));
    updateHeading();
    renderSection().catch((error) => toast(error.message));
    $("#sidebar").classList.remove("open");
  }

  async function loadTable(table) {
    currentTable = table;
    currentRecords = await api(resourcePath(table));
    return currentRecords;
  }

  function resourcePath(table) {
    return `/api/admin/resources/${table}?tenantId=${encodeURIComponent($("#siteSwitcher").value || "main")}`;
  }

  function renderRecords(records, table) {
    const filtered = records.filter((record) => JSON.stringify(record).toLowerCase().includes(searchQuery));
    const host = $("#recordList");
    if (!filtered.length) {
      host.innerHTML = `<div class="empty-state">${language === "ar" ? "لا توجد عناصر هنا بعد." : "No items here yet."}</div>`;
      return;
    }
    host.innerHTML = filtered.map((record) => {
      const title = record.name || record.title || record.content || record.email || record.action || record.id;
      const detail = record.description || record.message || record.url || record.status || record.createdAt || "";
      const image = record.image || record.logo;
      const status = record.status ? `<span class="status-tag">${escape(record.status)}</span>` : "";
      const moderation = table === "comments"
        ? `<button data-action="approve" data-id="${escape(record.id)}">✓ ${language === "ar" ? "موافقة" : "Approve"}</button>
           <button data-action="spam" data-id="${escape(record.id)}">⚑ Spam</button>
           <button data-action="block" data-id="${escape(record.id)}">⊘ ${language === "ar" ? "حظر" : "Block"}</button>`
        : "";
      return `<article class="record-row">
        <div class="record-main">${image ? `<img class="record-image" src="${escape(image)}" alt="">` : ""}
          <div class="record-copy"><strong>${escape(title)}</strong><small>${escape(detail)}</small></div>${status}
        </div><div class="record-actions">${moderation}<button data-action="edit" data-id="${escape(record.id)}">✎ ${language === "ar" ? "تعديل" : "Edit"}</button><button class="danger" data-action="delete" data-id="${escape(record.id)}">× ${language === "ar" ? "حذف" : "Delete"}</button></div>
      </article>`;
    }).join("");
    host.onclick = (event) => {
      const button = event.target.closest("button[data-action]");
      if (button) onRecordAction(button.dataset.action, button.dataset.id, table).catch((error) => toast(error.message));
    };
  }

  async function renderResourceSection(table, title = "") {
    const records = await loadTable(table);
    const scheduled = table === "scheduled_posts";
    $("#pageContent").innerHTML = `
      ${table === "comments" ? `<div class="panel"><div class="panel-heading"><h2>${language === "ar" ? "الكلمات المحظورة" : "Blocked words"}</h2><button class="secondary" id="blockWordButton">＋ ${language === "ar" ? "إضافة كلمة" : "Add word"}</button></div><p class="muted">${language === "ar" ? "أضف كلمات لفحص التعليقات قبل الموافقة." : "Add terms to flag comments before approval."}</p></div>` : ""}
      <div class="panel">
        <div class="panel-heading"><h2>${escape(title || (language === "ar" ? "المحتوى" : "Content"))}</h2><div>${table === "projects" ? `<button class="secondary" id="mediaLibraryButton">▧ ${language === "ar" ? "مكتبة الوسائط" : "Media library"}</button> <button class="secondary" id="scheduledPostsButton">◷ ${language === "ar" ? "المنشورات المجدولة" : "Scheduled posts"}</button> ` : ""}<span class="status-tag">${records.length} ${language === "ar" ? "عنصر" : "items"}</span></div></div>
        ${table === "media_library" ? `<div class="upload-zone"><strong>↑ ${language === "ar" ? "رفع (فيديو/صوت/صورة/ملف)" : "Upload video, audio, image, or file"}</strong><input id="mediaUpload" type="file" accept="image/*,video/mp4,audio/mpeg,audio/mp4,application/pdf,application/zip"><small class="muted">15 MB max · images, MP4, MP3, M4A, PDF, ZIP</small></div>` : ""}
        ${scheduled ? `<p class="muted">${language === "ar" ? "استخدم موعد النشر في النموذج لجدولة منشوراتك." : "Set a publish time in the editor to schedule posts."}</p>` : ""}
        <div class="resource-toolbar"><input id="resourceSearch" placeholder="${language === "ar" ? "تصفية النتائج..." : "Filter results..."}"><button class="primary" id="newResourceButton">＋ ${language === "ar" ? "إنشاء" : "Create"}</button></div>
        <div class="record-list" id="recordList"></div>
      </div>`;
    renderRecords(records, table);
    $("#resourceSearch").value = searchQuery;
    $("#resourceSearch").addEventListener("input", (event) => { searchQuery = event.target.value.toLowerCase(); renderRecords(currentRecords, currentTable); });
    $("#newResourceButton").onclick = () => openRecordDialog();
    if (table === "projects") {
      $("#scheduledPostsButton").onclick = () => renderResourceSection("scheduled_posts", language === "ar" ? "المنشورات المجدولة" : "Scheduled posts");
      $("#mediaLibraryButton").onclick = () => renderResourceSection("media_library", language === "ar" ? "مكتبة الوسائط" : "Media library");
    }
    if (table === "media_library") $("#mediaUpload").addEventListener("change", uploadMedia);
    if (table === "comments") $("#blockWordButton").onclick = addBlockedWord;
  }

  async function renderDashboard() {
    const [projects, posts, comments, health, notifications] = await Promise.all([
      api(resourcePath("projects")), api(resourcePath("scheduled_posts")),
      api(resourcePath("comments")), api("/api/admin/health"),
      api(resourcePath("notifications")),
    ]);
    $("#healthLabel").textContent = language === "ar" ? "النظام يعمل" : "System healthy";
    $("#pageContent").innerHTML = `
      <div class="stat-grid">
        <article class="stat-card"><span>${language === "ar" ? "المشاريع" : "Projects"}</span><strong>${projects.length}</strong><small>↗ ${language === "ar" ? "إجمالي المحتوى" : "Total portfolio content"}</small></article>
        <article class="stat-card"><span>${language === "ar" ? "التعليقات" : "Comments"}</span><strong>${comments.filter((c) => c.status !== "approved").length}</strong><small>${language === "ar" ? "بانتظار المراجعة" : "Awaiting moderation"}</small></article>
        <article class="stat-card"><span>${language === "ar" ? "المنشورات المجدولة" : "Scheduled posts"}</span><strong>${posts.length}</strong><small>${language === "ar" ? "في قائمة النشر" : "In publishing queue"}</small></article>
        <article class="stat-card"><span>${language === "ar" ? "الإشعارات" : "Notifications"}</span><strong>${notifications.length}</strong><small class="ok">${escape(health.storage)} · ${health.uptimeSeconds}s</small></article>
      </div>
      <div class="dashboard-grid">
        <section class="panel"><div class="panel-heading"><h2>${language === "ar" ? "حالة النظام" : "System health"}</h2><span class="ok">● ${escape(health.status)}</span></div>
          <div class="health-list">
            ${[
              ["Runtime", `${escape(health.node)} · ${health.uptimeSeconds}s uptime`],
              ["Storage", escape(health.storage)],
              ["AI providers", health.aiProviders.length ? escape(health.aiProviders.join(", ")) : (language === "ar" ? "غير مهيأ" : "Not configured")],
              ["Maintenance", health.maintenance ? "ON" : "OFF"],
            ].map(([name, value]) => `<div class="health-row"><span>${name}</span><strong>${value}</strong></div>`).join("")}
          </div>
        </section>
        <section class="panel"><div class="panel-heading"><h2>${language === "ar" ? "إجراءات سريعة" : "Quick actions"}</h2></div><div class="quick-list">
          <button class="secondary" data-go="projects">＋ ${language === "ar" ? "إضافة مشروع" : "Add a project"}</button>
          <button class="secondary" data-go="comments">◉ ${language === "ar" ? "مراجعة التعليقات" : "Moderate comments"}</button>
          <button class="secondary" data-go="design">▦ ${language === "ar" ? "فتح منشئ الصفحات" : "Open page builder"}</button>
          <button class="secondary" data-go="general">⚙ ${language === "ar" ? "الاشتراكات والمدفوعات" : "Subscriptions & payments"}</button>
        </div></section>
      </div>
      <section class="panel"><div class="panel-heading"><h2>${language === "ar" ? "آخر المشاريع" : "Recent projects"}</h2><button class="secondary" data-go="projects">${language === "ar" ? "عرض الكل" : "View all"} →</button></div><div class="record-list" id="recentRecords"></div></section>`;
    const recent = projects.slice(0, 4).map((record) => ({ ...record, status: record.status || "published" }));
    $("#recentRecords").innerHTML = recent.map((record) => `<article class="record-row"><div class="record-main">${record.image ? `<img class="record-image" src="${escape(record.image)}" alt="">` : ""}<div class="record-copy"><strong>${escape(record.name || record.title)}</strong><small>${escape(record.description || "")}</small></div></div><span class="status-tag">${escape(record.status)}</span></article>`).join("") || `<div class="empty-state">—</div>`;
    $$("[data-go]").forEach((button) => button.addEventListener("click", () => setSection(button.dataset.go)));
  }

  async function renderPlugins() {
    const installed = await loadTable("plugins");
    const catalog = [
      ["Visual Page Builder", "Drag-and-drop page layouts and reusable blocks.", "page_builder"],
      ["Commerce & Payments", "Plans, subscriptions, invoices, tax, and checkout records.", "commerce"],
      ["AI Content Studio", "Provider management, usage tracking, and scheduled AI tasks.", "ai_studio"],
      ["Smart Notifications", "User preferences and multi-channel notification records.", "notifications"],
      ["Media Library", "Centralized images, audio, video, and document uploads.", "media"],
      ["Tenant Workspaces", "Separate sites and content for multiple brands.", "tenants"],
    ];
    $("#pageContent").innerHTML = `<div class="feature-grid">${catalog.map(([name, description, key]) => {
      const item = installed.find((plugin) => plugin.id === key);
      return `<article class="feature-card"><strong>✦ ${escape(name)}</strong><p>${escape(description)}</p><button class="${item?.enabled ? "secondary" : "primary"}" data-plugin="${key}" data-enabled="${Boolean(item?.enabled)}">${item?.enabled ? (language === "ar" ? "تعطيل" : "Disable") : (language === "ar" ? "تثبيت الإضافة" : "Install plugin")}</button></article>`;
    }).join("")}</div><div class="panel" style="margin-top:16px"><h2>${language === "ar" ? "سجل الإضافات وتراخيصها" : "Plugin logs & licenses"}</h2><p class="muted">Plugin records, licenses and versions are available through the platform resource API.</p></div>`;
    $$("[data-plugin]").forEach((button) => button.onclick = async () => {
      const id = button.dataset.plugin;
      const current = installed.find((plugin) => plugin.id === id);
      await saveResource("plugins", { ...(current || {}), id, name: button.parentElement.querySelector("strong").textContent, enabled: !current?.enabled });
      renderSection();
    });
  }

  async function renderApiStatus() {
    const health = await api("/api/admin/health");
    const services = ["OpenRouter", "Anthropic", "Gemini", "Groq", "DeepSeek", "xAI", "Mistral"];
    $("#pageContent").innerHTML = `<div class="panel"><div class="panel-heading"><h2>${language === "ar" ? "مزودو الذكاء الاصطناعي" : "AI providers"}</h2><span class="status-tag">${health.aiProviders.length} ${language === "ar" ? "مهيأ" : "configured"}</span></div>
      <div class="feature-grid">${services.map((name) => `<article class="feature-card"><strong>${escape(name)}</strong><p>${health.aiProviders.includes(name) ? `<span class="ok">● ${language === "ar" ? "مفتاح مضبوط" : "Key configured"}</span>` : `<span class="muted">${language === "ar" ? "المفتاح غير مضبوط" : "Key not configured"}</span>`}</p></article>`).join("")}</div>
      <p class="muted">${language === "ar" ? "لأمان مفاتيحك، أدِرها من متغيرات البيئة في Railway. لا تُعرض القيم السرية في لوحة التحكم." : "For key security, manage credentials in Railway environment variables. Secret values are never displayed here."}</p>
      <a class="secondary" href="https://railway.app/" target="_blank" rel="noopener">Railway variables ↗</a></div>
      <section class="panel"><h2>Connected tools</h2><p class="muted">Search, scraping, TTS and Telegram availability are exposed through <code>/api/health</code>.</p></section>`;
  }

  async function renderSettings() {
    const [sites, settings, preferences] = await Promise.all([
      api("/api/admin/resources/sites"), api("/api/admin/resources/system_settings"),
      api("/api/admin/resources/notification_preferences"),
    ]);
    const currentSite = $("#siteSwitcher").value || "main";
    $("#siteSwitcher").innerHTML = `<option value="main">SHAHEEN — YS</option>${sites.map((site) => `<option value="${escape(site.id)}">${escape(site.name || site.domain || site.id)}</option>`).join("")}`;
    $("#siteSwitcher").value = [...$("#siteSwitcher").options].some((option) => option.value === currentSite) ? currentSite : "main";
    const prefs = preferences[0] || {};
    $("#pageContent").innerHTML = `<div class="dashboard-grid">
      <section class="panel"><div class="panel-heading"><h2>${language === "ar" ? "تبديل المواقع والمساحات" : "Sites & tenants"}</h2><button class="primary" id="createSite">＋ ${language === "ar" ? "إضافة موقع" : "Add site"}</button></div>
        <p class="muted">${language === "ar" ? "كل مساحة موقع معزولة عن الأخرى." : "Each site workspace is managed as a separate tenant."}</p><div class="record-list">${sites.map((site) => `<div class="record-row"><div class="record-copy"><strong>${escape(site.name || site.id)}</strong><small>${escape(site.domain || site.id)}</small></div><span class="status-tag">${escape(site.status || "active")}</span></div>`).join("") || `<div class="empty-state">SHAHEEN — YS</div>`}</div></section>
      <section class="panel"><h2>${language === "ar" ? "تفضيلات الإشعارات" : "Notification preferences"}</h2>
        ${["email", "inApp", "telegram"].map((field) => `<label class="toggle-line"><span>${field}</span><input type="checkbox" data-pref="${field}" ${prefs[field] !== false ? "checked" : ""}></label>`).join("")}
        <button class="primary" id="savePreferences" style="margin-top:15px">${language === "ar" ? "حفظ التفضيلات" : "Save preferences"}</button></section>
      <section class="panel"><h2>${language === "ar" ? "إعدادات الاشتراك والمدفوعات" : "Subscriptions & payments architecture"}</h2><p class="muted">Plans · subscriptions · invoices · payments · coupons · taxes</p><button class="secondary" data-resource="plans">Manage plans</button> <button class="secondary" data-resource="subscriptions">Manage subscriptions</button></section>
      <section class="panel"><h2>${language === "ar" ? "إعدادات المنصة" : "Platform settings"}</h2><div class="record-list">${settings.map((setting) => `<div class="record-row"><div class="record-copy"><strong>${escape(setting.key || setting.id)}</strong><small>${escape(setting.value || setting.enabled || "")}</small></div></div>`).join("") || `<div class="empty-state">—</div>`}</div></section>
    </div>`;
    $("#createSite").onclick = async () => {
      const name = prompt(language === "ar" ? "اسم الموقع الجديد" : "New site name");
      if (!name?.trim()) return;
      await saveResource("sites", { name: name.trim(), status: "active" });
      await renderSettings();
    };
    $("#savePreferences").onclick = async () => {
      const values = Object.fromEntries($$("[data-pref]").map((input) => [input.dataset.pref, input.checked]));
      await saveResource("notification_preferences", { ...prefs, ...values, id: prefs.id || crypto.randomUUID() });
      toast(language === "ar" ? "تم حفظ التفضيلات" : "Preferences saved");
    };
    $$("[data-resource]").forEach((button) => button.onclick = () => renderResourceSection(button.dataset.resource, button.textContent));
  }

  async function renderDesign() {
    const layouts = await loadTable("page_builder_layouts");
    $("#pageContent").innerHTML = `<section class="panel"><div class="panel-heading"><h2>Visual Page Builder</h2><div><button class="secondary" id="addHeading">＋ Heading</button> <button class="secondary" id="addText">＋ Text</button> <button class="secondary" id="addImage">＋ Image</button> <button class="primary" id="saveLayout">حفظ المخطط</button></div></div>
      <p class="muted">${language === "ar" ? "أضف وحدات مرئية ثم احفظ المخطط في مساحة الموقع المحددة." : "Compose page sections, then save the layout to the active site workspace."}</p>
      <div class="builder-canvas" id="builderCanvas" contenteditable="true" aria-label="Visual layout canvas"><div class="builder-block" data-block="hero"><strong>Hero section</strong><p>Developer • Creative Technologist • Digital Architect</p></div></div></section>
      <section class="panel"><div class="panel-heading"><h2>Saved layouts</h2><span class="status-tag">${layouts.length}</span></div><div class="record-list">${layouts.map((layout) => `<div class="record-row"><strong>${escape(layout.name || layout.id)}</strong><span>${escape(layout.updatedAt || "")}</span></div>`).join("") || `<div class="empty-state">No layouts saved.</div>`}</div></section>`;
    const canvas = $("#builderCanvas");
    $("#addHeading").onclick = () => canvas.insertAdjacentHTML("beforeend", '<div class="builder-block" data-block="heading"><h2 contenteditable="true">New section heading</h2></div>');
    $("#addText").onclick = () => canvas.insertAdjacentHTML("beforeend", '<div class="builder-block" data-block="text"><p contenteditable="true">Write your content here.</p></div>');
    $("#addImage").onclick = () => canvas.insertAdjacentHTML("beforeend", '<div class="builder-block" data-block="image"><img alt="Layout image" src="https://i.postimg.cc/QMsWd9N1/shaheen-ys.png" width="90"><p contenteditable="true">Image block</p></div>');
    $("#saveLayout").onclick = async () => {
      const name = prompt(language === "ar" ? "اسم المخطط" : "Layout name", "Home page");
      if (!name?.trim()) return;
      await saveResource("page_builder_layouts", { name: name.trim(), html: canvas.innerHTML, tenantId: $("#siteSwitcher").value });
      toast(language === "ar" ? "تم حفظ المخطط" : "Layout saved");
      renderDesign();
    };
  }

  async function renderGeneral() {
    const [health, subscriptions, plans, invoices, payments] = await Promise.all([
      api("/api/admin/health"), api("/api/admin/resources/subscriptions"),
      api("/api/admin/resources/plans"), api("/api/admin/resources/invoices"),
      api("/api/admin/resources/payments"),
    ]);
    $("#pageContent").innerHTML = `<div class="dashboard-grid">
      <section class="panel"><div class="panel-heading"><h2>${language === "ar" ? "وضع الصيانة" : "Maintenance mode"}</h2><span class="status-tag">${health.maintenance ? "ON" : "OFF"}</span></div><p class="muted">${language === "ar" ? "إظهار صفحة الصيانة للزوار مع إبقاء الإدارة متاحة." : "Show a maintenance page to visitors while keeping admin access available."}</p><button class="${health.maintenance ? "secondary" : "primary"}" id="maintenanceButton">${health.maintenance ? (language === "ar" ? "إيقاف الصيانة" : "Disable maintenance") : (language === "ar" ? "تفعيل الصيانة" : "Enable maintenance")}</button></section>
      <section class="panel"><h2>${language === "ar" ? "الصحة والأمان" : "Health & security"}</h2><div class="health-list"><div class="health-row"><span>Runtime</span><strong>${escape(health.node)}</strong></div><div class="health-row"><span>Storage</span><strong>${escape(health.storage)}</strong></div><div class="health-row"><span>Uptime</span><strong>${health.uptimeSeconds}s</strong></div></div></section>
      </div><div class="feature-grid">
        ${[["plans", plans], ["subscriptions", subscriptions], ["invoices", invoices], ["payments", payments], ["coupons", await api("/api/admin/resources/coupons")], ["taxes", await api("/api/admin/resources/taxes")]].map(([name, rows]) => `<article class="feature-card"><strong>${name}</strong><p>${rows.length} records</p><button class="secondary" data-resource="${name}">Manage records →</button></article>`).join("")}
      </div>`;
    $("#maintenanceButton").onclick = async () => {
      await api("/api/admin/maintenance", { method: "PUT", body: JSON.stringify({ enabled: !health.maintenance }) });
      toast(language === "ar" ? "تم تحديث وضع الصيانة" : "Maintenance mode updated");
      renderGeneral();
    };
    $$("[data-resource]").forEach((button) => button.onclick = () => renderResourceSection(button.dataset.resource, button.dataset.resource));
  }

  async function renderSection() {
    updateHeading();
    $("#createButton").hidden = !["projects", "comments", "notifications", "backups", "site-settings", "audit"].includes(currentSection);
    $("#pageContent").innerHTML = `<div class="empty-state">Loading…</div>`;
    if (currentSection === "dashboard") return renderDashboard();
    if (currentSection === "projects") return renderResourceSection("projects", language === "ar" ? "إدارة المحتوى" : "Content manager");
    if (currentSection === "comments") return renderResourceSection("comments", language === "ar" ? "مراجعة التعليقات" : "Comment moderation");
    if (currentSection === "notifications") return renderResourceSection("notifications", language === "ar" ? "مركز الإشعارات" : "Notification center");
    if (currentSection === "plugins") return renderPlugins();
    if (currentSection === "api") return renderApiStatus();
    if (currentSection === "settings") return renderSettings();
    if (currentSection === "design") return renderDesign();
    if (currentSection === "site-settings") return renderResourceSection("site_settings", language === "ar" ? "بيانات الموقع" : "Site identity");
    if (currentSection === "backups") return renderResourceSection("backups", language === "ar" ? "النسخ الاحتياطية" : "Backups");
    if (currentSection === "audit") return renderResourceSection("audit_logs", language === "ar" ? "سجل العمليات" : "Audit events");
    if (currentSection === "general") return renderGeneral();
  }

  async function saveResource(table, record, existingId = "") {
    const method = existingId ? "PUT" : "POST";
    const url = `/api/admin/resources/${table}${existingId ? `/${encodeURIComponent(existingId)}` : ""}`;
    const tenantId = $("#siteSwitcher").value || "main";
    return api(url, { method, body: JSON.stringify({ ...record, tenantId }) });
  }

  function openRecordDialog(record = null) {
    editingRecord = record;
    const form = $("#recordForm");
    form.reset();
    const values = record || {};
    Object.entries(values).forEach(([key, value]) => {
      const control = form.elements.namedItem(key);
      if (control) control.value = Array.isArray(value) ? value.join(", ") : value ?? "";
    });
    $("#recordTitle").textContent = record
      ? (language === "ar" ? "تعديل المحتوى" : "Edit content")
      : (language === "ar" ? "إنشاء محتوى" : "Create content");
    $("#publishRecordButton").hidden = currentTable !== "projects";
    $("#recordDialog").showModal();
  }

  async function submitRecord(publish = false) {
    const values = Object.fromEntries(new FormData($("#recordForm")).entries());
    delete values.id;
    values.tags = values.tags ? values.tags.split(",").map((tag) => tag.trim()).filter(Boolean) : [];
    if (values.publishAt) values.status = "scheduled";
    if (publish) values.status = "published";
    const table = currentTable;
    if (values.publishAt) values.publishAt = new Date(values.publishAt).toISOString();
    const saved = await saveResource(table, { ...(editingRecord || {}), ...values }, editingRecord?.id || "");
    if (values.publishAt && table === "projects") {
      const scheduleId = `schedule-${saved.id}`;
      await saveResource("scheduled_posts", {
        id: scheduleId, projectId: saved.id, name: saved.name, publishAt: values.publishAt,
        status: publish ? "published" : "pending", tenantId: $("#siteSwitcher").value || "main",
      }, scheduleId);
    }
    $("#recordDialog").close();
    toast(publish ? (language === "ar" ? "تم نشر المشروع" : "Project published") : (language === "ar" ? "تم الحفظ بنجاح" : "Saved successfully"));
    await renderSection();
  }

  async function onRecordAction(action, id, table) {
    const record = currentRecords.find((item) => item.id === id);
    if (action === "edit") return openRecordDialog(record);
    if (action === "delete") {
      if (!confirm(language === "ar" ? "هل تريد حذف هذا العنصر؟" : "Delete this item?")) return;
      await api(`/api/admin/resources/${table}/${encodeURIComponent(id)}`, { method: "DELETE" });
      toast(language === "ar" ? "تم الحذف" : "Deleted");
    }
    if (action === "approve" || action === "spam" || action === "block") {
      const status = action === "approve" ? "approved" : action === "spam" ? "spam" : "blocked";
      await saveResource("comments", { ...record, status }, id);
      if (action === "block") await saveResource("blocked_words", { word: record.content || record.message || record.id, sourceComment: id });
      toast(language === "ar" ? "تم تحديث حالة التعليق" : `Comment ${status}`);
    }
    await renderSection();
  }

  async function addBlockedWord() {
    const word = prompt(language === "ar" ? "أدخل الكلمة المحظورة" : "Enter a blocked word");
    if (!word?.trim()) return;
    await saveResource("blocked_words", { word: word.trim() });
    toast(language === "ar" ? "تمت إضافة الكلمة" : "Blocked word added");
  }

  async function uploadMedia(event) {
    const file = event.target.files[0];
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      event.target.value = "";
      toast(language === "ar" ? "الحد الأقصى 15 ميغابايت" : "Maximum file size is 15 MB");
      return;
    }
    try {
      const record = await api("/api/admin/upload", { method: "POST", headers: { "Content-Type": file.type }, body: file });
      toast(`${language === "ar" ? "تم الرفع" : "Uploaded"}: ${record.url}`);
      await renderSection();
    } catch (error) { toast(error.message); }
  }

  async function importProjects(file) {
    try {
      const projects = JSON.parse(await file.text());
      if (!Array.isArray(projects)) throw new Error("Import JSON must be an array of projects.");
      for (const project of projects) await saveResource("projects", project, project.id || "");
      toast(`${projects.length} ${language === "ar" ? "مشروع مستورد" : "projects imported"}`);
      await renderSection();
    } catch (error) { toast(error.message); }
  }

  function exportProjects() {
    api("/api/admin/resources/projects").then((projects) => {
      const url = URL.createObjectURL(new Blob([JSON.stringify(projects, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "shaheen-projects.json";
      link.click();
      URL.revokeObjectURL(url);
    }).catch((error) => toast(error.message));
  }

  function showCommandPalette() {
    $("#commandOverlay").hidden = false;
    $("#commandSearch").value = "";
    $("#commandSearch").focus();
    renderCommandOptions("");
  }

  function renderCommandOptions(query) {
    const options = Object.entries(labels).filter(([key, values]) => `${values.join(" ")} ${key}`.toLowerCase().includes(query.toLowerCase()));
    $("#commandResults").innerHTML = options.map(([key, values]) => `<button data-command="${key}">${language === "ar" ? values[0] : values[1]} <span>↵</span></button>`).join("");
    $$("[data-command]").forEach((button) => button.onclick = () => {
      $("#commandOverlay").hidden = true;
      setSection(button.dataset.command);
    });
  }

  async function runGlobalSearch(query) {
    const resultsNode = $("#globalSearchResults");
    const sequence = ++globalSearchSequence;
    if (query.trim().length < 2) {
      resultsNode.hidden = true;
      return;
    }
    resultsNode.hidden = false;
    resultsNode.innerHTML = `<small>${language === "ar" ? "جارٍ البحث في المحتوى..." : "Searching platform content..."}</small>`;
    try {
      const data = await api(`/api/admin/search?q=${encodeURIComponent(query.trim())}&tenantId=${encodeURIComponent($("#siteSwitcher").value || "main")}`);
      if (sequence !== globalSearchSequence) return;
      if (!data.results.length) {
        resultsNode.innerHTML = `<small>${language === "ar" ? "لا توجد نتائج مطابقة." : "No matching results."}</small>`;
        return;
      }
      resultsNode.innerHTML = data.results.map((result) =>
        `<button data-search-table="${escape(result.table)}"><span><strong>${escape(result.title)}</strong><small>${escape(result.detail || result.table)}</small></span><span class="status-tag">${escape(result.table)}</span></button>`
      ).join("");
      resultsNode.querySelectorAll("[data-search-table]").forEach((button) => {
        button.onclick = async () => {
          const table = button.dataset.searchTable;
          const section = ({
            projects: "projects", pages: "projects", posts: "projects", scheduled_posts: "projects",
            comments: "comments", reports: "comments", blocked_words: "comments", ratings: "comments",
            notifications: "notifications", plugins: "plugins", licenses: "plugins",
            site_settings: "site-settings", backups: "backups", audit_logs: "audit",
          })[table] || "general";
          resultsNode.hidden = true;
          setSection(section);
          if (table !== sectionTables[section] && availableTables.includes(table)) {
            await renderResourceSection(table, table);
          }
        };
      });
    } catch (error) {
      if (sequence === globalSearchSequence) resultsNode.innerHTML = `<small>${escape(error.message)}</small>`;
    }
  }

  async function startApp() {
    try {
      const session = await api("/api/admin/session");
      availableTables = session.resources || [];
      $("#loginScreen").hidden = true;
      $("#appShell").hidden = false;
      useLanguage(language);
      setSection("dashboard");
      api("/api/admin/resources/sites").then((sites) => {
        sites.forEach((site) => {
          if (!$("#siteSwitcher").querySelector(`option[value="${CSS.escape(site.id)}"]`)) {
            $("#siteSwitcher").add(new Option(site.name || site.id, site.id));
          }
        });
      }).catch((error) => toast(error.message));
    } catch {
      token = "";
      localStorage.removeItem("shaheen_admin_token");
      $("#loginScreen").hidden = false;
      $("#appShell").hidden = true;
    }
  }

  $("#loginForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    $("#loginMessage").textContent = "";
    try {
      const result = await api("/api/admin/login", { method: "POST", body: JSON.stringify(values) });
      token = result.token;
      localStorage.setItem("shaheen_admin_token", token);
      await startApp();
    } catch (error) { $("#loginMessage").textContent = error.message; }
  });
  $("#logoutButton").addEventListener("click", () => {
    localStorage.removeItem("shaheen_admin_token");
    token = "";
    startApp();
  });
  $("#sideNav").addEventListener("click", (event) => {
    const item = event.target.closest("[data-section]");
    if (item) setSection(item.dataset.section);
  });
  $("#createButton").addEventListener("click", () => {
    if (currentSection === "comments") currentTable = "comments";
    else if (currentSection === "notifications") currentTable = "notifications";
    else if (currentSection === "backups") currentTable = "backups";
    else if (currentSection === "site-settings") currentTable = "site_settings";
    else if (currentSection === "audit") currentTable = "audit_logs";
    else currentTable = "projects";
    openRecordDialog();
  });
  $("#recordForm").addEventListener("submit", (event) => {
    event.preventDefault();
    submitRecord(false).catch((error) => toast(error.message));
  });
  $("#publishRecordButton").addEventListener("click", () => submitRecord(true).catch((error) => toast(error.message)));
  $("#exportButton").addEventListener("click", exportProjects);
  $("#importInput").addEventListener("change", (event) => {
    if (event.target.files[0]) importProjects(event.target.files[0]);
    event.target.value = "";
  });
  $("#languageButton").addEventListener("click", () => useLanguage(language === "ar" ? "en" : "ar"));
  $("#themeButton").addEventListener("click", () => {
    document.body.classList.toggle("light");
    localStorage.setItem("shaheen_admin_theme", document.body.classList.contains("light") ? "light" : "dark");
  });
  $("#menuToggle").addEventListener("click", () => $("#sidebar").classList.toggle("open"));
  $("#globalSearch").addEventListener("input", (event) => {
    clearTimeout(globalSearchTimer);
    globalSearchTimer = setTimeout(() => runGlobalSearch(event.target.value), 250);
  });
  document.addEventListener("click", (event) => {
    if (!event.target.closest(".global-search-wrap")) $("#globalSearchResults").hidden = true;
  });
  $("#siteSwitcher").addEventListener("change", () => {
    toast(language === "ar" ? "تم تغيير مساحة الموقع" : "Workspace changed");
    renderSection();
  });
  $("#commandSearch").addEventListener("input", (event) => renderCommandOptions(event.target.value));
  $("#commandOverlay").addEventListener("click", (event) => {
    if (event.target === event.currentTarget) event.currentTarget.hidden = true;
  });
  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") { event.preventDefault(); showCommandPalette(); }
    if (event.key === "Escape") {
      $("#commandOverlay").hidden = true;
      $("#globalSearchResults").hidden = true;
    }
  });

  if (localStorage.getItem("shaheen_admin_theme") === "light") document.body.classList.add("light");
  useLanguage(language);
  if (token) startApp();
})();
