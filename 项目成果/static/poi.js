const CAT_LABEL = {
  relic: "文物 / 历史建筑",
  tree: "古树 / 名木 / 花卉",
  animal: "动物",
  place: "生活便利",
};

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
  const el = document.querySelector("#toast");
  if (!el) return;
  el.textContent = message;
  el.classList.add("is-show");
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => el.classList.remove("is-show"), 2600);
}

function formatMeta(key, value) {
  if (value === undefined || value === null || value === "") return "";
  const label = {
    type: "类型",
    study: "适合自习",
    open: "开放时间",
    socket: "插座",
    wifi: "WiFi",
    quiet: "安静度",
    seats: "座位",
    number: "编号",
    species: "物种 / 树种",
    age: "树龄 / 花期",
    era: "年代",
    level: "级别",
    count: "数量",
    behavior: "行为",
  }[key] || key;
  return `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(String(value))}</dd>`;
}

async function load() {
  const id = decodeURIComponent(location.pathname.split("/").filter(Boolean).pop() || "");
  const root = document.querySelector("#poi-detail");
  if (!id) {
    root.innerHTML = `<p class="muted">缺少点位 ID。</p>`;
    return;
  }

  try {
    const res = await fetch(`api/pois/${encodeURIComponent(id)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "加载失败");
    const poi = data.poi;

    let archiveEntry = null;
    let archiveEntries = [];
    try {
      const ares = await fetch("data/archive.json?v=5");
      if (ares.ok) {
        const archive = await ares.json();
        archiveEntries = archive.entries || [];
        archiveEntry = archiveEntries.find((e) => e.seed_id === poi.id) || null;
      }
    } catch {
      // archive is optional
    }
    const relatedEntries = findArchiveMatches(poi, archiveEntries)
      .filter((entry) => entry.id !== archiveEntry?.id)
      .slice(0, 4);

    const tags = (poi.tags || [])
      .map((t) => `<span class="tag">${escapeHtml(t)}</span>`)
      .join("");
    const alias = (poi.alias || []).length
      ? `<p class="alias">${escapeHtml(poi.alias.join(" / "))}</p>`
      : "";
    const photoIds = poi.photo_ids?.length
      ? poi.photo_ids
      : (poi.cover_photo ? [poi.cover_photo] : []);
    const coverSrc = poi.cover_photo
      ? `img/${encodeURIComponent(poi.cover_photo)}`
      : archiveEntry?.image || "";
    const cover = coverSrc
      ? `<img id="detail-cover" class="detail-cover" src="${coverSrc}" alt="${
        escapeHtml(poi.name)
      }">`
      : `<div class="detail-cover placeholder">暂无照片</div>`;
    const gallery = photoIds.length > 1
      ? `<div class="photo-strip">${photoIds.map((pid, i) =>
        `<img class="photo-thumb${i === 0 ? " is-active" : ""}" src="thumb/${encodeURIComponent(pid)}" data-full="img/${encodeURIComponent(pid)}" alt="照片 ${i + 1}">`
      ).join("")}</div>`
      : "";
    const hiddenMeta = new Set([
      "qr_text",
      "qr_url",
      "qr_title",
      "qr_description",
      "plaque_photo_id",
      "ocr_text",
      "ocr_level",
      "ocr_issuer",
      "level",
    ]);
    const meta = Object.entries(poi.meta || {})
      .filter(([k]) => !hiddenMeta.has(k))
      .map(([k, v]) => formatMeta(k, v))
      .join("");
    const verified = poi.verified === false
      ? `<div class="unverified">该点位的坐标或信息尚未核实，欢迎补充照片或纠错。</div>`
      : "";
    const osmUrl =
      `https://www.openstreetmap.org/?mlat=${poi.lat}&mlon=${poi.lng}#map=19/${poi.lat}/${poi.lng}`;
    const wikiUrl = `https://zh.wikipedia.org/w/index.php?search=${
      encodeURIComponent(poi.name)
    }`;
    const videoBlock = poi.video_id
      ? `<div class="detail-video-wrap">
          <div class="field-label">动物观察视频</div>
          <video class="detail-video" controls playsinline preload="metadata" src="video/${
        encodeURIComponent(poi.video_id)
      }"></video>
        </div>`
      : "";
    const relatedBlock = relatedEntries.length
      ? `<div class="archive-link-box">
          <div>
            <strong>资料库相关条目</strong>
            <p>${
        relatedEntries.map((entry) =>
          `<a href="archive?entry=${encodeURIComponent(entry.id)}">${escapeHtml(entry.title)}</a>`
        ).join(" · ")
      }</p>
          </div>
        </div>`
      : "";
    const archiveBlock = archiveEntry
      ? `<div class="archive-link-box">
          <div>
            <strong>《燕园文物》资料库</strong>
            <p>${escapeHtml(archiveEntry.summary)}</p>
          </div>
          <a class="btn btn-ghost" href="archive?entry=${encodeURIComponent(archiveEntry.id)}">阅读全文</a>
        </div>`
      : "";
    const qrText = typeof poi.meta?.qr_text === "string" ? poi.meta.qr_text : "";
    const qrUrl = typeof poi.meta?.qr_url === "string" ? poi.meta.qr_url : "";
    const qrTitle = typeof poi.meta?.qr_title === "string" ? poi.meta.qr_title : "";
    const qrDesc = typeof poi.meta?.qr_description === "string" ? poi.meta.qr_description : "";
    const qrBlock = (qrText || qrUrl)
      ? `<div class="qr-info-box">
          <strong>铭牌二维码</strong>
          ${qrTitle ? `<p><b>页面标题：</b>${escapeHtml(qrTitle)}</p>` : ""}
          ${qrDesc ? `<p>${escapeHtml(qrDesc)}</p>` : ""}
          ${qrText ? `<p class="muted">${escapeHtml(qrText)}</p>` : ""}
          ${
        qrUrl
          ? `<a href="${escapeHtml(qrUrl)}" target="_blank" rel="noopener">打开二维码链接</a>`
          : ""
      }
        </div>`
      : "";
    const ocrText = typeof poi.meta?.ocr_text === "string" ? poi.meta.ocr_text : "";
    const ocrLevel = typeof poi.meta?.level === "string" ? poi.meta.level : "";
    const ocrIssuer = typeof poi.meta?.ocr_issuer === "string" ? poi.meta.ocr_issuer : "";
    const ocrBlock = ocrText
      ? `<div class="ocr-info-box">
          <strong>铭牌 OCR</strong>
          <p class="ocr-text">${escapeHtml(ocrText)}</p>
          ${ocrLevel ? `<p>级别：${escapeHtml(ocrLevel)}</p>` : ""}
          ${ocrIssuer ? `<p>制牌：${escapeHtml(ocrIssuer)}</p>` : ""}
        </div>`
      : "";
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

    root.innerHTML = `
      ${cover}
      ${gallery}
      ${videoBlock}
      <div class="detail-body">
        <span class="cat-tag ${poi.cat}">${CAT_LABEL[poi.cat] || poi.cat}</span>
        <h1>${escapeHtml(poi.name)}</h1>
        ${alias}
        <p class="desc">${escapeHtml(poi.desc)}</p>
        <div class="tag-list">${tags}</div>
        ${archiveBlock}
        ${relatedBlock}
        ${qrBlock}
        ${ocrBlock}
        <dl class="meta-grid">
          <dt>坐标</dt><dd>${poi.lat.toFixed(5)}, ${poi.lng.toFixed(5)}</dd>
          <dt>照片</dt><dd>${poi.photo_count || 0} 张</dd>
          <dt>来源</dt><dd>${escapeHtml(poi.source || "用户上传")}</dd>
          ${meta}
        </dl>
        ${verified}
        <div class="panel-actions">
          <a class="btn btn-primary" href="upload?poi=${encodeURIComponent(poi.id)}">补充照片</a>
          ${extraActions}
          <a class="btn btn-ghost" href="${osmUrl}" target="_blank" rel="noopener">在 OSM 打开</a>
          <a class="btn btn-ghost" href=".">返回地图</a>
        </div>
      </div>
    `;
    for (const thumb of root.querySelectorAll(".photo-thumb")) {
      thumb.addEventListener("click", () => {
        const cover = root.querySelector("#detail-cover");
        if (cover) cover.src = thumb.dataset.full;
        for (const item of root.querySelectorAll(".photo-thumb")) {
          item.classList.toggle("is-active", item === thumb);
        }
      });
    }
    root.addEventListener("click", async (event) => {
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
    document.title = `${poi.name} · 燕园探索`;
  } catch (err) {
    root.innerHTML = `<p class="muted">${
      escapeHtml(err.message)
    }</p><p><a href=".">返回地图</a></p>`;
    toast(err.message);
  }
}

load();
