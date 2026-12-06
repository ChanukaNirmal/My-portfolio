/* =========================================================
   Studio admin — local-first portfolio control room
   ========================================================= */
(() => {
  "use strict";

  const $ = (sel, ctx = document) => ctx.querySelector(sel);
  const $$ = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));
  const esc = (value = "") => String(value).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  const icon = (name) => '<svg class="icon" aria-hidden="true"><use href="../assets/icons.svg#i-' + name + '"></use></svg>';
  const clone = (value) => JSON.parse(JSON.stringify(value));

  const KEYS = {
    auth: "cs.admin.auth.v1",
    unlock: "cs.admin.unlocked.v1",
    draft: "cs.site.draft.v1",
    github: "cs.github.settings.v1",
    assets: "cs.published.assets.v1",
    last: "cs.lastPublish.v1",
    log: "cs.publish.log.v1",
    analytics: "cs.analytics.settings.v1",
    traffic: "cs.traffic.cache.v1",
    view: "cs.admin.view"
  };
  const DB_NAME = "cs-portfolio";
  const DB_STORE = "assets";
  const CATEGORIES = { software: "Software", ui: "UI design", video: "Video" };
  const PLACEHOLDER = "../assets/img/project-placeholder.svg";

  const state = {
    content: null,
    published: null,
    settings: { owner: "ChanukaNirmal", repo: "My-portfolio", branch: "main", path: "data/site.json", token: "" },
    analytics: { site: "", token: "", publicCount: false },
    projectFilter: "all",
    search: "",
    editingId: null,
    editingProject: null,
    editorAssets: [],
    assets: new Map(),
    objectUrls: new Map(),
    traffic: null,
    goat: null,
    view: "overview",
    draftTimer: null,
    dirty: false
  };

  const readJSON = (key, fallback = null) => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (error) {
      return fallback;
    }
  };
  const writeJSON = (key, value) => {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch (error) { return false; }
  };
  const uid = (length = 6) => {
    const bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");
  };
  const slugify = (value = "") =>
    String(value).toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "project";
  const formatBytes = (bytes = 0) => {
    if (!bytes) return "—";
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1048576) return (bytes / 1024).toFixed(0) + " KB";
    return (bytes / 1048576).toFixed(1) + " MB";
  };
  const formatDate = (value, withTime = false) => {
    if (!value) return "—";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    return date.toLocaleDateString("en-GB", withTime ? { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short", year: "numeric" });
  };
  const timeAgo = (value) => {
    if (!value) return "—";
    const seconds = Math.round((Date.now() - new Date(value).getTime()) / 1000);
    if (!Number.isFinite(seconds)) return "—";
    if (seconds < 45) return "just now";
    if (seconds < 3600) return Math.round(seconds / 60) + "m ago";
    if (seconds < 86400) return Math.round(seconds / 3600) + "h ago";
    return Math.round(seconds / 86400) + "d ago";
  };

  let toastTimer = null;
  function toast(message, type = "ok") {
    const el = $("#toast");
    if (!el) return;
    el.textContent = message;
    el.classList.toggle("is-error", type === "error");
    el.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("is-visible"), 3800);
  }

  /* ---------- crypto & auth ---------- */
  const toHex = (buffer) => Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, "0")).join("");
  async function hashPasscode(passcode, salt) {
    const data = new TextEncoder().encode(salt + ":" + passcode);
    return toHex(await crypto.subtle.digest("SHA-256", data));
  }
  const readAuth = () => readJSON(KEYS.auth, null);
  const isUnlocked = () => {
    try { return sessionStorage.getItem(KEYS.unlock) === "1"; } catch (error) { return false; }
  };
  const setUnlocked = (value) => {
    try { value ? sessionStorage.setItem(KEYS.unlock, "1") : sessionStorage.removeItem(KEYS.unlock); } catch (error) { /* ignore */ }
  };
  const lockAttempts = () => readJSON("cs.admin.attempts.v1", { count: 0, until: 0 });
  const saveAttempts = (value) => writeJSON("cs.admin.attempts.v1", value);

  function initAuth() {
    const form = $("#authForm");
    const auth = readAuth();
    const setup = !auth;
    $("#authTitle").textContent = setup ? "Create your studio passcode" : "Welcome back";
    $("#authCopy").textContent = setup
      ? "Choose a passcode for this browser. It encrypts nothing by itself — it gates the admin interface on this device."
      : "Enter your passcode to manage projects, profile and publishing.";
    $("#passLabel").textContent = setup ? "New passcode" : "Passcode";
    $("#confirmWrap").hidden = !setup;
    $("#confirmPasscode").required = setup;
    $("#authSubmit").textContent = setup ? "Create studio" : "Unlock studio";
    $("#passcode").autocomplete = setup ? "new-password" : "current-password";
    $("#passcode").value = "";
    $("#confirmPasscode").value = "";
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const error = $("#authError");
      error.textContent = "";
      error.classList.remove("is-error");
      const passcode = $("#passcode").value;
      if (passcode.length < 6) {
        error.textContent = "Use at least 6 characters.";
        error.classList.add("is-error");
        return;
      }
      if (setup) {
        const confirm = $("#confirmPasscode").value;
        if (passcode !== confirm) {
          error.textContent = "The two passcodes do not match.";
          error.classList.add("is-error");
          return;
        }
        const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
        const record = { salt, hash: await hashPasscode(passcode, salt), createdAt: new Date().toISOString() };
        writeJSON(KEYS.auth, record);
        setUnlocked(true);
        unlockApp();
        toast("Studio passcode created.");
        return;
      }
      const attempts = lockAttempts();
      if (attempts.until && Date.now() < attempts.until) {
        error.textContent = "Too many attempts. Try again in " + Math.ceil((attempts.until - Date.now()) / 1000) + "s.";
        error.classList.add("is-error");
        return;
      }
      const hash = await hashPasscode(passcode, auth.salt);
      if (hash !== auth.hash) {
        const count = (attempts.count || 0) + 1;
        const until = count >= 5 ? Date.now() + 60000 : 0;
        saveAttempts({ count: until ? 0 : count, until });
        error.textContent = until ? "Too many attempts. Locked for 60 seconds." : "That passcode is not right. Try again.";
        error.classList.add("is-error");
        return;
      }
      saveAttempts({ count: 0, until: 0 });
      setUnlocked(true);
      unlockApp();
    });
    $("#lockButton").addEventListener("click", () => {
      setUnlocked(false);
      location.reload();
    });
  }

  function unlockApp() {
    $("#authScreen").hidden = true;
    $("#adminApp").hidden = false;
    document.body.classList.remove("is-locked");
    bootApp();
  }
  /* ---------- indexeddb ---------- */
  let dbPromise = null;
  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) { reject(new Error("IndexedDB is unavailable in this browser.")); return; }
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Could not open local storage."));
    });
    return dbPromise;
  }
  async function dbGet(path) {
    try {
      const db = await openDB();
      return await new Promise((resolve, reject) => {
        const request = db.transaction(DB_STORE, "readonly").objectStore(DB_STORE).get(path);
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => reject(request.error);
      });
    } catch (error) { return null; }
  }
  async function dbPut(path, blob, meta = {}) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const record = { blob, name: meta.name || path.split("/").pop(), type: meta.type || blob.type, size: blob.size, added: new Date().toISOString() };
      const request = db.transaction(DB_STORE, "readwrite").objectStore(DB_STORE).put(record, path);
      request.onsuccess = () => resolve(record);
      request.onerror = () => reject(request.error);
    });
  }
  async function dbDelete(path) {
    try {
      const db = await openDB();
      await new Promise((resolve) => {
        const request = db.transaction(DB_STORE, "readwrite").objectStore(DB_STORE).delete(path);
        request.onsuccess = resolve;
        request.onerror = resolve;
      });
    } catch (error) { /* ignore */ }
  }
  async function dbAll() {
    try {
      const db = await openDB();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(DB_STORE, "readonly");
        const store = tx.objectStore(DB_STORE);
        const keysRequest = store.getAllKeys();
        const valuesRequest = store.getAll();
        tx.oncomplete = () => {
          const keys = keysRequest.result || [];
          const values = valuesRequest.result || [];
          resolve(values.map((record, index) => ({ path: keys[index], record })));
        };
        tx.onerror = () => reject(tx.error);
      });
    } catch (error) { return []; }
  }

  function assetUrl(path) {
    if (!path) return PLACEHOLDER;
    if (/^(https?:|data:)/i.test(path)) return path;
    if (state.objectUrls.has(path)) return state.objectUrls.get(path);
    const stored = state.assets.get(path);
    if (stored && stored.blob) {
      const url = URL.createObjectURL(stored.blob);
      state.objectUrls.set(path, url);
      return url;
    }
    return "../" + String(path).replace(/^\.?\//, "");
  }
  function linkUrl(path) {
    if (!path) return "";
    if (/^(https?:|mailto:|tel:|data:)/i.test(path)) return path;
    return "../" + String(path).replace(/^\.?\//, "");
  }

  async function loadAssets() {
    const all = await dbAll();
    state.assets.clear();
    all.forEach(({ path, record }) => state.assets.set(path, record));
  }

  /* ---------- content ---------- */
  function normalizeContent(content) {
    const c = content && typeof content === "object" ? content : {};
    c.profile = c.profile && typeof c.profile === "object" ? c.profile : {};
    c.site = c.site && typeof c.site === "object" ? c.site : {};
    c.about = c.about && typeof c.about === "object" ? c.about : {};
    c.contact = c.contact && typeof c.contact === "object" ? c.contact : {};
    c.analytics = c.analytics && typeof c.analytics === "object" ? c.analytics : {};
    c.profile.socials = Array.isArray(c.profile.socials) ? c.profile.socials : [];
    c.profile.headline = Array.isArray(c.profile.headline) ? c.profile.headline : [];
    c.profile.roles = Array.isArray(c.profile.roles) ? c.profile.roles : [];
    c.about.paragraphs = Array.isArray(c.about.paragraphs) ? c.about.paragraphs : [];
    c.about.principles = Array.isArray(c.about.principles) ? c.about.principles : [];
    ["stats", "skills", "experience", "services", "process", "projects"].forEach((key) => {
      c[key] = Array.isArray(c[key]) ? c[key] : [];
    });
    c.projects.forEach((project) => {
      project.category = CATEGORIES[project.category] ? project.category : "software";
      project.tags = Array.isArray(project.tags) ? project.tags : [];
      project.media = Array.isArray(project.media) ? project.media : [];
      project.links = project.links && typeof project.links === "object" ? project.links : {};
      project.featured = Boolean(project.featured);
    });
    return c;
  }

  async function fetchPublished() {
    const response = await fetch("../data/site.json?ts=" + Date.now(), { cache: "no-store" });
    if (!response.ok) throw new Error("Could not load data/site.json (" + response.status + ").");
    return normalizeContent(await response.json());
  }

  async function bootApp() {
    try {
      await loadAssets();
      state.published = await fetchPublished();
      const draft = readJSON(KEYS.draft, null);
      const hasDraft = draft && draft.content;
      state.content = normalizeContent(hasDraft ? draft.content : clone(state.published));
      state.draftSavedAt = hasDraft ? draft.savedAt : null;
      state.settings = Object.assign(state.settings, readJSON(KEYS.github, {}) || {});
      state.analytics = Object.assign(state.analytics, readJSON(KEYS.analytics, {}) || {});
      state.dirty = hasDraft;
      initShell();
      renderAll();
      routeFromHash();
      if (hasDraft) toast("Local draft restored — publish when ready.");
      loadTraffic().catch(() => {});
    } catch (error) {
      console.error(error);
      toast(error.message || "Could not load the admin.", "error");
      const rows = $("#projectRows");
      if (rows) rows.innerHTML = '<tr><td colspan="6" style="padding:22px;color:var(--danger)">' + esc(error.message) + "</td></tr>";
    }
  }

  function saveDraft(notify = false) {
    if (!state.content) return;
    const savedAt = new Date().toISOString();
    const ok = writeJSON(KEYS.draft, { savedAt, content: state.content });
    if (ok) {
      state.draftSavedAt = savedAt;
      state.dirty = true;
      updateSync();
      updatePublishSummary();
      if (notify) toast("Draft saved locally.");
    } else {
      toast("Could not save the draft — browser storage is full.", "error");
    }
  }
  function queueSave() {
    clearTimeout(state.draftTimer);
    updateSync("saving");
    state.draftTimer = setTimeout(() => saveDraft(false), 800);
  }
  /* ---------- shell ---------- */
  const VIEW_TITLES = { overview: "Overview", projects: "Projects", profile: "Profile", content: "Content", analytics: "Analytics", publish: "Publish" };

  function initShell() {
    $$(".nav-item").forEach((button) => {
      button.addEventListener("click", () => showView(button.getAttribute("data-view")));
    });
    $$("[data-goto]").forEach((button) => {
      button.addEventListener("click", (event) => {
        event.preventDefault();
        showView(button.getAttribute("data-goto"));
      });
    });
    window.addEventListener("hashchange", () => routeFromHash(false));
    $("#quickPublish").addEventListener("click", () => showView("publish"));
    $("#refreshTraffic").addEventListener("click", () => loadTraffic(true));
    $("#refreshAnalytics").addEventListener("click", () => { loadTraffic(true); loadGoatStats(true); });

    const app = $("#adminApp");
    const menu = $("#menuButton");
    const closeMenu = () => {
      app.classList.remove("is-menu-open");
      menu.setAttribute("aria-expanded", "false");
      document.body.classList.remove("is-locked");
    };
    menu.addEventListener("click", () => {
      const open = !app.classList.contains("is-menu-open");
      app.classList.toggle("is-menu-open", open);
      menu.setAttribute("aria-expanded", String(open));
      document.body.classList.toggle("is-locked", open);
    });
    $("#sidebarClose").addEventListener("click", closeMenu);
    $("#sidebarScrim").addEventListener("click", closeMenu);
    $$(".nav-item").forEach((button) => button.addEventListener("click", closeMenu));
    document.addEventListener("keydown", (event) => { if (event.key === "Escape") closeMenu(); });
    window.addEventListener("resize", () => { if (window.innerWidth > 960) closeMenu(); });

    $("#projectSearch").addEventListener("input", (event) => {
      state.search = event.target.value.trim().toLowerCase();
      renderProjects();
    });
    $$("#projectFilter button").forEach((button) => {
      button.addEventListener("click", () => {
        state.projectFilter = button.getAttribute("data-filter");
        $$("#projectFilter button").forEach((item) => item.classList.toggle("is-active", item === button));
        renderProjects();
      });
    });
    $("#addProject").addEventListener("click", () => openProjectEditor());
    $$("[data-add-project]").forEach((button) => button.addEventListener("click", () => openProjectEditor()));
    $("#projectRows").addEventListener("click", onProjectRowClick);
    initProjectEditor();
    initBulk();
    initProfile();
    initContent();
    initPublish();
    initAnalytics();
  }

  function showView(view, syncHash = true) {
    if (!VIEW_TITLES[view]) view = "overview";
    state.view = view;
    $$("[data-view-panel]").forEach((panel) => panel.classList.toggle("is-active", panel.getAttribute("data-view-panel") === view));
    $$(".nav-item").forEach((item) => item.classList.toggle("is-active", item.getAttribute("data-view") === view));
    $("#viewTitle").textContent = VIEW_TITLES[view];
    if (syncHash && location.hash !== "#" + view) location.hash = view;
    if (view === "analytics") { loadTraffic(); loadGoatStats(); }
    if (view === "content") $("#contentJson").value = JSON.stringify(state.content, null, 2);
    if (view === "publish") updatePublishSummary();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function routeFromHash(syncHash = true) {
    const view = (location.hash || "").replace("#", "");
    showView(VIEW_TITLES[view] ? view : "overview", syncHash);
  }

  function updateSync(mode = "") {
    const box = $("#syncState");
    if (!box) return;
    const title = box.querySelector("b");
    const note = box.querySelector("small");
    const hasDraft = Boolean(state.draftSavedAt);
    box.classList.toggle("is-dirty", hasDraft);
    box.classList.toggle("is-saved", !hasDraft);
    if (mode === "saving") { title.textContent = "Saving…"; note.textContent = "local draft"; return; }
    if (hasDraft) {
      title.textContent = "Draft";
      note.textContent = timeAgo(state.draftSavedAt) + " · not live";
    } else {
      title.textContent = "Published";
      note.textContent = "no local changes";
    }
  }

  function renderAll() {
    if (!state.content) return;
    renderOverview();
    renderProjects();
    fillProfileForm();
    renderContentForm();
    fillSettingsForm();
    fillAnalyticsForm();
    updateSync();
    updatePublishSummary();
    const count = state.content.projects.length;
    $$("[data-project-count]").forEach((el) => { el.textContent = String(count); });
    $("#contentJson").value = JSON.stringify(state.content, null, 2);
  }

  /* ---------- overview ---------- */
  function renderOverview() {
    const content = state.content;
    const projects = content.projects;
    const media = projects.reduce((total, project) => total + (project.media ? project.media.length : 0), 0);
    const featured = projects.filter((project) => project.featured).length;
    const byCat = { software: 0, ui: 0, video: 0 };
    projects.forEach((project) => { if (byCat[project.category] != null) byCat[project.category] += 1; });
    $('[data-kpi="projects"]').textContent = String(projects.length);
    $('[data-kpi="media"]').textContent = String(media);
    $('[data-kpi="featured"]').textContent = String(featured);
    $('[data-kpi="projects-note"]').textContent = byCat.software + " software · " + byCat.ui + " UI · " + byCat.video + " video";
    const last = readJSON(KEYS.last, null);
    $('[data-kpi="published"]').textContent = last ? timeAgo(last.at) : "Never";
    $('[data-kpi="published-note"]').textContent = last ? "Commit " + String(last.sha || "").slice(0, 7) : "Draft not live";

    const recent = projects.slice(0, 4);
    $("#recentProjects").innerHTML = recent.length
      ? recent.map((project) => '<a class="recent-row" href="#projects" data-recent="' + esc(project.id) + '">' +
          '<img src="' + esc(assetUrl(project.thumbnail)) + '" alt="" loading="lazy" onerror="this.src=\'' + PLACEHOLDER + '\'">' +
          '<span><b>' + esc(project.title) + "</b><small>" + esc(CATEGORIES[project.category]) + " · " + esc(project.year || "—") + "</small></span>" +
          '<span class="recent-meta">' + (project.featured ? "Featured" : "") + "</span></a>").join("")
      : '<p class="chart-empty">No projects yet.</p>';
    $$("[data-recent]").forEach((row) => row.addEventListener("click", (event) => {
      event.preventDefault();
      showView("projects");
      openProjectEditor(row.getAttribute("data-recent"));
    }));
    renderTrafficUI();
  }

  function renderTrafficUI() {
    const traffic = state.traffic;
    const has = traffic && Array.isArray(traffic.views);
    const total = has ? traffic.count : "—";
    const unique = has ? traffic.uniques : "—";
    $$("[data-traffic-total], [data-analytics-total]").forEach((el) => { el.textContent = String(total); });
    $$("[data-traffic-unique], [data-analytics-unique]").forEach((el) => { el.textContent = String(unique); });
    ["#trafficChart", "#analyticsChart"].forEach((selector) => {
      const holder = $(selector);
      if (!holder) return;
      if (!has) {
        holder.innerHTML = '<p class="chart-empty">' + (state.settings.token ? "No traffic data available yet." : "Connect GitHub to load traffic.") + "</p>";
        return;
      }
      const max = Math.max.apply(null, traffic.views.map((day) => day.count).concat([1]));
      holder.innerHTML = traffic.views.map((day, index) => {
        const height = Math.max(4, Math.round((day.count / max) * 72));
        const label = index % 2 === 0 ? new Date(day.timestamp).toLocaleDateString("en-GB", { day: "2-digit" }) : "";
        return '<div class="bar-col" title="' + esc(day.date + ": " + day.count + " views") + '"><i style="height:' + height + 'px"></i><span>' + label + "</span></div>";
      }).join("");
    });
    const refs = $("#referrerList");
    if (refs) {
      if (traffic && traffic.referrers && traffic.referrers.length) {
        refs.innerHTML = traffic.referrers.slice(0, 5).map((item) =>
          '<div class="ref-row"><span>' + esc(item.referrer || "Direct") + "</span><b>" + Number(item.count || 0).toLocaleString("en-US") + "</b></div>"
        ).join("");
      } else {
        refs.innerHTML = "";
      }
    }
    const status = $("#trafficStatus");
    if (status) {
      status.textContent = traffic ? "Live" : state.settings.token ? "Waiting" : "Not connected";
      status.classList.toggle("pill-muted", !traffic);
    }
  }
  /* ---------- projects table ---------- */
  function filteredProjects() {
    return state.content.projects.filter((project) => {
      if (state.projectFilter !== "all" && project.category !== state.projectFilter) return false;
      if (!state.search) return true;
      const haystack = [project.title, project.description, project.year, (project.tags || []).join(" ")].join(" ").toLowerCase();
      return haystack.indexOf(state.search) !== -1;
    });
  }

  function renderProjects() {
    const rows = filteredProjects();
    const tbody = $("#projectRows");
    const empty = $("#projectsEmpty");
    if (!tbody) return;
    tbody.innerHTML = rows.map((project) => {
      const index = state.content.projects.indexOf(project);
      const media = (project.media || []).length;
      return '<tr data-id="' + esc(project.id) + '">' +
        '<td><div class="project-cell"><img class="project-thumb" src="' + esc(assetUrl(project.thumbnail)) + '" alt="" loading="lazy" onerror="this.src=\'' + PLACEHOLDER + '\'">' +
        "<span><b>" + esc(project.title) + "</b><small>" + esc(project.id) + "</small></span></div></td>" +
        '<td><span class="cat-pill cat-' + esc(project.category) + '"><span class="status-dot"></span>' + esc(CATEGORIES[project.category]) + "</span></td>" +
        '<td class="hide-sm">' + esc(project.year || "—") + "</td>" +
        '<td class="hide-sm">' + (media ? media + " file" + (media === 1 ? "" : "s") : "—") + "</td>" +
        "<td>" + (project.featured ? '<span class="pill">Featured</span>' : '<span class="pill pill-muted">Standard</span>') + "</td>" +
        '<td><div class="row-actions">' +
        '<button class="icon-btn" data-action="up" data-id="' + esc(project.id) + '" aria-label="Move up" ' + (index === 0 ? "disabled" : "") + ">" + icon("arrow-up") + "</button>" +
        '<button class="icon-btn" data-action="down" data-id="' + esc(project.id) + '" aria-label="Move down" ' + (index === state.content.projects.length - 1 ? "disabled" : "") + ">" + icon("arrow-down") + "</button>" +
        '<button class="icon-btn" data-action="edit" data-id="' + esc(project.id) + '" aria-label="Edit project">' + icon("edit") + "</button>" +
        '<button class="icon-btn" data-action="delete" data-id="' + esc(project.id) + '" aria-label="Delete project">' + icon("trash") + "</button>" +
        "</div></td></tr>";
    }).join("");
    if (empty) empty.hidden = rows.length > 0;
    if (!rows.length) {
      tbody.innerHTML = "";
      const hasAny = state.content.projects.length > 0;
      if (empty) {
        const title = empty.querySelector("h3");
        const copy = empty.querySelector("p");
        if (title) title.textContent = hasAny ? "No matching projects" : "No projects yet";
        if (copy) copy.textContent = hasAny ? "Try a different search or category filter." : "Add your first project to start building the case-study grid.";
      }
    }
    $$("[data-project-count]").forEach((el) => { el.textContent = String(state.content.projects.length); });
  }
  async function onProjectRowClick(event) {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const action = button.getAttribute("data-action");
    const id = button.getAttribute("data-id");
    const project = state.content.projects.find((item) => item.id === id);
    if (!project) return;
    if (action === "edit") { openProjectEditor(id); return; }
    if (action === "delete") {
      const ok = await confirmAction("Delete project?", '"' + project.title + '" will be removed from the draft. Uploaded files stay in local storage until you clear them.', "Delete project");
      if (!ok) return;
      state.content.projects = state.content.projects.filter((item) => item.id !== id);
      saveDraft();
      renderProjects();
      renderOverview();
      toast("Project removed from the draft.");
      return;
    }
    const index = state.content.projects.indexOf(project);
    const target = action === "up" ? index - 1 : index + 1;
    if (target < 0 || target >= state.content.projects.length) return;
    state.content.projects.splice(index, 1);
    state.content.projects.splice(target, 0, project);
    saveDraft();
    renderProjects();
    renderOverview();
  }
  /* ---------- project editor ---------- */
  function newProject() {
    return {
      id: "", category: "software", title: "", description: "",
      year: String(new Date().getFullYear()), thumbnail: "", featured: false,
      tags: [], links: { github: "", figma: "", live: "" }, video: null, media: []
    };
  }

  function openProjectEditor(id) {
    const existing = id ? state.content.projects.find((project) => project.id === id) : null;
    const project = existing ? clone(existing) : newProject();
    state.editingId = existing ? existing.id : null;
    state.editingProject = project;
    state.editorAssets = [];
    $("#projectForm").reset();
    $("#projectId").value = existing ? existing.id : "";
    $("#projectDialogTitle").textContent = existing ? "Edit project" : "New project";
    $("#deleteProject").hidden = !existing;
    $("#projectTitle").value = project.title || "";
    $("#projectDescription").value = project.description || "";
    $("#projectYear").value = project.year || "";
    $("#projectTags").value = (project.tags || []).join(", ");
    $("#projectFeatured").checked = Boolean(project.featured);
    $("#projectGithub").value = (project.links && project.links.github) || "";
    $("#projectFigma").value = (project.links && project.links.figma) || "";
    $("#projectLive").value = (project.links && project.links.live) || "";
    $("#projectVideo").value = (project.video && project.video.url) || "";
    const categoryInput = $('input[name="category"][value="' + project.category + '"]');
    if (categoryInput) categoryInput.checked = true;
    renderThumbPreview();
    renderMediaList();
    updateVideoUI();
    applyCategoryUI(project.category);
    const error = $("#projectError");
    if (error) error.textContent = "";
    const dialog = $("#projectEditor");
    if (!dialog.open) dialog.showModal();
    document.body.classList.add("is-locked");
    setTimeout(() => $("#projectTitle").focus(), 40);
  }

  function closeProjectEditor() {
    const dialog = $("#projectEditor");
    if (dialog && dialog.open) dialog.close();
    document.body.classList.remove("is-locked");
    state.editingProject = null;
    state.editingId = null;
    state.editorAssets = [];
  }
  function currentCategory() {
    const selected = $('input[name="category"]:checked');
    return selected ? selected.value : "software";
  }
  function applyCategoryUI(category) {
    $("#linkGithubWrap").hidden = category !== "software";
    $("#linkFigmaWrap").hidden = category !== "ui";
    $("#linkLiveWrap").hidden = category === "video";
    $("#linksBlock").hidden = category === "video";
    $("#videoHelp").textContent = category === "video"
      ? "Paste the YouTube or Google Drive link. It plays inline on the site."
      : "Optional demo video — YouTube or Google Drive. Plays inline.";
  }

  function parseVideoUrl(raw) {
    const url = String(raw || "").trim();
    if (!url) return null;
    let match = url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/))([A-Za-z0-9_-]{6,})/i);
    if (match) return { provider: "youtube", url, id: match[1] };
    match = url.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?id=)([A-Za-z0-9_-]{10,})/i);
    if (match) return { provider: "drive", url, id: match[1] };
    if (/\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(url)) return { provider: "file", url, id: "" };
    return { provider: "link", url, id: "" };
  }

  function updateVideoUI() {
    const project = state.editingProject;
    if (!project) return;
    const video = parseVideoUrl($("#projectVideo").value);
    project.video = video;
    const pill = $("#videoProvider");
    const hint = $("#videoHint");
    const preview = $("#videoPreview");
    const labels = { youtube: "YouTube", drive: "Google Drive", file: "Video file", link: "Unsupported" };
    pill.textContent = video ? labels[video.provider] || "Link" : "No link";
    pill.classList.toggle("pill-muted", !video);
    pill.classList.toggle("pill-danger", Boolean(video && video.provider === "link"));
    if (!video) {
      hint.textContent = "Paste a YouTube or Google Drive link — the thumbnail can be pulled automatically.";
      preview.hidden = true;
      preview.innerHTML = "";
      return;
    }
    if (video.provider === "link") {
      hint.textContent = "Only YouTube and Google Drive links can be embedded. Paste a share link from either service.";
      preview.hidden = true;
      preview.innerHTML = "";
      return;
    }
    hint.textContent = video.provider === "youtube" ? "YouTube video detected. Use the video frame button to pull the thumbnail." :
      video.provider === "drive" ? "Google Drive file detected. Make sure link sharing is on so visitors can play it." :
      "Direct video file detected. It plays with the native player.";
    if (video.provider === "youtube" || video.provider === "drive") {
      const src = video.provider === "youtube"
        ? "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(video.id)
        : "https://drive.google.com/file/d/" + encodeURIComponent(video.id) + "/preview";
      preview.hidden = false;
      preview.innerHTML = '<iframe src="' + esc(src) + '" title="Video preview" loading="lazy" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>';
    } else {
      preview.hidden = true;
      preview.innerHTML = "";
    }
  }

  function renderThumbPreview() {
    const box = $("#thumbPreview");
    const project = state.editingProject;
    if (!box || !project) return;
    const img = box.querySelector("img");
    const has = Boolean(project.thumbnail);
    box.classList.toggle("has-image", has);
    if (has) {
      img.src = assetUrl(project.thumbnail);
      img.onerror = () => { img.src = PLACEHOLDER; };
    } else {
      img.removeAttribute("src");
    }
    $("#thumbNote").textContent = has && /^https?:/i.test(project.thumbnail)
      ? "Using a remote thumbnail URL. Upload an image to control the crop."
      : "JPG, PNG or WebP. Resized to 1600px and saved as WebP.";
  }
  async function prepareImage(file, max = 1600, quality = 0.84) {
    if (!file.type.startsWith("image/")) throw new Error("That file is not an image.");
    let bitmap;
    if ("createImageBitmap" in window) {
      try { bitmap = await createImageBitmap(file); } catch (error) { bitmap = null; }
    }
    if (!bitmap) {
      bitmap = await new Promise((resolve, reject) => {
        const image = new Image();
        const url = URL.createObjectURL(file);
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("Could not read that image."));
        image.src = url;
      });
    }
    const width = bitmap.width;
    const height = bitmap.height;
    if (!width || !height) throw new Error("That image has no usable dimensions.");
    const scale = Math.min(1, max / Math.max(width, height));
    const outW = Math.max(1, Math.round(width * scale));
    const outH = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, outW, outH);
    if (bitmap.close) bitmap.close();
    let blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", quality));
    let ext = "webp";
    if (!blob) {
      blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
      ext = "jpg";
    }
    if (!blob) throw new Error("Could not compress that image.");
    return { blob, ext, width: outW, height: outH };
  }

  async function handleThumbFile(file) {
    const project = state.editingProject;
    if (!project || !file) return;
    if (file.size > 8 * 1024 * 1024) { toast("Thumbnail is larger than 8MB.", "error"); return; }
    try {
      toast("Optimising thumbnail…");
      const image = await prepareImage(file, 1600, 0.84);
      const path = "assets/uploads/thumb-" + slugify(project.title || "project") + "-" + uid() + "." + image.ext;
      await dbPut(path, image.blob, { name: file.name, type: image.blob.type });
      state.assets.set(path, { blob: image.blob, name: file.name, type: image.blob.type, size: image.blob.size });
      state.editorAssets.push(path);
      project.thumbnail = path;
      renderThumbPreview();
      toast("Thumbnail ready — " + image.width + "×" + image.height + ".");
    } catch (error) {
      toast(error.message || "Could not process that image.", "error");
    }
  }

  function setThumbFromVideo() {
    const project = state.editingProject;
    if (!project) return;
    const video = parseVideoUrl($("#projectVideo").value);
    if (!video || video.provider === "link" || video.provider === "file") {
      toast("Add a YouTube or Google Drive link first.", "error");
      return;
    }
    project.thumbnail = video.provider === "youtube"
      ? "https://i.ytimg.com/vi/" + video.id + "/maxresdefault.jpg"
      : "https://drive.google.com/thumbnail?id=" + video.id + "&sz=w1280";
    renderThumbPreview();
    toast("Video thumbnail applied. Upload an image to override it.");
  }

  function renderMediaList() {
    const list = $("#mediaList");
    const project = state.editingProject;
    if (!list || !project) return;
    const media = project.media || [];
    $("#mediaCount").textContent = media.length + (media.length === 1 ? " file" : " files");
    list.innerHTML = media.map((item, index) => {
      const isPdf = item.type === "pdf" || /\.pdf$/i.test(item.url || "");
      const preview = isPdf
        ? '<span class="file-icon">' + icon("file") + "</span>"
        : '<img src="' + esc(assetUrl(item.url)) + '" alt="" onerror="this.style.display=\'none\'">';
      return '<div class="media-item">' + preview +
        '<span class="media-name"><b>' + esc(item.name || "File " + (index + 1)) + "</b><small>" + (isPdf ? "PDF" : "Image") + " · " + esc(item.url || "") + "</small></span>" +
        '<button class="icon-btn" type="button" data-media-action="up" data-index="' + index + '" aria-label="Move up" ' + (index === 0 ? "disabled" : "") + ">" + icon("arrow-up") + "</button>" +
        '<button class="icon-btn" type="button" data-media-action="down" data-index="' + index + '" aria-label="Move down" ' + (index === media.length - 1 ? "disabled" : "") + ">" + icon("arrow-down") + "</button>" +
        '<button class="icon-btn" type="button" data-media-action="remove" data-index="' + index + '" aria-label="Remove file">' + icon("close") + "</button></div>";
    }).join("");
  }

  function onMediaListClick(event) {
    const button = event.target.closest("button[data-media-action]");
    if (!button || !state.editingProject) return;
    const index = Number(button.getAttribute("data-index"));
    const media = state.editingProject.media;
    const action = button.getAttribute("data-media-action");
    if (action === "remove") {
      media.splice(index, 1);
    } else {
      const target = action === "up" ? index - 1 : index + 1;
      if (target < 0 || target >= media.length) return;
      const item = media.splice(index, 1)[0];
      media.splice(target, 0, item);
    }
    renderMediaList();
  }

  async function handleMediaFiles(files) {
    const project = state.editingProject;
    if (!project || !files || !files.length) return;
    let added = 0;
    for (const file of Array.from(files)) {
      const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
      const isImage = file.type.startsWith("image/");
      if (!isPdf && !isImage) { toast(file.name + " is not an image or PDF.", "error"); continue; }
      if (isPdf && file.size > 12 * 1024 * 1024) { toast(file.name + " is larger than 12MB.", "error"); continue; }
      if (isImage && file.size > 8 * 1024 * 1024) { toast(file.name + " is larger than 8MB.", "error"); continue; }
      try {
        let blob = file;
        let ext = isPdf ? "pdf" : "jpg";
        let width = 0;
        let height = 0;
        if (isImage) {
          const image = await prepareImage(file, 1800, 0.82);
          blob = image.blob;
          ext = image.ext;
          width = image.width;
          height = image.height;
        }
        const path = "assets/uploads/" + slugify(project.title || "project") + "-" + uid() + "." + ext;
        await dbPut(path, blob, { name: file.name, type: isPdf ? "application/pdf" : blob.type });
        state.assets.set(path, { blob, name: file.name, type: isPdf ? "application/pdf" : blob.type, size: blob.size });
        state.editorAssets.push(path);
        project.media.push({ type: isPdf ? "pdf" : "image", url: path, name: file.name, width, height });
        added += 1;
      } catch (error) {
        toast(error.message || ("Could not add " + file.name), "error");
      }
    }
    renderMediaList();
    if (added) toast(added + (added === 1 ? " file added." : " files added."));
  }
  function uniqueProjectId(base) {
    const ids = new Set(state.content.projects.map((project) => project.id));
    let id = base;
    let n = 2;
    while (ids.has(id)) { id = base + "-" + n; n += 1; }
    return id;
  }

  function showProjectError(message) {
    const el = $("#projectError");
    if (!el) return;
    el.textContent = message;
    el.classList.toggle("is-error", Boolean(message));
    if (message) el.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  function saveProject(preview = false) {
    const project = state.editingProject;
    if (!project) return;
    const title = $("#projectTitle").value.trim();
    const description = $("#projectDescription").value.trim();
    const category = currentCategory();
    const year = $("#projectYear").value.trim();
    const video = parseVideoUrl($("#projectVideo").value);
    if (title.length < 2) { showProjectError("Give the project a name."); $("#projectTitle").focus(); return; }
    if (description.length < 12) { showProjectError("Add a short description — at least a sentence."); $("#projectDescription").focus(); return; }
    if (video && video.provider === "link") { showProjectError("Use a YouTube or Google Drive link for video."); $("#projectVideo").focus(); return; }
    if (category === "video" && !video) { showProjectError("Video projects need a YouTube or Google Drive link."); $("#projectVideo").focus(); return; }
    const linkValues = {
      github: $("#projectGithub").value.trim(),
      figma: $("#projectFigma").value.trim(),
      live: $("#projectLive").value.trim()
    };
    for (const key of Object.keys(linkValues)) {
      if (linkValues[key] && !/^https?:\/\//i.test(linkValues[key])) {
        showProjectError("Links must start with http:// or https://");
        return;
      }
    }
    project.title = title;
    project.description = description;
    project.category = category;
    project.year = year;
    project.featured = $("#projectFeatured").checked;
    project.tags = $("#projectTags").value.split(",").map((tag) => tag.trim()).filter(Boolean).slice(0, 6);
    project.links = linkValues;
    project.video = video;
    if (category === "video" && !project.thumbnail && (video.provider === "youtube" || video.provider === "drive")) {
      project.thumbnail = video.provider === "youtube"
        ? "https://i.ytimg.com/vi/" + video.id + "/maxresdefault.jpg"
        : "https://drive.google.com/thumbnail?id=" + video.id + "&sz=w1280";
    }
    const isNew = !state.editingId;
    if (isNew) {
      project.id = uniqueProjectId(slugify(title));
      state.content.projects.unshift(project);
    } else {
      const index = state.content.projects.findIndex((item) => item.id === state.editingId);
      if (index !== -1) state.content.projects[index] = project;
    }
    saveDraft();
    renderProjects();
    renderOverview();
    closeProjectEditor();
    if (preview) {
      toast("Saved to draft — opening the live preview.");
      setTimeout(() => window.open("../index.html?draft=1#work", "_blank", "noopener"), 250);
    } else {
      toast(isNew ? "Project added to the draft." : "Project updated in the draft.");
    }
  }

  async function deleteEditingProject() {
    const project = state.editingProject;
    if (!project || !state.editingId) return;
    const ok = await confirmAction("Delete project?", '"' + project.title + '" will be removed from the draft. This cannot be undone after publishing.', "Delete project");
    if (!ok) return;
    state.content.projects = state.content.projects.filter((item) => item.id !== state.editingId);
    saveDraft();
    closeProjectEditor();
    renderProjects();
    renderOverview();
    toast("Project removed from the draft.");
  }

  /* ---------- bulk import (YouTube / Google Drive / Excel) ---------- */
  const GOOGLE_KEY_STORAGE = "cs.admin.googleKey.v1";
  const SHEETJS_URL = "https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js";
  const BULK_LIMIT = 300;
  const EXCEL_COLUMNS = {
    category: ["category", "type"], title: ["title", "name", "projectname"], description: ["description", "desc"],
    year: ["year"], tags: ["tags"], thumbnail: ["thumbnail", "image", "thumb"], github: ["github"],
    figma: ["figma"], live: ["live", "liveurl", "demo"], video: ["video", "videourl", "youtube", "drive"], featured: ["featured", "feature"]
  };
  const bulk = { source: "youtube", items: [], busy: false };
  const bulkEl = (id) => document.getElementById(id);

  function loadSheetJS() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = SHEETJS_URL;
      script.async = true;
      script.onload = () => (window.XLSX ? resolve(window.XLSX) : reject(new Error("The Excel reader did not load.")));
      script.onerror = () => reject(new Error("Could not load the Excel reader. Check your internet connection."));
      document.head.appendChild(script);
    });
  }

  function setBulkStatus(text, type = "") {
    const el = bulkEl("bulkStatus");
    el.textContent = text;
    el.classList.toggle("is-error", type === "error");
  }

  function cleanText(value, max) {
    return String(value || "").replace(/\s+/g, " ").trim().slice(0, max);
  }

  function bulkProject(fields) {
    return Object.assign(newProject(), {
      category: fields.category,
      title: cleanText(fields.title, 90),
      description: cleanText(fields.description, 420),
      year: fields.year || String(new Date().getFullYear()),
      thumbnail: fields.thumbnail || "",
      tags: fields.tags || [],
      links: Object.assign({ github: "", figma: "", live: "" }, fields.links || {}),
      video: fields.video || null,
      featured: Boolean(fields.featured)
    });
  }

  function fillDescription(project) {
    if (project.description.length < 12) {
      project.description = project.title + (project.category === "video" ? " \u2014 video project." : " \u2014 " + CATEGORIES[project.category] + " project.");
    }
  }

  function bulkIssues(project) {
    const issues = [];
    if (project.title.length < 2) issues.push("Missing title");
    if (project.description.length < 12) issues.push("Description needs 12+ characters");
    if (project.category === "video" && !project.video) issues.push("Video projects need a YouTube or Drive link");
    if (project.video && project.video.provider === "link") issues.push("Video must be a YouTube or Drive link");
    if (project.thumbnail && !/^https?:\/\//i.test(project.thumbnail)) issues.push("Thumbnail must be an https:// link");
    Object.keys(project.links).forEach((key) => {
      if (project.links[key] && !/^https?:\/\//i.test(project.links[key])) issues.push(key + " link must start with https://");
    });
    return issues;
  }

  function parseYouTubeLink(raw) {
    const text = String(raw || "").trim();
    if (!text) return null;
    let url;
    try { url = new URL(/^https?:\/\//i.test(text) ? text : "https://" + text); } catch (error) { return null; }
    if (!/(^|\.)youtube\.com$|^youtu\.be$/i.test(url.hostname)) return null;
    const list = url.searchParams.get("list");
    if (list) return { type: "playlist", id: list };
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] === "channel" && parts[1]) return { type: "channel", id: parts[1] };
    if (parts[0] && parts[0].startsWith("@")) return { type: "handle", id: parts[0] };
    if (parts[0] === "user" && parts[1]) return { type: "user", id: parts[1] };
    if (parts[0] === "c" && parts[1]) return { type: "custom", id: parts[1] };
    return null;
  }

  function parseDriveFolder(raw) {
    const text = String(raw || "").trim();
    const match = text.match(/folders\/([A-Za-z0-9_-]{10,})/);
    if (match) return match[1];
    return /^[A-Za-z0-9_-]{20,}$/.test(text) ? text : "";
  }

  async function apiGet(base, params, key) {
    const url = new URL(base);
    Object.keys(params).forEach((name) => {
      if (params[name] !== "" && params[name] != null) url.searchParams.set(name, params[name]);
    });
    url.searchParams.set("key", key);
    let response;
    try {
      response = await fetch(url);
    } catch (error) {
      throw new Error("Could not reach Google. Check your internet connection and API key restrictions.");
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error((data.error && data.error.message) || ("Google API error " + response.status + "."));
    }
    return data;
  }

  async function resolveChannelId(link, key) {
    if (link.type === "channel") return link.id;
    let data;
    if (link.type === "custom") {
      data = await apiGet("https://www.googleapis.com/youtube/v3/search", { part: "snippet", type: "channel", q: link.id, maxResults: 1 }, key);
      const hit = data.items && data.items[0];
      if (hit) return (hit.id && hit.id.channelId) || hit.snippet.channelId;
    } else {
      const params = link.type === "handle" ? { part: "id", forHandle: link.id } : { part: "id", forUsername: link.id };
      data = await apiGet("https://www.googleapis.com/youtube/v3/channels", params, key);
      if (data.items && data.items[0]) return data.items[0].id;
    }
    throw new Error("Could not find that YouTube channel. Try the channel link from the channel's About page.");
  }

  async function fetchYouTube(key) {
    const link = parseYouTubeLink(bulkEl("ytLink").value);
    if (!link) throw new Error("Paste a YouTube channel link (youtube.com/@name or /channel/UC\u2026) or a playlist link.");
    let playlistId = link.type === "playlist" ? link.id : "";
    if (!playlistId) {
      const channelId = await resolveChannelId(link, key);
      const data = await apiGet("https://www.googleapis.com/youtube/v3/channels", { part: "contentDetails", id: channelId }, key);
      const uploads = data.items && data.items[0] && data.items[0].contentDetails.relatedPlaylists.uploads;
      if (!uploads) throw new Error("Could not read the uploads list for that channel.");
      playlistId = uploads;
    }
    const category = bulkEl("bulkCategory").value;
    const projects = [];
    let pageToken = "";
    do {
      const data = await apiGet("https://www.googleapis.com/youtube/v3/playlistItems", { part: "snippet,contentDetails", playlistId, maxResults: 50, pageToken }, key);
      (data.items || []).forEach((entry) => {
        const videoId = entry.contentDetails && entry.contentDetails.videoId;
        const snippet = entry.snippet || {};
        if (!videoId || /^(Private|Deleted) video$/.test(snippet.title || "")) return;
        const project = bulkProject({
          category,
          title: snippet.title,
          description: snippet.description,
          year: String(entry.contentDetails.videoPublishedAt || snippet.publishedAt || "").slice(0, 4),
          thumbnail: "https://i.ytimg.com/vi/" + videoId + "/hqdefault.jpg",
          video: { provider: "youtube", url: "https://www.youtube.com/watch?v=" + videoId, id: videoId }
        });
        fillDescription(project);
        projects.push(project);
      });
      pageToken = data.nextPageToken || "";
      setBulkStatus("Found " + projects.length + " videos so far\u2026");
    } while (pageToken && projects.length < BULK_LIMIT);
    return projects.slice(0, BULK_LIMIT);
  }

  async function fetchDrive(key) {
    const folderId = parseDriveFolder(bulkEl("driveLink").value);
    if (!folderId) throw new Error("Paste a Google Drive folder link (drive.google.com/drive/folders/\u2026).");
    const files = [];
    let pageToken = "";
    do {
      const data = await apiGet("https://www.googleapis.com/drive/v3/files", {
        q: "'" + folderId + "' in parents and trashed = false",
        fields: "nextPageToken,files(id,name,mimeType,createdTime,description)",
        pageSize: 1000,
        pageToken,
        supportsAllDrives: true,
        includeItemsFromAllDrives: true
      }, key);
      files.push(...(data.files || []));
      pageToken = data.nextPageToken || "";
    } while (pageToken);
    const category = bulkEl("bulkCategory").value;
    const videos = files.filter((file) => /^video\//.test(file.mimeType || ""));
    const images = files.filter((file) => /^image\//.test(file.mimeType || ""));
    const baseName = (name) => String(name || "").replace(/\.[^.]+$/, "").trim();
    const thumbFor = (id) => "https://drive.google.com/thumbnail?id=" + encodeURIComponent(id) + "&sz=w1280";
    const yearOf = (file) => String(file.createdTime || "").slice(0, 4);
    let projects;
    if (videos.length) {
      const imageByName = new Map();
      images.forEach((image) => {
        const key2 = baseName(image.name).toLowerCase();
        if (!imageByName.has(key2)) imageByName.set(key2, image);
      });
      projects = videos.map((file) => {
        const image = imageByName.get(baseName(file.name).toLowerCase());
        const project = bulkProject({
          category,
          title: baseName(file.name),
          description: file.description,
          year: yearOf(file),
          thumbnail: thumbFor(image ? image.id : file.id),
          video: { provider: "drive", url: "https://drive.google.com/file/d/" + file.id + "/view", id: file.id }
        });
        fillDescription(project);
        return project;
      });
    } else {
      projects = images.map((file) => {
        const project = bulkProject({ category, title: baseName(file.name), description: file.description, year: yearOf(file), thumbnail: thumbFor(file.id) });
        fillDescription(project);
        return project;
      });
    }
    return projects.slice(0, BULK_LIMIT);
  }

  function parseExcelCategory(value) {
    const text = String(value || "").toLowerCase();
    if (/video/.test(text)) return "video";
    if (/\bui\b|design/.test(text)) return "ui";
    if (/soft|dev/.test(text)) return "software";
    return "";
  }

  async function readExcelFile(file) {
    setBulkStatus("Reading " + file.name + "\u2026");
    const XLSX = await loadSheetJS();
    const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(sheet, { defval: "", raw: false });
    if (!rows.length) throw new Error("The first sheet is empty.");
    const headers = Object.keys(rows[0]);
    const columns = {};
    Object.keys(EXCEL_COLUMNS).forEach((field) => {
      columns[field] = headers.find((header) => EXCEL_COLUMNS[field].includes(header.toLowerCase().replace(/[^a-z]/g, ""))) || "";
    });
    if (!columns.title) throw new Error("No Title column found. Download the template to see the expected columns.");
    const items = [];
    rows.forEach((row, index) => {
      const get = (field) => (columns[field] ? String(row[columns[field]] == null ? "" : row[columns[field]]).trim() : "");
      if (!Object.keys(columns).some((field) => get(field))) return;
      const category = parseExcelCategory(get("category"));
      const year = get("year").match(/\d{4}/);
      const project = bulkProject({
        category: category || "software",
        title: get("title"),
        description: get("description"),
        year: year ? year[0] : "",
        tags: get("tags").split(",").map((tag) => tag.trim()).filter(Boolean).slice(0, 6),
        thumbnail: get("thumbnail"),
        links: { github: get("github"), figma: get("figma"), live: get("live") },
        video: parseVideoUrl(get("video")),
        featured: /^(yes|y|true|1|x)$/i.test(get("featured"))
      });
      const issues = bulkIssues(project);
      if (!category) issues.unshift("Category must be software, ui or video");
      items.push({ project, issues, include: issues.length === 0, row: index + 2 });
    });
    return items;
  }

  function renderBulkList() {
    const list = bulkEl("bulkList");
    if (!bulk.items.length) {
      list.innerHTML = "";
      updateBulkFoot();
      return;
    }
    list.innerHTML = '<div class="bulk-toolbar"><label class="check"><input type="checkbox" id="bulkAll" checked><span>Select all valid</span></label></div>' +
      bulk.items.map((item, index) => {
        const project = item.project;
        const invalid = item.issues.length > 0;
        const thumb = project.thumbnail ? '<img src="' + esc(project.thumbnail) + '" alt="" loading="lazy">' : icon("video");
        const meta = CATEGORIES[project.category] + (project.year ? " \u00b7 " + esc(project.year) : "") + (item.row ? " \u00b7 row " + item.row : "");
        return '<label class="bulk-row' + (invalid ? " is-invalid" : "") + '">' +
          '<input type="checkbox" data-bulk-index="' + index + '"' + (item.include ? " checked" : "") + (invalid ? " disabled" : "") + ">" +
          '<span class="bulk-thumb">' + thumb + "</span>" +
          '<span class="bulk-info"><b>' + esc(project.title || "(no title)") + "</b><small>" + meta + "</small>" +
          (invalid ? '<small class="issue">' + esc(item.issues.join(" \u00b7 ")) + "</small>" : "") + "</span></label>";
      }).join("");
    updateBulkFoot();
  }

  function updateBulkFoot() {
    const selected = bulk.items.filter((item) => item.include).length;
    const invalid = bulk.items.filter((item) => item.issues.length).length;
    bulkEl("bulkAdd").disabled = !selected;
    bulkEl("bulkCount").textContent = bulk.items.length
      ? selected + " of " + bulk.items.length + " selected" + (invalid ? " \u00b7 " + invalid + " need fixing" : "")
      : "";
    const all = bulkEl("bulkAll");
    if (all) {
      const valid = bulk.items.filter((item) => !item.issues.length);
      all.checked = valid.length > 0 && valid.every((item) => item.include);
    }
  }

  function setBulkItems(items) {
    bulk.items = items;
    renderBulkList();
    if (!bulk.items.length) setBulkStatus("Nothing found to import.", "error");
    else setBulkStatus(bulk.items.length + " item(s) ready. Untick anything you don\u2019t want, then add to the draft.");
  }

  function setBulkBusy(value) {
    bulk.busy = value;
    const button = bulkEl("bulkFetch");
    button.disabled = value;
    button.textContent = value ? "Working\u2026" : "Fetch projects";
  }

  async function runBulkFetch() {
    if (bulk.busy) return;
    const key = bulkEl("googleKey").value.trim();
    if (!key) { setBulkStatus("Paste your Google API key first.", "error"); bulkEl("googleKey").focus(); return; }
    localStorage.setItem(GOOGLE_KEY_STORAGE, key);
    setBulkBusy(true);
    setBulkStatus("Fetching from " + (bulk.source === "youtube" ? "YouTube" : "Google Drive") + "\u2026");
    try {
      const projects = bulk.source === "youtube" ? await fetchYouTube(key) : await fetchDrive(key);
      setBulkItems(projects.map((project) => {
        const issues = bulkIssues(project);
        return { project, issues, include: issues.length === 0, row: 0 };
      }));
    } catch (error) {
      bulk.items = [];
      renderBulkList();
      setBulkStatus(error.message || "Import failed.", "error");
    } finally {
      setBulkBusy(false);
    }
  }

  async function onExcelChosen(file) {
    if (!file) return;
    bulk.items = [];
    renderBulkList();
    try {
      setBulkItems(await readExcelFile(file));
    } catch (error) {
      setBulkStatus(error.message || "Could not read that file.", "error");
    }
  }

  function setBulkSource(source) {
    bulk.source = source;
    $$("[data-bulk-source]").forEach((button) => button.classList.toggle("is-active", button.getAttribute("data-bulk-source") === source));
    $$("[data-bulk-panel]").forEach((panel) => { panel.hidden = panel.getAttribute("data-bulk-panel") !== source; });
    bulkEl("bulkOptions").hidden = source === "excel";
    bulkEl("bulkFetch").hidden = source === "excel";
    bulk.items = [];
    renderBulkList();
    setBulkStatus("");
  }

  function openBulkDialog() {
    bulkEl("googleKey").value = localStorage.getItem(GOOGLE_KEY_STORAGE) || "";
    bulkEl("excelInput").value = "";
    setBulkSource(bulk.source);
    const dialog = bulkEl("bulkDialog");
    if (!dialog.open) dialog.showModal();
    document.body.classList.add("is-locked");
  }

  function addBulkToDraft() {
    const chosen = bulk.items.filter((item) => item.include && !item.issues.length);
    if (!chosen.length) return;
    const ids = new Set(state.content.projects.map((project) => project.id));
    const fresh = chosen.map((item) => {
      const base = slugify(item.project.title);
      let id = base;
      let n = 2;
      while (ids.has(id)) { id = base + "-" + n; n += 1; }
      ids.add(id);
      item.project.id = id;
      return item.project;
    });
    state.content.projects.unshift(...fresh);
    saveDraft();
    renderProjects();
    renderOverview();
    bulk.items = [];
    renderBulkList();
    bulkEl("bulkDialog").close();
    toast(fresh.length + " project(s) added to the draft.");
  }

  async function downloadExcelTemplate() {
    const XLSX = await loadSheetJS();
    const header = ["Category", "Title", "Description", "Year", "Tags", "Thumbnail", "GitHub", "Figma", "Live", "Video", "Featured"];
    const rows = [
      header,
      ["software", "AttendLink \u2014 student attendance platform", "A web app that tracks attendance with QR check-ins for university courses.", "2025", "React, Supabase, PWA", "https://example.com/cover.jpg", "https://github.com/your-name/attendlink", "", "https://example.com", "", "yes"],
      ["ui", "Fintech dashboard redesign", "Dashboard concept for a personal finance app, focused on clarity of spending data.", "2024", "Figma, UX, Dashboard", "", "", "https://www.figma.com/file/your-file-id", "", "", "no"],
      ["video", "Motion reel 2025", "Edited short-form reel for a local brand campaign.", "2025", "Editing, Motion", "", "", "", "", "https://youtu.be/your-video-id", "no"]
    ];
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    sheet["!cols"] = header.map((name, i) => ({ wch: i === 1 ? 44 : i === 2 ? 64 : 20 }));
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, "Projects");
    XLSX.writeFile(workbook, "portfolio-projects-template.xlsx");
  }

  function initBulk() {
    $("#bulkOpen").addEventListener("click", openBulkDialog);
    $$("[data-bulk-source]").forEach((button) => button.addEventListener("click", () => setBulkSource(button.getAttribute("data-bulk-source"))));
    bulkEl("bulkFetch").addEventListener("click", runBulkFetch);
    bulkEl("bulkAdd").addEventListener("click", addBulkToDraft);
    bulkEl("excelTemplate").addEventListener("click", () => {
      downloadExcelTemplate().catch((error) => setBulkStatus(error.message, "error"));
    });
    const drop = bulkEl("excelDrop");
    const input = bulkEl("excelInput");
    drop.addEventListener("click", () => input.click());
    input.addEventListener("change", () => { onExcelChosen(input.files[0]); });
    drop.addEventListener("dragover", (event) => { event.preventDefault(); drop.classList.add("is-over"); });
    drop.addEventListener("dragleave", () => drop.classList.remove("is-over"));
    drop.addEventListener("drop", (event) => {
      event.preventDefault();
      drop.classList.remove("is-over");
      onExcelChosen(event.dataTransfer.files[0]);
    });
    bulkEl("bulkList").addEventListener("change", (event) => {
      if (event.target.id === "bulkAll") {
        bulk.items.forEach((item) => { if (!item.issues.length) item.include = event.target.checked; });
        renderBulkList();
        return;
      }
      const index = event.target.getAttribute("data-bulk-index");
      if (index != null && bulk.items[index]) bulk.items[index].include = event.target.checked;
      updateBulkFoot();
    });
    bulkEl("bulkDialog").addEventListener("click", (event) => { if (event.target === bulkEl("bulkDialog")) bulkEl("bulkDialog").close(); });
    bulkEl("bulkDialog").addEventListener("close", syncBodyLock);
  }

  function syncBodyLock() {
    const open = Boolean(($("#projectEditor") && $("#projectEditor").open) || ($("#confirmDialog") && $("#confirmDialog").open) || ($("#bulkDialog") && $("#bulkDialog").open));
    document.body.classList.toggle("is-locked", open);
  }

  function confirmAction(title, text, label = "Confirm") {
    const dialog = $("#confirmDialog");
    return new Promise((resolve) => {
      $("#confirmTitle").textContent = title;
      $("#confirmText").textContent = text;
      $("#confirmOk").textContent = label;
      let settled = false;
      const done = (value) => {
        if (settled) return;
        settled = true;
        dialog.close();
        resolve(value);
      };
      $("#confirmOk").onclick = () => done(true);
      $("#confirmCancel").onclick = () => done(false);
      dialog.addEventListener("close", () => { if (!settled) { settled = true; resolve(false); } }, { once: true });
      dialog.showModal();
      syncBodyLock();
    });
  }
  function initProjectEditor() {
    const dialog = $("#projectEditor");
    $("#projectForm").addEventListener("submit", (event) => { event.preventDefault(); saveProject(); });
    $$('input[name="category"]').forEach((input) => {
      input.addEventListener("change", () => {
        if (!state.editingProject) return;
        state.editingProject.category = currentCategory();
        applyCategoryUI(currentCategory());
      });
    });
    $("#projectVideo").addEventListener("input", updateVideoUI);
    $("#thumbPick").addEventListener("click", () => $("#thumbInput").click());
    $("#thumbInput").addEventListener("change", (event) => {
      const file = event.target.files && event.target.files[0];
      if (file) handleThumbFile(file);
      event.target.value = "";
    });
    $("#thumbFromVideo").addEventListener("click", setThumbFromVideo);
    $("#thumbRemove").addEventListener("click", () => {
      if (!state.editingProject) return;
      state.editingProject.thumbnail = "";
      renderThumbPreview();
    });
    const drop = $("#mediaDrop");
    const mediaInput = $("#mediaInput");
    drop.addEventListener("click", () => mediaInput.click());
    drop.addEventListener("dragover", (event) => { event.preventDefault(); drop.classList.add("is-over"); });
    drop.addEventListener("dragleave", () => drop.classList.remove("is-over"));
    drop.addEventListener("drop", (event) => {
      event.preventDefault();
      drop.classList.remove("is-over");
      handleMediaFiles(event.dataTransfer.files);
    });
    mediaInput.addEventListener("change", (event) => {
      handleMediaFiles(event.target.files);
      event.target.value = "";
    });
    $("#mediaList").addEventListener("click", onMediaListClick);
    $("#previewProject").addEventListener("click", () => saveProject(true));
    $("#deleteProject").addEventListener("click", deleteEditingProject);
    $("#projectForm").addEventListener("keydown", (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") { event.preventDefault(); saveProject(); }
    });
    dialog.addEventListener("close", () => {
      state.editingProject = null;
      state.editingId = null;
      state.editorAssets = [];
      syncBodyLock();
      $("#projectForm").reset();
    });
    dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
  }

  function initDialogs() {
    $$("[data-close-dialog]").forEach((button) => {
      button.addEventListener("click", () => {
        const dialog = button.closest("dialog");
        if (dialog) dialog.close();
      });
    });
    const confirm = $("#confirmDialog");
    confirm.addEventListener("click", (event) => { if (event.target === confirm) confirm.close(); });
    confirm.addEventListener("close", syncBodyLock);
    $("#projectEditor").addEventListener("close", syncBodyLock);
  }
  /* ---------- profile ---------- */
  const SOCIAL_ICONS = ["github", "linkedin", "facebook", "figma", "globe", "mail", "link"];
  const profileField = (name) => $('#profileForm [name="' + name + '"]');

  function fillProfileForm() {
    const profile = state.content.profile;
    ["name", "availability", "tagline", "email", "phone", "location", "timezone"].forEach((key) => {
      const field = profileField(key);
      if (field) field.value = profile[key] || "";
    });
    profileField("headline").value = (profile.headline || []).join("\n");
    profileField("roles").value = (profile.roles || []).join("\n");
    renderSocialRows(profile.socials || []);
    renderAvatarPreview();
  }

  function renderAvatarPreview() {
    const box = $("#avatarPreview");
    if (!box) return;
    const img = box.querySelector("img");
    const avatar = state.content.profile.avatar;
    if (avatar) {
      img.style.display = "";
      img.src = assetUrl(avatar);
      img.onerror = () => { img.style.display = "none"; };
    } else {
      img.removeAttribute("src");
      img.style.display = "none";
      box.style.background = "linear-gradient(145deg, var(--surface-3), var(--surface))";
    }
  }

  function socialRowMarkup(social = {}) {
    const iconName = SOCIAL_ICONS.includes(social.icon) ? social.icon : "link";
    return '<div class="social-row">' +
      '<input data-social="label" value="' + esc(social.label || "") + '" placeholder="GitHub" aria-label="Label">' +
      '<input data-social="url" type="url" value="' + esc(social.url || "") + '" placeholder="https://…" aria-label="URL">' +
      '<select data-social="icon" aria-label="Icon">' + SOCIAL_ICONS.map((name) =>
        '<option value="' + name + '"' + (name === iconName ? " selected" : "") + ">" + name.charAt(0).toUpperCase() + name.slice(1) + "</option>"
      ).join("") + "</select>" +
      '<button class="icon-btn" type="button" data-social-remove aria-label="Remove link">' + icon("close") + "</button></div>";
  }

  function renderSocialRows(socials) {
    $("#socialRows").innerHTML = socials.map((social) => socialRowMarkup(social)).join("");
  }
  function addSocialRow(social = {}) {
    $("#socialRows").insertAdjacentHTML("beforeend", socialRowMarkup(social));
    const rows = $$(".social-row", $("#socialRows"));
    const last = rows[rows.length - 1];
    if (last) last.querySelector('[data-social="url"]').focus();
  }
  function collectSocials() {
    return $$(".social-row", $("#socialRows")).map((row) => {
      const label = row.querySelector('[data-social="label"]').value.trim();
      const url = row.querySelector('[data-social="url"]').value.trim();
      const iconName = row.querySelector('[data-social="icon"]').value;
      return { label: label || iconName.charAt(0).toUpperCase() + iconName.slice(1), icon: iconName, url };
    }).filter((social) => social.url);
  }
  function applyProfile() {
    const profile = state.content.profile;
    const name = profileField("name").value.trim();
    const email = profileField("email").value.trim();
    const emailField = profileField("email");
    if (!name) { toast("A display name is required.", "error"); profileField("name").focus(); return false; }
    if (!email || (emailField && !emailField.checkValidity())) { toast("Enter a valid email address.", "error"); emailField.focus(); return false; }
    const socials = collectSocials();
    for (const social of socials) {
      try {
        const parsed = new URL(social.url);
        if (!/^https?:$/.test(parsed.protocol)) throw new Error("bad protocol");
      } catch (error) {
        toast("Social links must be full https:// URLs.", "error");
        return false;
      }
    }
    profile.name = name;
    profile.firstName = name.split(/\s+/)[0];
    profile.availability = profileField("availability").value.trim();
    profile.tagline = profileField("tagline").value.trim();
    profile.email = email;
    profile.phone = profileField("phone").value.trim();
    profile.phoneHref = profile.phone.replace(/[^\d+]/g, "");
    profile.location = profileField("location").value.trim();
    profile.timezone = profileField("timezone").value.trim();
    profile.headline = profileField("headline").value.split("\n").map((line) => line.trim()).filter(Boolean).slice(0, 4);
    profile.roles = profileField("roles").value.split("\n").map((line) => line.trim()).filter(Boolean).slice(0, 5);
    profile.socials = socials;
    saveDraft(true);
    renderAvatarPreview();
    renderOverview();
    updateSync();
    updatePublishSummary();
    toast("Profile saved to the draft.");
    return true;
  }


  async function handleAvatarFile(file) {
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) { toast("Photo is larger than 8MB.", "error"); return; }
    try {
      toast("Optimising portrait…");
      const image = await prepareImage(file, 900, 0.86);
      const path = "assets/uploads/avatar-" + uid() + "." + image.ext;
      await dbPut(path, image.blob, { name: file.name, type: image.blob.type });
      state.assets.set(path, { blob: image.blob, name: file.name, type: image.blob.type, size: image.blob.size });
      state.content.profile.avatar = path;
      renderAvatarPreview();
      saveDraft();
      updatePublishSummary();
      toast("Profile picture updated — remember to publish.");
    } catch (error) {
      toast(error.message || "Could not process that photo.", "error");
    }
  }

  function initProfile() {
    $("#profileForm").addEventListener("submit", (event) => { event.preventDefault(); applyProfile(); });
    $("#avatarPick").addEventListener("click", () => $("#avatarInput").click());
    $("#avatarInput").addEventListener("change", (event) => {
      const file = event.target.files && event.target.files[0];
      if (file) handleAvatarFile(file);
      event.target.value = "";
    });
    $("#avatarRemove").addEventListener("click", () => {
      state.content.profile.avatar = "";
      renderAvatarPreview();
      saveDraft();
      updatePublishSummary();
      toast("Profile picture removed from the draft.");
    });
    $("#addSocial").addEventListener("click", () => addSocialRow());
    $("#socialRows").addEventListener("click", (event) => {
      const button = event.target.closest("[data-social-remove]");
      if (!button) return;
      button.closest(".social-row").remove();
    });
  }


  /* ---------- content ---------- */
  const contentField = (name) => $('#contentForm [name="' + name + '"]');
  function statRowMarkup(stat = {}) {
    return '<div class="stat-row">' +
      '<input data-stat="value" value="' + esc(stat.value || "") + '" placeholder="7+" aria-label="Value">' +
      '<input data-stat="label" value="' + esc(stat.label || "") + '" placeholder="Years in video" aria-label="Label">' +
      '<input data-stat="note" value="' + esc(stat.note || "") + '" placeholder="Editing, motion & color" aria-label="Note">' +
      '<button class="icon-btn" type="button" data-stat-remove aria-label="Remove stat">' + icon("close") + "</button></div>";
  }
  function renderContentForm() {
    const about = state.content.about || {};
    contentField("aboutHeadline").value = about.headline || "";
    contentField("aboutParagraphs").value = (about.paragraphs || []).join("\n");
    contentField("aboutPrinciples").value = (about.principles || []).join("\n");
    $("#statsRows").innerHTML = (state.content.stats || []).map((stat) => statRowMarkup(stat)).join("");
  }
  function collectStats() {
    return $$(".stat-row", $("#statsRows")).map((row) => ({
      value: row.querySelector('[data-stat="value"]').value.trim(),
      label: row.querySelector('[data-stat="label"]').value.trim(),
      note: row.querySelector('[data-stat="note"]').value.trim()
    })).filter((stat) => stat.value || stat.label);
  }
  function applyContent() {
    const about = state.content.about || {};
    about.headline = contentField("aboutHeadline").value.trim();
    about.paragraphs = contentField("aboutParagraphs").value.split("\n").map((line) => line.trim()).filter(Boolean);
    about.principles = contentField("aboutPrinciples").value.split("\n").map((line) => line.trim()).filter(Boolean);
    state.content.about = about;
    state.content.stats = collectStats();
    saveDraft(true);
    updatePublishSummary();
    const hint = $("[data-content-hint]");
    if (hint) hint.textContent = "Saved to your local draft " + timeAgo(state.draftSavedAt) + ".";
    $("#contentJson").value = JSON.stringify(state.content, null, 2);
    toast("Content saved to the draft.");
  }
  async function copyJson() {
    const text = $("#contentJson").value;
    try {
      await navigator.clipboard.writeText(text);
      toast("JSON copied to the clipboard.");
    } catch (error) {
      $("#contentJson").select();
      document.execCommand("copy");
      toast("JSON copied.");
    }
  }
  async function applyJson() {
    const raw = $("#contentJson").value;
    let parsed;
    try { parsed = JSON.parse(raw); }
    catch (error) { toast("Invalid JSON: " + error.message, "error"); return; }
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.projects)) {
      toast("The JSON must include a projects array.", "error");
      return;
    }
    const ok = await confirmAction("Replace the whole draft?", "The editor will replace every section with this JSON. Your published site is untouched until you publish.", "Apply JSON");
    if (!ok) return;
    state.content = normalizeContent(parsed);
    saveDraft();
    renderAll();
    toast("Draft replaced from JSON.");
  }

  function initContent() {
    $("#contentForm").addEventListener("submit", (event) => { event.preventDefault(); applyContent(); });
    $("#addStat").addEventListener("click", () => {
      $("#statsRows").insertAdjacentHTML("beforeend", statRowMarkup());
      const rows = $$(".stat-row", $("#statsRows"));
      if (rows.length) rows[rows.length - 1].querySelector("input").focus();
    });
    $("#statsRows").addEventListener("click", (event) => {
      const button = event.target.closest("[data-stat-remove]");
      if (button) button.closest(".stat-row").remove();
    });
    $("#formatJson").addEventListener("click", () => {
      try {
        $("#contentJson").value = JSON.stringify(JSON.parse($("#contentJson").value), null, 2);
        toast("JSON formatted.");
      } catch (error) {
        toast("Invalid JSON: " + error.message, "error");
      }
    });
    $("#copyJson").addEventListener("click", copyJson);
    $("#applyJson").addEventListener("click", applyJson);
  }


  /* ---------- github ---------- */
  const ghField = (name) => $('#githubForm [name="' + name + '"]');
  function fillSettingsForm() {
    ["owner", "repo", "branch", "path", "token"].forEach((key) => {
      const field = ghField(key);
      if (field) field.value = state.settings[key] || "";
    });
  }
  function readSettingsForm() {
    ["owner", "repo", "branch", "path", "token"].forEach((key) => {
      const field = ghField(key);
      if (field) state.settings[key] = field.value.trim();
    });
    if (!state.settings.branch) state.settings.branch = "main";
    if (!state.settings.path) state.settings.path = "data/site.json";
    writeJSON(KEYS.github, state.settings);
  }
  function setConnection(label, ok) {
    const el = $("#connectionState");
    if (!el) return;
    el.textContent = label;
    el.classList.toggle("pill", ok);
    el.classList.toggle("pill-muted", !ok);
  }
  function repoPath(extra = "") {
    return "/repos/" + encodeURIComponent(state.settings.owner) + "/" + encodeURIComponent(state.settings.repo) + extra;
  }
  async function ghRequest(method, apiPath, body = null) {
    if (!state.settings.token) throw new Error("Add a GitHub token first.");
    const response = await fetch("https://api.github.com" + apiPath, {
      method,
      cache: "no-store",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: "Bearer " + state.settings.token,
        "X-GitHub-Api-Version": "2022-11-28",
        ...(body ? { "Content-Type": "application/json" } : {})
      },
      body: body ? JSON.stringify(body) : undefined
    });
    const text = await response.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (error) { data = null; }
    if (!response.ok) {
      const error = new Error((data && data.message) || ("GitHub request failed (" + response.status + ")."));
      error.status = response.status;
      error.data = data;
      throw error;
    }
    return data;
  }
  function encodeRepoPath(path) {
    return String(path).split("/").map((part) => encodeURIComponent(part)).join("/");
  }
  async function getFile(path) {
    try {
      const data = await ghRequest("GET", repoPath("/contents/" + encodeRepoPath(path) + "?ref=" + encodeURIComponent(state.settings.branch)));
      return data && data.sha ? data : null;
    } catch (error) {
      if (error.status === 404) return null;
      throw error;
    }
  }
  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1]);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }
  async function putFile(path, blob, message, sha) {
    const body = { message, content: await blobToBase64(blob), branch: state.settings.branch };
    if (sha) body.sha = sha;
    return ghRequest("PUT", repoPath("/contents/" + encodeRepoPath(path)), body);
  }

  async function testConnection() {
    readSettingsForm();
    const status = $("#githubStatus");
    if (!state.settings.token) { status.textContent = "Add a token to test the connection."; status.classList.add("is-error"); return; }
    status.classList.remove("is-error");
    status.textContent = "Checking GitHub…";
    setConnection("Checking", false);
    try {
      const data = await ghRequest("GET", repoPath());
      status.textContent = "Connected to " + data.full_name + " · default branch " + data.default_branch + (data.private ? " · private" : "");
      setConnection("Connected", true);
      toast("GitHub connection works.");
    } catch (error) {
      status.textContent = describeGithubError(error);
      status.classList.add("is-error");
      setConnection("Not connected", false);
    }
  }
  function describeGithubError(error) {
    if (!error) return "Unknown GitHub error.";
    if (!navigator.onLine) return "You appear to be offline. Reconnect and try again.";
    if (error.status === 401) return "GitHub rejected the token (401). Create a new fine-grained token.";
    if (error.status === 403) return "Permission denied (403). The token needs Contents: read & write and access to this repository.";
    if (error.status === 404) return "Repository or path not found (404). Check the owner, repository and branch.";
    if (error.status === 409) return "GitHub reported a conflict (409). Reload the admin and try again.";
    if (error.status === 422) return "GitHub rejected the commit (422). " + (error.message || "");
    return error.message || "GitHub request failed.";
  }
  function updatePublishSummary() {
    if (!state.content) return;
    const uploads = collectUploadPaths(state.content);
    const published = readJSON(KEYS.assets, {}) || {};
    const pending = uploads.filter((path) => !published[path]);
    const last = readJSON(KEYS.last, null);
    const set = (key, value) => { const el = $('[data-publish-count="' + key + '"]'); if (el) el.textContent = value; };
    set("projects", String(state.content.projects.length));
    set("assets", String(pending.length));
    set("draft", state.draftSavedAt ? timeAgo(state.draftSavedAt) : "No draft");
    set("last", last ? timeAgo(last.at) : "Never");
  }
  function collectUploadPaths(content) {
    const paths = new Set();
    if (content.profile && content.profile.avatar) paths.add(content.profile.avatar);
    (content.projects || []).forEach((project) => {
      if (project.thumbnail) paths.add(project.thumbnail);
      (project.media || []).forEach((item) => { if (item && item.url) paths.add(item.url); });
    });
    return Array.from(paths).filter((path) => /^assets\/uploads\//.test(path));
  }
  function readLog() { return readJSON(KEYS.log, []) || []; }
  function logPublish(text, type = "") {
    const log = readLog();
    log.push({ at: new Date().toISOString(), text, type });
    writeJSON(KEYS.log, log.slice(-80));
    renderLog();
  }
  function renderLog() {
    const box = $("#publishLog");
    if (!box) return;
    const log = readLog();
    if (!log.length) { box.innerHTML = '<p class="log-empty">No publishes from this browser yet.</p>'; return; }
    box.innerHTML = log.map((entry) =>
      '<div class="log-line ' + (entry.type ? "is-" + esc(entry.type) : "") + '"><time>' + esc(formatDate(entry.at, true)) + "</time><span>" + esc(entry.text) + "</span></div>"
    ).join("");
    box.scrollTop = box.scrollHeight;
  }

  let publishing = false;
  function setPublishing(value) {
    publishing = value;
    const button = $("#publishNow");
    if (button) {
      button.disabled = value;
      button.innerHTML = value ? icon("refresh") + "Publishing…" : icon("upload") + "Publish to GitHub";
    }
    const quick = $("#quickPublish");
    if (quick) quick.disabled = value;
  }
  function setPublishHint(text) {
    const hint = $("#publishHint");
    if (hint) hint.textContent = text;
  }

  async function publishSite() {
    if (publishing) return;
    readSettingsForm();
    if (!state.settings.token) {
      showView("publish");
      const status = $("#githubStatus");
      status.textContent = "Add a fine-grained GitHub token before publishing.";
      status.classList.add("is-error");
      $("#githubForm [name=token]").focus();
      return;
    }
    if (!state.content.projects.length) {
      toast("Add at least one project before publishing.", "error");
      return;
    }
    setPublishing(true);
    const status = $("#githubStatus");
    status.classList.remove("is-error");
    setPublishHint("Checking referenced uploads…");
    logPublish("Publish started.");
    const publishedAssets = readJSON(KEYS.assets, {}) || {};
    const missing = [];
    try {
      const uploads = collectUploadPaths(state.content);
      let uploaded = 0;
      for (let index = 0; index < uploads.length; index += 1) {
        const path = uploads[index];
        setPublishHint("Uploads " + (index + 1) + " / " + uploads.length + "…");
        if (publishedAssets[path]) continue;
        const remote = await getFile(path);
        if (remote) {
          publishedAssets[path] = remote.sha;
          writeJSON(KEYS.assets, publishedAssets);
          continue;
        }
        const record = state.assets.get(path);
        if (!record || !record.blob) { missing.push(path); continue; }
        logPublish("Uploading " + path.split("/").pop() + "…");
        const result = await putFile(path, record.blob, "chore: add media " + path.split("/").pop(), null);
        if (result && result.content && result.content.sha) {
          publishedAssets[path] = result.content.sha;
          writeJSON(KEYS.assets, publishedAssets);
        }
        uploaded += 1;
      }
      if (missing.length) {
        throw new Error("Missing " + missing.length + " referenced file" + (missing.length === 1 ? "" : "s") + ". Re-upload or remove: " + missing.slice(0, 3).join(", "));
      }

      setPublishHint("Committing data/site.json…");
      logPublish("Committing content…");
      const existing = await getFile(state.settings.path);
      const payload = JSON.stringify(state.content, null, 2) + "\n";
      const result = await putFile(state.settings.path, new Blob([payload], { type: "application/json" }), "content: publish portfolio update", existing ? existing.sha : null);
      const sha = result && result.commit ? result.commit.sha : "";
      writeJSON(KEYS.last, { at: new Date().toISOString(), sha, url: result && result.commit ? result.commit.html_url : "" });
      localStorage.removeItem(KEYS.draft);
      state.published = clone(state.content);
      state.draftSavedAt = null;
      state.dirty = false;
      updateSync();
      renderOverview();
      updatePublishSummary();
      setPublishHint("Published. GitHub Pages usually rebuilds in about a minute.");
      logPublish("Published " + (sha ? sha.slice(0, 7) : "commit") + (uploaded ? " with " + uploaded + " upload" + (uploaded === 1 ? "" : "s") : "") + ".", "ok");
      toast("Published to GitHub. Pages will update shortly.");
    } catch (error) {
      console.error(error);
      const message = describeGithubError(error);
      status.textContent = message;
      status.classList.add("is-error");
      setPublishHint("Publish stopped — fix the issue above and retry.");
      logPublish(message, "error");
      toast(message, "error");
    } finally {
      setPublishing(false);
    }
  }

  function exportJson() {
    const blob = new Blob([JSON.stringify(state.content, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "portfolio-" + new Date().toISOString().slice(0, 10) + ".json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast("Content exported.");
  }
  function importJson(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      let parsed;
      try { parsed = JSON.parse(String(reader.result)); }
      catch (error) { toast("That file is not valid JSON.", "error"); return; }
      if (!parsed || !Array.isArray(parsed.projects)) { toast("The JSON needs a projects array.", "error"); return; }
      const ok = await confirmAction("Import this content?", "Your current local draft will be replaced. The published site stays unchanged until you publish.", "Import draft");
      if (!ok) return;
      state.content = normalizeContent(parsed);
      saveDraft();
      renderAll();
      toast("Content imported into the draft.");
    };
    reader.readAsText(file);
  }
  async function resetDraft() {
    const ok = await confirmAction("Discard the local draft?", "Every unpublished change and uploaded file reference will be dropped. The live site is not affected.", "Discard draft");
    if (!ok) return;
    localStorage.removeItem(KEYS.draft);
    state.content = clone(state.published);
    state.draftSavedAt = null;
    state.dirty = false;
    renderAll();
    updateSync();
    toast("Draft reset to the published version.");
  }

  function initPublish() {
    $("#githubForm").addEventListener("submit", (event) => {
      event.preventDefault();
      readSettingsForm();
      const status = $("#githubStatus");
      status.classList.remove("is-error");
      status.textContent = "Connection saved in this browser.";
      setConnection("Saved", true);
      toast("GitHub settings saved.");
    });
    $("#testConnection").addEventListener("click", testConnection);
    $("#publishNow").addEventListener("click", publishSite);
    $("#exportButton").addEventListener("click", exportJson);
    $("#importInput").addEventListener("change", (event) => {
      const file = event.target.files && event.target.files[0];
      importJson(file);
      event.target.value = "";
    });
    $("#resetButton").addEventListener("click", resetDraft);
    $("#clearLog").addEventListener("click", () => {
      localStorage.removeItem(KEYS.log);
      renderLog();
      toast("Publish log cleared.");
    });
    renderLog();
  }


  /* ---------- traffic ---------- */
  async function loadTraffic(force = false) {
    const status = $("#trafficStatus");
    if (!state.settings.token || !state.settings.owner || !state.settings.repo) {
      state.traffic = null;
      renderTrafficUI();
      const note = $("#trafficNote");
      if (note) note.textContent = "Add a GitHub token in Publish to load view counts.";
      return;
    }
    const cached = readJSON(KEYS.traffic, null);
    if (!force && cached && cached.at && Date.now() - new Date(cached.at).getTime() < 10 * 60 * 1000) {
      state.traffic = cached.data;
      renderTrafficUI();
      return;
    }
    if (status) status.textContent = "Loading…";
    try {
      const views = await ghRequest("GET", repoPath("/traffic/views?per=day"));
      let referrers = [];
      try { referrers = await ghRequest("GET", repoPath("/traffic/popular/referrers")); }
      catch (error) { referrers = []; }
      const data = {
        count: views.count || 0,
        uniques: views.uniques || 0,
        views: (views.views || []).map((day) => ({
          timestamp: day.timestamp,
          count: day.count || 0,
          uniques: day.uniques || 0,
          date: new Date(day.timestamp).toLocaleDateString("en-GB", { day: "2-digit", month: "short" })
        })),
        referrers: Array.isArray(referrers) ? referrers : []
      };
      state.traffic = data;
      writeJSON(KEYS.traffic, { at: new Date().toISOString(), data });
      renderTrafficUI();
      const note = $("#trafficNote");
      if (note) note.textContent = "GitHub reports the last 14 days of activity.";
    } catch (error) {
      state.traffic = null;
      renderTrafficUI();
      if (status) { status.textContent = "Error"; status.classList.add("pill-muted"); }
      const note = $("#trafficNote");
      if (note) note.textContent = describeGithubError(error);
      if (force) toast(describeGithubError(error), "error");
    }
  }

  /* ---------- goatcounter ---------- */
  function fillAnalyticsForm() {
    const site = $('#goatForm [name="site"]');
    if (!site) return;
    site.value = state.analytics.site || "";
    $('#goatForm [name="token"]').value = state.analytics.token || "";
    $('#goatForm [name="publicCount"]').checked = Boolean(state.analytics.publicCount);
    updateGoatDashboard();
  }
  function updateGoatDashboard() {
    const link = $("#goatDashboard");
    if (!link) return;
    if (state.analytics.site) {
      link.href = state.analytics.site.replace(/\/$/, "") + "/";
      link.classList.remove("is-disabled");
    } else {
      link.href = "#";
      link.classList.add("is-disabled");
    }
  }
  function normalizeGoatSite(value) {
    const raw = String(value || "").trim().replace(/\/$/, "");
    if (!raw) return "";
    const withProtocol = /^https?:\/\//i.test(raw) ? raw : "https://" + raw;
    const url = new URL(withProtocol);
    if (!/^https?:$/.test(url.protocol)) throw new Error("Use an https:// GoatCounter URL.");
    return url.origin;
  }

  async function loadGoatStats(force = false) {
    const status = $("#goatStatus");
    const site = state.analytics.site;
    if (!site) {
      if (status) { status.textContent = "Not connected"; status.classList.add("pill-muted"); }
      return;
    }
    if (!state.analytics.token) {
      if (status) { status.textContent = "Dashboard only"; status.classList.add("pill-muted"); }
      $("#goatDevices").innerHTML = '<p class="chart-empty">Add a GoatCounter API token to load devices here, or open the dashboard.</p>';
      $("#goatLocations").innerHTML = '<p class="chart-empty">Add a GoatCounter API token to load countries here.</p>';
      return;
    }
    const cached = readJSON("cs.goat.cache.v1", null);
    if (!force && cached && cached.at && Date.now() - new Date(cached.at).getTime() < 15 * 60 * 1000) {
      renderGoat(cached.data);
      return;
    }
    if (status) { status.textContent = "Loading…"; status.classList.remove("pill-muted"); }
    const end = new Date();
    const start = new Date(Date.now() - 29 * 86400000);
    const query = "?start=" + start.toISOString().slice(0, 10) + "&end=" + end.toISOString().slice(0, 10) + "&limit=8";
    try {
      const headers = { Authorization: "Bearer " + state.analytics.token };
      const [devicesRes, locationsRes] = await Promise.all([
        fetch(site + "/api/v0/stats/browsers" + query, { headers, cache: "no-store" }),
        fetch(site + "/api/v0/stats/locations" + query, { headers, cache: "no-store" })
      ]);
      if (!devicesRes.ok) throw new Error("GoatCounter returned " + devicesRes.status + ".");
      const devices = await devicesRes.json();
      const locations = locationsRes.ok ? await locationsRes.json() : { stats: [] };
      const data = { devices: goatRows(devices), locations: goatRows(locations) };
      writeJSON("cs.goat.cache.v1", { at: new Date().toISOString(), data });
      renderGoat(data);
      if (status) status.textContent = "Live";
    } catch (error) {
      console.error(error);
      const cors = error instanceof TypeError;
      if (status) { status.textContent = cors ? "Dashboard only" : "Error"; status.classList.add("pill-muted"); }
      const message = cors
        ? "The browser blocked the GoatCounter API request (CORS). Open the dashboard for device and country data."
        : error.message;
      $("#goatDevices").innerHTML = '<p class="chart-empty">' + esc(message) + "</p>";
      $("#goatLocations").innerHTML = '<p class="chart-empty">' + esc(message) + "</p>";
      if (force) toast(message, "error");
    }
  }

  function goatRows(payload) {
    const source = payload && Array.isArray(payload.stats) ? payload.stats : Array.isArray(payload) ? payload : [];
    return source.map((row) => ({ name: row.name || row.id || row.path || "Unknown", count: Number(row.count || 0) })).sort((a, b) => b.count - a.count).slice(0, 8);
  }
  function renderGoat(data) {
    renderBreakdown($("#goatDevices"), data.devices, "No device data yet.");
    renderBreakdown($("#goatLocations"), data.locations, "No country data yet.");
  }
  function renderBreakdown(holder, rows, emptyText) {
    if (!holder) return;
    if (!rows || !rows.length) { holder.innerHTML = '<p class="chart-empty">' + esc(emptyText) + "</p>"; return; }
    const max = Math.max.apply(null, rows.map((row) => row.count).concat([1]));
    holder.innerHTML = rows.map((row) =>
      '<div class="breakdown-row"><div><div class="bd-top"><span>' + esc(row.name) + "</span><b>" + row.count.toLocaleString("en-US") + '</b></div><div class="bar"><i style="width:' + Math.max(3, Math.round((row.count / max) * 100)) + '%"></i></div></div><span class="bd-flag">' + esc(row.name.slice(0, 2).toUpperCase()) + "</span></div>"
    ).join("");
  }
  function initAnalytics() {
    $("#goatForm").addEventListener("submit", (event) => {
      event.preventDefault();
      let site = "";
      try { site = normalizeGoatSite($('#goatForm [name="site"]').value); }
      catch (error) { toast(error.message || "Enter a valid GoatCounter URL.", "error"); return; }
      const token = $('#goatForm [name="token"]').value.trim();
      const publicCount = $('#goatForm [name="publicCount"]').checked;
      state.analytics = { site, token, publicCount };
      writeJSON(KEYS.analytics, state.analytics);
      state.content.analytics = { provider: site ? "goatcounter" : "", site, token: "", publicCount, publicLabel: "site visits" };
      saveDraft();
      updateGoatDashboard();
      updatePublishSummary();
      if (site && token) loadGoatStats(true);
      toast(site ? "Analytics settings saved to the draft." : "Analytics cleared.");
    });
    $("#goatDashboard").addEventListener("click", (event) => {
      if (!state.analytics.site) event.preventDefault();
    });
  }
  /* ---------- boot ---------- */
  function start() {
    initAuth();
    if (isUnlocked()) {
      unlockApp();
    } else {
      document.body.classList.add("is-locked");
      $("#authScreen").hidden = false;
      $("#adminApp").hidden = true;
    }
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();
