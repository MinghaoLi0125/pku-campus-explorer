const CAT_LABEL = { relic: "文物 / 历史建筑", tree: "古树 / 名木 / 花卉", animal: "动物", place: "生活便利" };

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[ch]));
}

async function load() {
  const grid = document.querySelector("#stat-grid");
  const recent = document.querySelector("#recent");
  try {
    const res = await fetch("api/stats");
    const data = await res.json();
    const cards = [
      { num: data.total, label: "点位总数", cls: "" },
      { num: data.cats.relic, label: CAT_LABEL.relic, cls: "relic" },
      { num: data.cats.tree, label: CAT_LABEL.tree, cls: "tree" },
      { num: data.cats.animal, label: CAT_LABEL.animal, cls: "animal" },
      { num: data.cats.place, label: CAT_LABEL.place, cls: "place" },
      { num: data.photos, label: "照片", cls: "" },
      { num: data.contributors, label: "贡献者", cls: "" },
    ];
    grid.innerHTML = cards.map((c) =>
      `<div class="stat-card ${c.cls}">
        <div class="num">${c.num}</div>
        <div class="label">${escapeHtml(c.label)}</div>
      </div>`
    ).join("");

    if (!data.recent?.length) {
      recent.innerHTML = `<p class="empty">还没有点位。</p>`;
      return;
    }
    recent.innerHTML = `<ul class="recent-list">${
      data.recent.map((poi) =>
        `<li>
          <span class="cat-dot ${poi.cat}"></span>
          <span class="grow"><a href="poi/${encodeURIComponent(poi.id)}">${
          escapeHtml(poi.name)
        }</a></span>
          <span class="muted">${escapeHtml(CAT_LABEL[poi.cat] || poi.cat)}</span>
        </li>`
      ).join("")
    }</ul>`;
  } catch (err) {
    grid.innerHTML = `<p class="empty">加载失败：${escapeHtml(err.message)}</p>`;
    recent.innerHTML = "";
  }
}

load();
