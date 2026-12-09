const CAT_LABEL = {
  relic: "文物 / 历史建筑",
  tree: "古树 / 名木 / 花卉",
  animal: "动物",
  place: "生活便利",
};
const CAT_CHAR = { relic: "文", tree: "树", animal: "动", place: "生" };
const PKU_CENTER = [39.9928, 116.3055];

const archiveBySeed = new Map();
const archiveEntries = [];

function findArchiveMatches(poi, entries) {
  const name = String(poi.name || "").trim().toLowerCase();
  const text = [poi.name, poi.desc, ...(poi.tags || [])].join(" ").toLowerCase();
  const seen = new Set();
  const out = [];
  for (const entry of entries) {
    const terms = [entry.title, ...(entry.keywords || [])]
      .map((value) => String(value || "").trim().toLowerCase())
      .filter(Boolean);
    const matched = terms.some((term) =>
      name.includes(term) || (term.length >= 3 && text.includes(term))
    );
    if (matched && !seen.has(entry.id)) {
      seen.add(entry.id);
      out.push(entry);
    }
  }
  return out.sort((a, b) => (b.title?.length || 0) - (a.title?.length || 0));
}

const state = {
  pois: [],
  cat: "all",
  query: "",
  markers: new Map(),
  user: null,
  me: null,
};

const $ = (sel) => document.querySelector(sel);
const map = L.map("map", {
  center: PKU_CENTER,
  zoom: 16,
  zoomControl: false,
  attributionControl: true,
});
L.control.zoom({ position: "bottomright" }).addTo(map);

const osm = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: "&copy; OpenStreetMap contributors",
});
const satellite = L.tileLayer(
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
  { maxZoom: 19, attribution: "Tiles &copy; Esri" },
);
const satelliteLabels = L.tileLayer(
  "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}",
  { maxZoom: 19, attribution: "Labels &copy; Esri" },
);
osm.addTo(map);
L.control.layers(
  { "OpenStreetMap": osm, "卫星图 (Esri)": satellite },
  { "地名标注": satelliteLabels },
  { position: "topright" },
).addTo(map);

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[ch]));
}

function toast(message) {
  const el = $("#toast");
  el.textContent = message;
  el.classList.add("is-show");
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => el.classList.remove("is-show"), 2600);
}

