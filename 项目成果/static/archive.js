const AREA_ORDER = [
  "全部",
  "未名湖",
  "燕南园",
  "镜春园",
  "朗润园",
  "鸣鹤园",
  "静园",
  "一体",
  "勺园",
  "西门",
  "红四楼",
  "治贝子园",
  "守仁国际",
  "慈济寺",
  "其他",
];

let entries = [];
let activeArea = "全部";
let query = "";

const $ = (sel) => document.querySelector(sel);
const grid = $("#archive-grid");
const empty = $("#archive-empty");
const result = $("#archive-result");
const search = $("#archive-search");
const areasEl = $("#archive-areas");
const dialog = $("#entry-dialog");
const entryBody = $("#entry-body");

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[ch]));
}

function searchable(entry) {
  return [
    entry.title,
    entry.area,
    entry.summary,
    ...entry.sections.map((s) => `${s.heading} ${s.text}`),
  ].join("\n").toLowerCase();
}

function filtered() {
  const q = query.trim().toLowerCase();
  return entries.filter((entry) => {
    if (activeArea !== "全部" && entry.area !== activeArea) return false;
    if (!q) return true;
    return searchable(entry).includes(q);
  });
}

function renderAreas() {
  const counts = new Map();
  for (const entry of entries) counts.set(entry.area, (counts.get(entry.area) || 0) + 1);
  const areas = AREA_ORDER.filter((a) => a === "全部" || counts.has(a));
  for (const area of counts.keys()) if (!areas.includes(area)) areas.push(area);

  areasEl.innerHTML = areas.map((area) => {
    const count = area === "全部" ? entries.length : counts.get(area) || 0;
    return `<button class="chip ${area === activeArea ? "is-active" : ""}" data-area="${
      escapeHtml(area)
    }">${escapeHtml(area)} <span>${count}</span></button>`;
  }).join("");
}

function cardOf(entry) {
  const thumb = entry.image
    ? `<img src="${escapeHtml(entry.image)}" alt="${escapeHtml(entry.title)}" loading="lazy">`
    : `<div class="archive-thumb-placeholder">${escapeHtml(entry.title.slice(0, 1))}</div>`;
  const mapLink = entry.seed_id
    ? `<a class="archive-map-link" href="poi/${encodeURIComponent(entry.seed_id)}">地图点位</a>`
    : "";
  return `<article class="archive-card" data-entry="${escapeHtml(entry.id)}">
    <div class="archive-thumb">${thumb}</div>
    <div class="archive-card-body">
      <div class="archive-card-top">
        <span class="archive-area">${escapeHtml(entry.area)}</span>
        ${mapLink}
      </div>
      <h2>${escapeHtml(entry.title)}</h2>
      <p>${escapeHtml(entry.summary)}</p>
      <button class="btn btn-ghost archive-open" type="button" data-open="${escapeHtml(entry.id)}">阅读全文</button>
    </div>
  </article>`;
}

function render() {
  const list = filtered();
  grid.innerHTML = list.map(cardOf).join("");
  empty.hidden = list.length > 0;
  result.textContent = `显示 ${list.length} / ${entries.length} 条`;
}

function openEntry(id) {
  const entry = entries.find((e) => e.id === id);
  if (!entry) return;
  const cover = entry.image
    ? `<img class="entry-cover" src="${escapeHtml(entry.image)}" alt="${escapeHtml(entry.title)}">`
    : `<div class="entry-cover placeholder">${escapeHtml(entry.title.slice(0, 1))}</div>`;
  const sections = entry.sections.map((section) => `
    <section class="entry-section">
      <h3>${escapeHtml(section.heading)}</h3>
      <p>${escapeHtml(section.text)}</p>
    </section>
  `).join("");
  const mapLink = entry.seed_id
    ? `<a class="btn btn-primary" href="poi/${encodeURIComponent(entry.seed_id)}">在地图点位查看</a>`
    : "";
  const sources = (entry.sources?.length ? entry.sources : [entry.file])
    .filter(Boolean)
    .map((s) => escapeHtml(s))
    .join(" · ");
  entryBody.innerHTML = `
    ${cover}
    <div class="entry-content">
      <div class="archive-card-top">
        <span class="archive-area">${escapeHtml(entry.area)}</span>
        <span class="muted">${escapeHtml(entry.file)}</span>
      </div>
      <h2>${escapeHtml(entry.title)}</h2>
      <p class="muted">来源：${sources} · 燕园资料库</p>
      ${sections}
      <div class="entry-actions">
        ${mapLink}
        <button class="btn btn-ghost" type="button" id="entry-close">关闭</button>
      </div>
    </div>
  `;
  dialog.showModal();
  $("#entry-close").addEventListener("click", () => dialog.close());
}

async function load() {
  try {
    const res = await fetch("data/archive.json?v=5", { headers: { accept: "application/json" } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    entries = data.entries || [];
    $("#archive-count").textContent = entries.length;
    renderAreas();
    render();

    const params = new URLSearchParams(location.search);
    const q = params.get("q");
    const entryId = params.get("entry");
    if (q) {
      query = q;
      search.value = q;
      render();
    }
    if (entryId) openEntry(entryId);
  } catch (err) {
    grid.innerHTML = `<p class="empty">资料库加载失败：${escapeHtml(err.message)}</p>`;
  }
}

areasEl.addEventListener("click", (event) => {
  const btn = event.target.closest("[data-area]");
  if (!btn) return;
  activeArea = btn.dataset.area;
  renderAreas();
  render();
});

search.addEventListener("input", () => {
  clearTimeout(search._timer);
  search._timer = setTimeout(() => {
    query = search.value;
    render();
  }, 120);
});

grid.addEventListener("click", (event) => {
  const btn = event.target.closest("[data-open]");
  if (btn) {
    event.preventDefault();
    openEntry(btn.dataset.open);
    return;
  }
  const card = event.target.closest("[data-entry]");
  if (card && !event.target.closest("a")) openEntry(card.dataset.entry);
});

load();