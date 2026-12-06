/* =========================================================
   Chanuka Senevirathna — portfolio
   Loads content from /data/site.json and renders the page.
   ========================================================= */
(() => {
  "use strict";

  const $ = (sel, ctx = document) => ctx.querySelector(sel);
  const $$ = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));
  const root = document.documentElement;
  root.classList.remove("no-js");
  root.classList.add("js");

  const CATEGORIES = {
    software: { label: "Software", iconName: "code" },
    ui: { label: "UI Design", iconName: "layout" },
    video: { label: "Video", iconName: "video" }
  };
  const PLACEHOLDER = "assets/img/project-placeholder.svg";
  const state = { data: null, projects: [], filter: "all", lastFocus: null };

  const esc = (value = "") =>
    String(value).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));

  const safeUrl = (value = "") => {
    const url = String(value).trim();
    if (!url) return "";
    if (/^(https?:\/\/|mailto:|tel:|assets\/|data:image\/)/i.test(url)) return url;
    if (/^[\w./-]+\.(html?|pdf|jpe?g|png|webp|gif|svg|mp4|webm)$/i.test(url)) return url;
    return "";
  };

  const icon = (name, extra = "") =>
    '<svg class="icon ' + extra + '" aria-hidden="true"><use href="assets/icons.svg#i-' + name + '"></use></svg>';

  const youtubeId = (url = "") => {
    const match = String(url).match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/))([\w-]{6,})/i);
    return match ? match[1] : "";
  };
  const driveId = (url = "") => {
    const match = String(url).match(/(?:drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?id=)|docs\.google\.com\/file\/d\/)([\w-]{10,})/i);
    return match ? match[1] : "";
  };

  function videoInfo(project) {
    const video = project && project.video;
    if (!video || !video.url) return null;
    let provider = video.provider;
    let id = video.id || "";
    if (!provider) {
      if (/youtu/.test(video.url)) provider = "youtube";
      else if (/drive\.google|docs\.google/.test(video.url)) provider = "drive";
      else provider = "file";
    }
    if (provider === "youtube" && !id) id = youtubeId(video.url);
    if (provider === "drive" && !id) id = driveId(video.url);
    return { provider, id, url: video.url };
  }

  function embedUrl(video) {
    if (!video) return "";
    if (video.provider === "youtube" && video.id) {
      return "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(video.id) + "?autoplay=1&rel=0&modestbranding=1&playsinline=1";
    }
    if (video.provider === "drive" && video.id) {
      return "https://drive.google.com/file/d/" + encodeURIComponent(video.id) + "/preview";
    }
    return safeUrl(video.url);
  }

  function driveThumbnail(id, size) {
    return "https://drive.google.com/thumbnail?id=" + encodeURIComponent(id) + "&sz=w" + size;
  }

  function thumbnailOf(project) {
    const thumb = safeUrl(project.thumbnail);
    if (thumb) return thumb;
    const video = videoInfo(project);
    if (video && video.provider === "youtube" && video.id) {
      return "https://i.ytimg.com/vi/" + video.id + "/maxresdefault.jpg";
    }
    if (video && video.provider === "drive" && video.id) return driveThumbnail(video.id, 1280);
    return PLACEHOLDER;
  }

  function thumbnailFallback(project) {
    const video = videoInfo(project);
    if (video && video.provider === "youtube" && video.id) {
      return "https://i.ytimg.com/vi/" + video.id + "/hqdefault.jpg";
    }
    if (video && video.provider === "drive" && video.id) return driveThumbnail(video.id, 640);
    return PLACEHOLDER;
  }

  function mediaOf(project) {
    const list = Array.isArray(project.media) ? project.media : [];
    return list
      .map((item) => ({
        type: item.type === "pdf" ? "pdf" : "image",
        url: safeUrl(item.url),
        name: item.name || (item.type === "pdf" ? "PDF document" : "Screenshot")
      }))
      .filter((item) => item.url);
  }

  function hasLinks(project) {
    const links = project.links || {};
    return Boolean(safeUrl(links.github) || safeUrl(links.figma) || safeUrl(links.live));
  }

  /* ---------- content loading ---------- */
  async function loadContent() {
    const params = new URLSearchParams(location.search);
    if (params.get("draft") === "1") {
      try {
        const raw = localStorage.getItem("cs.site.draft.v1");
        if (raw) {
          const draft = JSON.parse(raw);
          await hydrateDraftAssets(draft);
          showDraftBadge();
          return draft;
        }
      } catch (error) {
        console.warn("Could not load draft content", error);
      }
    }
    const response = await fetch("data/site.json", { cache: "no-cache" });
    if (!response.ok) throw new Error("Content request failed: " + response.status);
    return response.json();
  }

  function walkStrings(value, visit) {
    if (typeof value === "string") visit(value);
    else if (Array.isArray(value)) value.forEach((item) => walkStrings(item, visit));
    else if (value && typeof value === "object") Object.values(value).forEach((item) => walkStrings(item, visit));
  }

  async function hydrateDraftAssets(data) {
    if (!("indexedDB" in window)) return;
    const paths = new Set();
    walkStrings(data, (value) => {
      if (/^assets\/uploads\//.test(value)) paths.add(value);
    });
    if (!paths.size) return;
    let db;
    try {
      db = await new Promise((resolve, reject) => {
        const request = indexedDB.open("cs-portfolio", 1);
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains("assets")) request.result.createObjectStore("assets", { keyPath: "path" });
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    } catch (error) {
      return;
    }
    const replacements = new Map();
    await Promise.all(
      Array.from(paths).map(
        (path) =>
          new Promise((resolve) => {
            try {
              const request = db.transaction("assets", "readonly").objectStore("assets").get(path);
              request.onsuccess = () => {
                if (request.result && request.result.blob) replacements.set(path, URL.createObjectURL(request.result.blob));
                resolve();
              };
              request.onerror = resolve;
            } catch (error) {
              resolve();
            }
          })
      )
    );
    if (!replacements.size) return;
    const replaceIn = (value) => {
      if (typeof value === "string") return replacements.get(value) || value;
      if (Array.isArray(value)) return value.map(replaceIn);
      if (value && typeof value === "object") {
        Object.keys(value).forEach((key) => { value[key] = replaceIn(value[key]); });
      }
      return value;
    };
    replaceIn(data);
  }

  function showDraftBadge() {
    const badge = document.createElement("div");
    badge.className = "draft-badge";
    badge.innerHTML = '<span>Draft preview</span> <a href="admin/#projects">Back to admin</a>';
    badge.style.cssText =
      "position:fixed;left:16px;bottom:16px;z-index:240;display:flex;gap:10px;align-items:center;padding:9px 14px;border:1px solid rgba(201,246,107,.4);border-radius:999px;background:rgba(10,13,10,.92);backdrop-filter:blur(10px);font-family:var(--font-mono);font-size:.62rem;letter-spacing:.06em;text-transform:uppercase;color:var(--muted)";
    badge.querySelector("span").style.color = "var(--accent)";
    document.body.appendChild(badge);
  }

  /* ---------- render helpers ---------- */
  function setText(selector, value) {
    $$(selector).forEach((el) => { el.textContent = value == null ? "" : String(value); });
  }

  function renderProfile(profile) {
    setText('[data-profile="availability"]', profile.availability);
    setText('[data-profile="tagline"]', profile.tagline);
    setText('[data-profile="location"]', profile.location);
    setText("[data-email]", profile.email);
    setText("[data-phone]", profile.phone);
    $$('a[href^="mailto:"]').forEach((link) => {
      const email = profile.email || "chanukanirmal899@gmail.com";
      link.setAttribute("href", "mailto:" + email);
    });
    $$('a[href^="tel:"]').forEach((link) => {
      const phone = (profile.phoneHref || profile.phone || "").replace(/[^\d+]/g, "");
      if (phone) link.setAttribute("href", "tel:" + phone);
    });
    $$("[data-profile-img]").forEach((img) => {
      const src = safeUrl(profile.avatar) || "assets/img/profile.jpg";
      img.src = src;
      img.alt = "Portrait of " + (profile.name || "Chanuka Senevirathna");
    });
    (profile.headline || []).forEach((line, index) => setText('[data-headline="' + index + '"]', line));

    const socials = (profile.socials || []).filter((item) => safeUrl(item.url));
    $$("[data-socials]").forEach((holder) => {
      holder.innerHTML = socials
        .map(
          (item) =>
            '<a class="social-btn" href="' + esc(safeUrl(item.url)) + '" target="_blank" rel="noopener noreferrer" aria-label="' +
            esc(item.label || "Social profile") + '" title="' + esc(item.label || "Social profile") + '">' + icon(item.icon || "link") + "</a>"
        )
        .join("");
    });

    const roles = Array.isArray(profile.roles) ? profile.roles : [];
    $$("[data-roles]").forEach((holder) => {
      if (holder.getAttribute("data-roles") === "panel") {
        holder.innerHTML = roles
          .map((role, index) => {
            const names = ["code", "layout", "video", "sparkle"];
            return '<div class="now-role"><span>' + esc(role) + "</span>" + icon(names[index] || "sparkle") + "</div>";
          })
          .join("");
      } else {
        holder.innerHTML = roles
          .map((role, index) => {
            const names = ["code", "layout", "video", "sparkle"];
            return '<span class="hero-pillar">' + icon(names[index] || "sparkle") + esc(role) + "</span>";
          })
          .join("");
      }
    });
  }

  function renderStats(stats) {
    const holder = $("[data-stats]");
    if (!holder) return;
    holder.innerHTML = (stats || [])
      .map(
        (stat, index) =>
          '<div class="stat reveal"><span class="stat-value" data-count="' + esc(stat.value) + '">' + esc(stat.value) +
          '</span><span class="stat-label">' + esc(stat.label) + '</span><span class="stat-note">' + esc(stat.note) + "</span></div>"
      )
      .join("");
  }

  function renderAbout(about) {
    const title = $("#about .about-title");
    if (title && about.headline) {
      const lines = String(about.headline).split(/\n+/).filter(Boolean);
      title.innerHTML = lines
        .map((line, index) => (index === 1 ? "<span><em>" + esc(line) + "</em></span>" : "<span>" + esc(line) + "</span>"))
        .join("");
    }
    const bio = $("[data-about-bio]");
    if (bio) bio.innerHTML = (about.paragraphs || []).map((p) => "<p>" + esc(p) + "</p>").join("");
    const principles = $("[data-principles]");
    if (principles) principles.innerHTML = (about.principles || []).map((p) => "<li>" + esc(p) + "</li>").join("");
  }

  function renderSkills(skills) {
    const holder = $("[data-skills]");
    if (!holder) return;
    holder.innerHTML = (skills || [])
      .map(
        (group, index) =>
          '<div class="toolkit-group reveal" data-delay="' + Math.min(index, 3) + '">' +
          '<div class="toolkit-head">' + icon(group.icon || "layers") + "<h3>" + esc(group.title) + "</h3><span>" +
          String((group.items || []).length).padStart(2, "0") + "</span></div>" +
          '<div class="toolkit-chips">' + (group.items || []).map((item) => "<span>" + esc(item) + "</span>").join("") + "</div>" +
          "</div>"
      )
      .join("");
  }

  function renderExperience(items) {
    const holder = $("[data-experience]");
    if (!holder) return;
    holder.innerHTML = (items || [])
      .map(
        (item) =>
          '<div class="timeline-item"><span class="timeline-period">' + esc(item.period) + '</span><span class="timeline-role">' +
          esc(item.role) + '</span><span class="timeline-org">' + esc(item.org) + '</span><p class="timeline-desc">' +
          esc(item.description) + "</p></div>"
      )
      .join("");
  }

  function renderServices(services) {
    const holder = $("[data-services]");
    if (!holder) return;
    holder.innerHTML = (services || [])
      .map(
        (service, index) =>
          '<a class="service reveal" data-delay="' + Math.min(index, 3) + '" href="#contact" aria-label="Start a ' +
          esc(service.title) + ' project"><span class="service-number">' + esc(service.number) + "</span>" +
          '<span class="service-main"><span class="service-icon">' + icon(service.icon || "sparkle") + '</span><span class="service-title">' +
          esc(service.title) + "</span></span>" +
          '<span class="service-summary">' + esc(service.summary) + '<span class="service-tags">' +
          (service.items || []).map((item) => "<span>" + esc(item) + "</span>").join("") + "</span></span>" +
          '<span class="service-arrow">' + icon("arrow-up-right") + "</span></a>"
      )
      .join("");
  }

  function renderProcess(items) {
    const holder = $("[data-process]");
    if (!holder) return;
    holder.innerHTML = (items || [])
      .map(
        (step) =>
          '<li class="process-step"><span class="process-num">' + esc(step.number) + "</span><h4>" + esc(step.title) +
          "</h4><p>" + esc(step.description) + "</p></li>"
      )
      .join("");
  }
  /* ---------- projects ---------- */
  function renderProjects() {
    const grid = $("#projectGrid");
    if (!grid) return;
    const projects = state.projects;
    const visible = projects.filter((project) => state.filter === "all" || project.category === state.filter);
    const counts = { all: projects.length, software: 0, ui: 0, video: 0 };
    projects.forEach((project) => { if (counts[project.category] != null) counts[project.category] += 1; });
    Object.keys(counts).forEach((key) => setText('[data-count="' + key + '"]', counts[key]));

    if (!visible.length) {
      grid.innerHTML = '<div class="project-empty">No projects in this category yet. New work is on the way.</div>';
      setText("[data-work-count]", "0 projects");
      return;
    }

    grid.innerHTML = visible.map((project, index) => projectCard(project, index)).join("");
    setText("[data-work-count]", visible.length + (visible.length === 1 ? " project" : " projects"));

    const list = $$("[data-project-id]", grid);
    list.forEach((card) => {
      card.addEventListener("click", (event) => {
        event.preventDefault();
        openProject(card.getAttribute("data-project-id"), card);
      });
    });
    $$("img[data-fallback]", grid).forEach((img) => {
      img.addEventListener("error", () => handleImageError(img), { once: true });
    });
  }

  function projectCard(project, index) {
    const category = CATEGORIES[project.category] || CATEGORIES.software;
    const video = videoInfo(project);
    const tags = (project.tags || []).slice(0, 4);
    const media = mediaOf(project);
    const links = project.links || {};
    const featured = project.featured
      ? '<span class="project-featured">' + icon("sparkle") + " Featured</span>"
      : "";
    const play = project.category === "video" || video ? '<span class="play-badge">' + icon("play") + "</span>" : "";
    const metaIcons = [
      safeUrl(links.github) ? icon("github") : "",
      safeUrl(links.figma) ? icon("figma") : "",
      safeUrl(links.live) ? icon("link") : "",
      video ? icon("play") : ""
    ].join("");
    return (
      '<article class="project" data-category="' + esc(project.category) + '" style="animation-delay:' +
      Math.min(index * 0.05, 0.3) + 's">' +
      '<a class="project-link" href="#project/' + esc(project.id) + '" data-project-id="' + esc(project.id) + '">' +
      '<div class="project-media">' +
      '<img src="' + esc(thumbnailOf(project)) + '" alt="' + esc(project.title + " — " + category.label + " project") +
      '" loading="lazy" decoding="async" data-fallback="' + esc(thumbnailFallback(project)) + '">' +
      '<span class="project-cat" data-cat="' + esc(project.category) + '"><span class="cat-dot"></span>' + esc(category.label) + "</span>" +
      '<span class="project-year">' + esc(project.year || "") + "</span>" + featured + play +
      '<span class="project-open">' + icon("arrow-up-right") + "</span></div>" +
      '<div class="project-body"><h3 class="project-title">' + esc(project.title) + "</h3>" +
      '<p class="project-desc">' + esc(project.description) + "</p>" +
      '<div class="project-tags">' + tags.map((tag) => '<span class="tag">' + esc(tag) + "</span>").join("") + "</div>" +
      '<div class="project-meta"><span>' + esc(category.label) + "</span>" +
      (media.length ? "<span>· " + media.length + (media.length === 1 ? " file" : " files") + "</span>" : "") +
      '<span class="meta-links">' + metaIcons + "</span></div></div></a></article>"
    );
  }

  function handleImageError(img) {
    const fallback = img.getAttribute("data-fallback");
    if (fallback && img.src.indexOf(fallback) === -1) {
      img.setAttribute("data-fallback", "");
      img.src = fallback;
      img.addEventListener("error", () => { img.src = PLACEHOLDER; img.onerror = null; }, { once: true });
    } else {
      img.src = PLACEHOLDER;
    }
  }

  function openProject(id, trigger) {
    const project = state.projects.find((item) => item.id === id);
    if (!project) return;
    state.lastFocus = trigger || document.activeElement;
    const dialog = $("#projectDialog");
    const body = $("#projectDialogBody");
    if (!dialog || !body) return;
    body.innerHTML = projectDialogMarkup(project);
    body.scrollTop = 0;
    const shell = $(".dialog-shell", dialog);
    if (shell) shell.scrollTop = 0;
    if (!dialog.open) dialog.showModal();
    document.body.classList.add("is-locked");
    const close = $("[data-close-project]", dialog);
    if (close) close.focus({ preventScroll: true });
    body.querySelectorAll("[data-play-video]").forEach((button) => {
      button.addEventListener("click", () => playInlineVideo(button));
    });
    body.querySelectorAll("[data-lightbox]").forEach((button) => {
      button.addEventListener("click", () => openLightbox(button.getAttribute("data-lightbox"), button.getAttribute("data-alt")));
    });
    body.querySelectorAll("img[data-fallback]").forEach((img) => {
      img.addEventListener("error", () => { img.src = img.getAttribute("data-fallback") || PLACEHOLDER; }, { once: true });
    });
    if (history.replaceState) history.replaceState(null, "", "#project/" + encodeURIComponent(project.id));
  }

  function projectDialogMarkup(project) {
    const category = CATEGORIES[project.category] || CATEGORIES.software;
    const video = videoInfo(project);
    const media = mediaOf(project);
    const images = media.filter((item) => item.type === "image");
    const pdfs = media.filter((item) => item.type === "pdf");
    const links = project.links || {};
    const actions = [];
    if (safeUrl(links.github)) actions.push('<a class="btn btn-ghost btn-sm" href="' + esc(links.github) + '" target="_blank" rel="noopener noreferrer">' + icon("github") + "Source code " + icon("external") + "</a>");
    if (safeUrl(links.figma)) actions.push('<a class="btn btn-ghost btn-sm" href="' + esc(links.figma) + '" target="_blank" rel="noopener noreferrer">' + icon("figma") + "Figma file " + icon("external") + "</a>");
    if (safeUrl(links.live)) actions.push('<a class="btn btn-ghost btn-sm" href="' + esc(links.live) + '" target="_blank" rel="noopener noreferrer">' + icon("external") + "Live project</a>");
    if (!actions.length && !video) {
      actions.push('<a class="btn btn-ghost btn-sm" href="mailto:chanukanirmal899@gmail.com?subject=' + encodeURIComponent("Case study request — " + project.title) + '">' + icon("mail") + "Request a walkthrough</a>");
    }
    if (pdfs.length) {
      actions.push('<a class="btn btn-ghost btn-sm" href="' + esc(pdfs[0].url) + '" target="_blank" rel="noopener noreferrer">' + icon("file") + "Open case study PDF</a>");
    }

    let videoSection = "";
    if (video) {
      const poster = thumbnailOf(project);
      videoSection =
        '<section class="dialog-section"><div class="dialog-section-head"><h3>Watch</h3><span>' +
        (video.provider === "drive" ? "Google Drive" : video.provider === "youtube" ? "YouTube" : "Video") +
        '</span></div><div class="dialog-video"><button class="video-poster" type="button" data-play-video data-provider="' +
        esc(video.provider) + '" data-video-id="' + esc(video.id) + '" data-url="' + esc(video.url) + '" aria-label="Play ' + esc(project.title) + '">' +
        '<img src="' + esc(poster) + '" alt="" data-fallback="' + esc(thumbnailFallback(project)) + '">' +
        '<span class="video-cta">' + icon("play") + "<span>Play video</span></span></button></div>" +
        '<p class="video-note">Having trouble playing? <a href="' + esc(safeUrl(video.url) || "#") + '" target="_blank" rel="noopener noreferrer">Open in ' +
        (video.provider === "drive" ? "Google Drive" : video.provider === "youtube" ? "YouTube" : "a new tab") + " " + icon("external") + "</a></p></section>";
    } else if (project.category === "video") {
      videoSection =
        '<section class="dialog-section"><div class="media-note">The full showreel is available on request — ' +
        '<a href="mailto:chanukanirmal899@gmail.com?subject=' + encodeURIComponent("Showreel request") +
        '" style="color:var(--accent)">ask for the link</a>.</div></section>';
    }

    const gallerySection = images.length
      ? '<section class="dialog-section"><div class="dialog-section-head"><h3>Screens &amp; shots</h3><span>' +
        images.length + (images.length === 1 ? " file" : " files") + '</span></div><div class="dialog-gallery">' +
        images.map((item) => '<button class="gallery-item" type="button" data-lightbox="' + esc(item.url) + '" data-alt="' +
          esc(item.name) + '"><img src="' + esc(item.url) + '" alt="' + esc(item.name) + '" loading="lazy"></button>').join("") +
        "</div></section>"
      : "";

    const filesSection = pdfs.length
      ? '<section class="dialog-section"><div class="dialog-section-head"><h3>Documents</h3><span>PDF</span></div><div class="file-list">' +
        pdfs.map((item) => '<a class="file-link" href="' + esc(item.url) + '" target="_blank" rel="noopener noreferrer"><span class="file-icon">' +
          icon("file") + '</span><span>' + esc(item.name) + "</span>" + icon("external") + "</a>").join("") +
        "</div></section>"
      : "";

    return (
      '<div class="dialog-hero"><img src="' + esc(thumbnailOf(project)) + '" alt="' + esc(project.title) + ' preview" data-fallback="' +
      esc(thumbnailFallback(project)) + '"><div class="dialog-hero-meta"><span class="project-cat" data-cat="' + esc(project.category) +
      '"><span class="cat-dot"></span>' + esc(category.label) + '</span><span class="project-year" style="position:static">' +
      esc(project.year || "") + "</span></div></div>" +
      '<div class="dialog-body"><div class="dialog-head"><p class="dialog-eyebrow"><span>' + esc(category.label) + '</span><span class="sep"></span><span>' +
      esc(project.year || "") + '</span><span class="sep"></span><span>' + esc((project.tags || []).length) + ' tags</span></p>' +
      '<h2 class="dialog-title" id="projectDialogTitle">' + esc(project.title) + "</h2>" +
      '<p class="dialog-desc">' + esc(project.description) + "</p>" +
      '<div class="dialog-tags">' + (project.tags || []).map((tag) => '<span class="tag">' + esc(tag) + "</span>").join("") + "</div></div>" +
      (actions.length ? '<div class="dialog-actions">' + actions.join("") + "</div>" : "") +
      videoSection + gallerySection + filesSection + "</div>"
    );
  }

  function playInlineVideo(button) {
    const wrap = button.closest(".dialog-video");
    if (!wrap) return;
    const provider = button.getAttribute("data-provider");
    const id = button.getAttribute("data-video-id");
    let url = "";
    if (provider === "youtube" && id) url = "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(id) + "?autoplay=1&rel=0&playsinline=1";
    else if (provider === "drive" && id) url = "https://drive.google.com/file/d/" + encodeURIComponent(id) + "/preview";
    else url = safeUrl(button.getAttribute("data-url") || "");
    if (!url) {
      showToast("This video link could not be loaded.", true);
      return;
    }
    const iframe = document.createElement("iframe");
    iframe.src = url;
    iframe.title = "Project video";
    iframe.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
    iframe.allowFullscreen = true;
    iframe.referrerPolicy = "strict-origin-when-cross-origin";
    iframe.loading = "lazy";
    wrap.innerHTML = "";
    wrap.appendChild(iframe);
  }

  function openLightbox(src, alt) {
    const dialog = $("#lightbox");
    if (!dialog) return;
    const image = $("#lightboxImage");
    if (!image || !src) return;
    image.src = src;
    image.alt = alt || "Project screenshot";
    if (!dialog.open) dialog.showModal();
    const close = $(".lightbox-close", dialog);
    if (close) close.focus({ preventScroll: true });
  }

  /* ---------- contact form ---------- */
  function initContactForm(data) {
    const form = $("#contactForm");
    if (!form) return;
    const status = $("#formStatus");
    const submit = $("#contactSubmit");
    const endpoint = (data.contact && data.contact.endpoint) || "";
    const fallbackEmail = (data.profile && data.profile.email) || "chanukanirmal899@gmail.com";

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!form.checkValidity()) {
        form.reportValidity();
        return;
      }
      const payload = Object.fromEntries(new FormData(form).entries());
      payload.page = location.href;
      payload.subject = "Portfolio enquiry — " + (payload.type || "project");
      const original = submit.innerHTML;
      submit.disabled = true;
      submit.innerHTML = "<span>Sending…</span>";
      status.className = "form-status";
      status.textContent = "";

      if (endpoint) {
        try {
          const response = await fetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify(payload)
          });
          if (!response.ok) throw new Error("Request failed");
          form.reset();
          status.textContent = "Thanks — your message is on its way. I'll reply within one business day.";
        } catch (error) {
          status.className = "form-status is-error";
          status.textContent = "Something went wrong. Please email me directly at " + fallbackEmail + ".";
        } finally {
          submit.disabled = false;
          submit.innerHTML = original;
        }
        return;
      }

      const subject = encodeURIComponent(payload.subject);
      const body = encodeURIComponent("Name: " + payload.name + "\nEmail: " + payload.email + "\nProject type: " + payload.type + "\n\n" + payload.message);
      window.location.href = "mailto:" + fallbackEmail + "?subject=" + subject + "&body=" + body;
      status.textContent = "Opening your email app with the message ready to send.";
      submit.disabled = false;
      submit.innerHTML = original;
    });
  }

  /* ---------- toast ---------- */
  let toastTimer = null;
  function showToast(message, isError = false) {
    const toast = $("#toast");
    if (!toast) return;
    toast.textContent = message;
    toast.classList.toggle("is-error", Boolean(isError));
    toast.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("is-visible"), 4200);
  }
  /* ---------- UI behaviour ---------- */
  function initUI() {
    const header = $("#siteHeader");
    const progress = $("#scrollProgress");
    const sections = [
      { id: "work", name: "work" },
      { id: "about", name: "about" },
      { id: "services", name: "services" },
      { id: "contact", name: "contact" }
    ];
    const navLinks = $$(".nav-links a");
    let ticking = false;
    const updateChrome = () => {
      const y = window.scrollY || document.documentElement.scrollTop;
      const height = document.documentElement.scrollHeight - window.innerHeight;
      if (header) header.classList.toggle("is-scrolled", y > 12);
      if (progress) progress.style.width = (height > 0 ? Math.min(100, (y / height) * 100) : 0) + "%";
      let current = "";
      sections.forEach((section) => {
        const el = document.getElementById(section.id);
        if (el && el.offsetTop - 180 <= y) current = section.name;
      });
      navLinks.forEach((link) => {
        const target = (link.getAttribute("href") || "").replace("#", "");
        link.classList.toggle("is-active", target === current);
      });
      ticking = false;
    };
    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(updateChrome);
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    updateChrome();
    const menu = $("#mobileMenu");
    const toggle = $("#menuToggle");
    const setMenu = (open) => {
      if (!menu || !toggle) return;
      menu.classList.toggle("is-open", open);
      menu.setAttribute("aria-hidden", String(!open));
      toggle.setAttribute("aria-expanded", String(open));
      toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
      document.body.classList.toggle("is-locked", open);
      if (open) {
        const first = menu.querySelector("a");
        if (first) first.focus({ preventScroll: true });
      } else if (toggle) {
        toggle.focus({ preventScroll: true });
      }
    };
    if (toggle) toggle.addEventListener("click", () => setMenu(toggle.getAttribute("aria-expanded") !== "true"));
    if (menu) menu.querySelectorAll("a").forEach((link) => link.addEventListener("click", () => setMenu(false)));
    window.addEventListener("resize", () => {
      if (window.innerWidth > 860 && menu && menu.classList.contains("is-open")) setMenu(false);
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && menu && menu.classList.contains("is-open")) setMenu(false);
    });

    const projectDialog = $("#projectDialog");
    if (projectDialog) {
      projectDialog.addEventListener("click", (event) => {
        if (event.target === projectDialog) projectDialog.close();
      });
      projectDialog.addEventListener("close", () => {
        document.body.classList.remove("is-locked");
        if (location.hash.indexOf("#project/") === 0) {
          history.replaceState(null, "", location.pathname + location.search);
        }
        const focusTarget = state.lastFocus;
        if (focusTarget && document.contains(focusTarget)) {
          try { focusTarget.focus({ preventScroll: true }); } catch (error) { /* ignore */ }
        }
      });
    }
    $$("[data-close-project]").forEach((button) => {
      button.addEventListener("click", () => {
        const dialog = $("#projectDialog");
        if (dialog) dialog.close();
      });
    });
    const lightbox = $("#lightbox");
    if (lightbox) {
      lightbox.addEventListener("click", (event) => {
        if (event.target === lightbox) lightbox.close();
      });
    }
    $$("[data-close-lightbox]").forEach((button) => {
      button.addEventListener("click", () => {
        const dialog = $("#lightbox");
        if (dialog) dialog.close();
      });
    });
    $$("img[data-profile-img]").forEach((img) => {
      img.addEventListener("error", () => {
        img.src = "data:image/svg+xml," + encodeURIComponent(
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 500"><rect width="400" height="500" fill="#12161c"/><text x="200" y="265" text-anchor="middle" font-family="Arial" font-size="64" font-weight="700" fill="#c9f66b">CS</text></svg>'
        );
      }, { once: true });
    });
    window.addEventListener("hashchange", () => {
      const match = location.hash.match(/^#project\/(.+)$/);
      if (match && state.projects.length) openProject(decodeURIComponent(match[1]));
    });
  }
  function initFilters() {
    $$(".filter").forEach((button) => {
      button.addEventListener("click", () => {
        const filter = button.getAttribute("data-filter") || "all";
        if (filter === state.filter) return;
        state.filter = filter;
        $$(".filter").forEach((item) => item.classList.toggle("is-active", item === button));
        renderProjects();
      });
    });
  }

  function initReveal() {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const targets = [];
    $$(".section-head, .about-panels, .toolkit-group, .service, .process, .work-cta, .contact-card, .stat").forEach((el) => {
      if (!el.classList.contains("reveal")) el.classList.add("reveal");
      targets.push(el);
    });
    if (reduced || !("IntersectionObserver" in window)) {
      targets.forEach((el) => el.classList.add("is-visible"));
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        });
      },
      { threshold: 0.12, rootMargin: "0px 0px -40px 0px" }
    );
    targets.forEach((el) => observer.observe(el));
  }

  function initCounters() {
    const values = $$(".stat-value");
    if (!values.length) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const animate = (el) => {
      const raw = el.getAttribute("data-count") || el.textContent;
      const match = raw.match(/^([\d,]+)(.*)$/);
      if (!match || reduced) return;
      const target = parseInt(match[1].replace(/,/g, ""), 10);
      if (!Number.isFinite(target) || target > 100000) return;
      const suffix = match[2] || "";
      const start = performance.now();
      const duration = 1400;
      const step = (now) => {
        const progress = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - progress, 3);
        el.textContent = Math.round(target * eased).toLocaleString("en-US") + suffix;
        if (progress < 1) requestAnimationFrame(step);
        else el.textContent = raw;
      };
      el.textContent = "0" + suffix;
      requestAnimationFrame(step);
    };
    if (!("IntersectionObserver" in window)) {
      values.forEach((el) => animate(el));
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          animate(entry.target);
          observer.unobserve(entry.target);
        });
      },
      { threshold: 0.4 }
    );
    values.forEach((el) => observer.observe(el));
  }
  function initLocalTime(profile) {
    const holder = $("[data-local-time]");
    if (!holder) return;
    const timezone = (profile && profile.timezone) || "Asia/Colombo";
    const city = timezone.split("/").pop().replace(/_/g, " ");
    const tick = () => {
      try {
        const time = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit" }).format(new Date());
        holder.textContent = city + " · " + time;
        holder.title = "Local time in " + city;
      } catch (error) {
        holder.textContent = city;
      }
    };
    tick();
    setInterval(tick, 30000);
  }

  function initProjectsHash() {
    const match = location.hash.match(/^#project\/(.+)$/);
    if (!match) return;
    const id = decodeURIComponent(match[1]);
    if (!state.projects.some((project) => project.id === id)) return;
    setTimeout(() => openProject(id), 220);
  }

  /* ---------- analytics ---------- */
  function initAnalytics(data) {
    const analytics = data.analytics || {};
    const site = String(analytics.site || "").trim().replace(/\/+$/, "");
    if (!site || analytics.provider !== "goatcounter") return;
    if (new URLSearchParams(location.search).has("draft")) return;

    const counter = document.createElement("script");
    counter.async = true;
    counter.src = "https://gc.zgo.at/count.js";
    counter.setAttribute("data-goatcounter", site + "/count");
    document.head.appendChild(counter);

    if (!analytics.publicCount) return;
    const wrap = $("#viewCounter");
    const countEl = $("#viewCount");
    const label = $("#viewLabel");
    if (!wrap || !countEl) return;
    wrap.hidden = false;
    if (label) label.textContent = analytics.publicLabel || "site visits";
    const path = location.pathname.replace(/\/index\.html$/, "/");
    const endpoint = site + "/counter/" + encodeURIComponent(path.replace(/^\//, "")) + ".json";
    fetch(endpoint, { headers: { Accept: "application/json" } })
      .then((response) => {
        if (!response.ok) throw new Error("Counter unavailable");
        return response.json();
      })
      .then((result) => {
        const count = Number(result && (result.count != null ? result.count : result.total));
        if (!Number.isFinite(count) || count <= 0) { wrap.hidden = true; return; }
        countEl.textContent = count.toLocaleString("en-US");
      })
      .catch(() => { wrap.hidden = true; });
  }


  function applyMeta(site) {
    if (!site) return;
    if (site.title) document.title = site.title;
    if (site.description) {
      const meta = document.querySelector('meta[name="description"]');
      if (meta) meta.setAttribute("content", site.description);
    }
    if (site.ogImage) {
      const image = document.querySelector('meta[property="og:image"]');
      if (image) image.setAttribute("content", site.ogImage);
    }
  }

  function showLoadError() {
    const grid = $("#projectGrid");
    if (grid) {
      grid.innerHTML = '<p class="project-empty" style="grid-column:1/-1">Projects could not be loaded. If you are opening this file locally, run a small web server (for example <code>npx serve</code>) or view the published site.</p>';
    }
    showToast("Could not load portfolio content.", true);
  }
  async function init() {
    initUI();
    const year = $("#year");
    if (year) year.textContent = new Date().getFullYear();
    try {
      const data = await loadContent();
      state.data = data;
      state.projects = Array.isArray(data.projects) ? data.projects : [];
      applyMeta(data.site);
      renderProfile(data.profile || {});
      renderStats(data.stats || []);
      renderAbout(data.about || {});
      renderSkills(data.skills || []);
      renderExperience(data.experience || []);
      renderServices(data.services || []);
      renderProcess(data.process || []);
      renderProjects();
      initFilters();
      initContactForm(data);
      initAnalytics(data);
      initReveal();
      initCounters();
      initLocalTime(data.profile || {});
      initProjectsHash();
    } catch (error) {
      console.error(error);
      showLoadError();
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();