function markerIcon(cat) {
  return L.divIcon({
    className: "",
    html: `<div class="pin ${cat}"><span>${CAT_CHAR[cat] || "·"}</span></div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 30],
    popupAnchor: [0, -28],
  });
}

function poiMatches(poi) {
  if (state.cat !== "all" && poi.cat !== state.cat) return false;
  if (!state.query) return true;
  const q = state.query.toLowerCase();
  return [poi.name, poi.desc, ...(poi.tags || [])]
    .join(" ")
    .toLowerCase()
    .includes(q);
}

function updateCounts() {
  const counts = { all: state.pois.length, relic: 0, tree: 0, animal: 0, place: 0 };
  for (const poi of state.pois) counts[poi.cat]++;
  $("#count-all").textContent = counts.all;
  $("#count-relic").textContent = counts.relic;
  $("#count-tree").textContent = counts.tree;
  $("#count-animal").textContent = counts.animal;
  $("#count-place").textContent = counts.place;
}

function render() {
  for (const marker of state.markers.values()) marker.remove();
  state.markers.clear();

  const visible = state.pois.filter(poiMatches);
  for (const poi of visible) {
    const marker = L.marker([poi.lat, poi.lng], {
      icon: markerIcon(poi.cat),
      title: poi.name,
      riseOnHover: true,
    });
    marker.on("click", () => {
      showPanel(poi);
      map.panTo([poi.lat, poi.lng], { animate: true });
    });
    marker.addTo(map);
    state.markers.set(poi.id, marker);
  }

  $("#result-count").textContent = state.query || state.cat !== "all"
    ? `显示 ${visible.length} / ${state.pois.length}`
    : `共 ${state.pois.length} 个点位`;
}

function showPanel(poi) {
  const panel = $("#panel");
  const archive = archiveBySeed.get(poi.id);
  const related = findArchiveMatches(poi, archiveEntries)
    .filter((entry) => entry.id !== archive?.id)
    .slice(0, 3);
  const verified = poi.verified === false
    ? `<div class="unverified">该点位坐标或信息尚未核实，欢迎补充照片或纠错。</div>`
    : "";
  const tags = (poi.tags || [])
    .map((t) => `<span class="tag">${escapeHtml(t)}</span>`)
    .join("");
  const alias = (poi.alias || []).length
    ? `<p class="alias">${escapeHtml(poi.alias.join(" / "))}</p>`
    : "";
  const coverSrc = poi.cover || archive?.image || "";
  const cover = coverSrc
    ? `<img src="${escapeHtml(coverSrc)}" alt="${
      escapeHtml(poi.name)
    }" style="width:100%;border-radius:10px;margin-bottom:12px;object-fit:cover;max-height:210px">`
    : "";
  const osmUrl =
    `https://www.openstreetmap.org/?mlat=${poi.lat}&mlon=${poi.lng}#map=19/${poi.lat}/${poi.lng}`;
  const wikiUrl = `https://zh.wikipedia.org/w/index.php?search=${
    encodeURIComponent(poi.name)
  }`;
  const extraActions = [
    poi.cat === "relic"
      ? `<a class="btn btn-ghost" href="${wikiUrl}" target="_blank" rel="noopener">维基百科</a>`
      : "",
    poi.cat === "place"
      ? `<a class="btn btn-ghost treehole-link" href="https://treehole.pku.edu.cn/ch/web/pages/postSearch" target="_blank" rel="noopener" data-treehole-keyword="${
        escapeHtml(poi.name)
      }" title="打开树洞搜索，并复制点位名称">在树洞中搜索</a>`
      : "",
  ].join("");

  $("#panel-body").innerHTML = `
    ${cover}
    <span class="cat-tag ${poi.cat}">${CAT_LABEL[poi.cat] || poi.cat}</span>
    <h2>${escapeHtml(poi.name)}</h2>
    ${alias}
    <p class="desc">${escapeHtml(poi.desc)}</p>
    <div class="tag-list">${tags}</div>
    ${
      related.length
        ? `<div class="panel-related"><strong>资料库相关：</strong>${
          related.map((entry) =>
            `<a href="archive?entry=${encodeURIComponent(entry.id)}">${escapeHtml(entry.title)}</a>`
          ).join(" · ")
        }</div>`
        : ""
    }
    <dl class="meta-grid">
      <dt>坐标</dt><dd>${poi.lat.toFixed(5)}, ${poi.lng.toFixed(5)}</dd>
      <dt>照片</dt><dd>${poi.photo_count || 0} 张</dd>
      <dt>来源</dt><dd>${escapeHtml(poi.source || "用户上传")}</dd>
    </dl>
    ${verified}
    <div class="panel-actions">
      <a class="btn btn-primary" href="poi/${encodeURIComponent(poi.id)}">查看详情</a>
      <a class="btn btn-ghost" href="upload?poi=${encodeURIComponent(poi.id)}">补充照片</a>
      ${extraActions}
      ${
        archive
          ? `<a class="btn btn-ghost" href="archive?entry=${encodeURIComponent(archive.id)}">资料库</a>`
          : ""
      }
      <a class="btn btn-ghost" href="${osmUrl}" target="_blank" rel="noopener">在 OSM 打开</a>
    </div>
  `;
  panel.classList.add("is-open");
}

function closePanel() {
  $("#panel").classList.remove("is-open");
}

async function loadArchive() {
  try {
    const res = await fetch("data/archive.json?v=5", { headers: { accept: "application/json" } });
    if (!res.ok) return;
    const data = await res.json();
    for (const entry of data.entries || []) {
      archiveEntries.push(entry);
      if (entry.seed_id) archiveBySeed.set(entry.seed_id, entry);
    }
  } catch {
    // archive is optional
  }
}

async function loadPois() {
  try {
    const res = await fetch("api/pois", { headers: { accept: "application/json" } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    state.pois = data.pois || [];
    updateCounts();
    render();
  } catch (err) {
    console.error(err);
    toast("点位加载失败，请刷新页面");
  }
}

async function loadMe() {
  try {
    const res = await fetch("api/me", { headers: { accept: "application/json" } });
    const data = await res.json();
    state.me = data;
    state.user = data.user;
    if (!data.user?.nickname) {
      $("#nickname-dialog").showModal();
    }
  } catch {
    // browsing still works without a nickname
  }
}

async function saveNickname(nickname) {
  const res = await fetch("api/me", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ nickname }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "保存失败");
  state.user = data.user;
  state.me = { ...state.me, user: data.user };
  return data.user;
}

function initNickname() {
  const dialog = $("#nickname-dialog");
  const form = $("#nickname-form");
  const input = $("#nickname-input");
  const error = $("#nickname-error");

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    error.textContent = "";
    try {
      const user = await saveNickname(input.value);
      dialog.close();
      toast(`欢迎，${user.nickname}`);
    } catch (err) {
      error.textContent = err.message;
    }
  });
}

function initFilters() {
  $("#chips").addEventListener("click", (event) => {
    const btn = event.target.closest(".chip");
    if (!btn) return;
    state.cat = btn.dataset.cat;
    for (const chip of document.querySelectorAll(".chip")) {
      chip.classList.toggle("is-active", chip === btn);
    }
    render();
  });

  const search = $("#search");
  let timer = 0;
  search.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      state.query = search.value.trim();
      render();
    }, 120);
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "/" && document.activeElement !== search) {
      event.preventDefault();
      search.focus();
    }
  });
}

function initLocate() {
  $("#locate-btn").addEventListener("click", () => {
    if (!navigator.geolocation) {
      toast("当前浏览器不支持定位");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        map.setView([latitude, longitude], 18);
        L.circleMarker([latitude, longitude], {
          radius: 8,
          color: "#1f5f46",
          fillColor: "#1f5f46",
          fillOpacity: 0.9,
          weight: 2,
        }).addTo(map).bindPopup("我的位置").openPopup();
      },
      () => toast("定位失败，请检查浏览器权限"),
      { enableHighAccuracy: true, timeout: 8000 },
    );
  });
}

$("#panel-close").addEventListener("click", closePanel);

initFilters();
initLocate();
initNickname();
document.addEventListener("click", async (event) => {
  const link = event.target.closest(".treehole-link");
  if (!link) return;
  const keyword = link.dataset.treeholeKeyword || "";
  try {
    await navigator.clipboard.writeText(keyword);
    toast(`已复制「${keyword}」，粘贴到树洞搜索框即可`);
  } catch {
    toast(`请手动输入关键词：${keyword}`);
  }
});

loadArchive();
loadPois();
loadMe();
