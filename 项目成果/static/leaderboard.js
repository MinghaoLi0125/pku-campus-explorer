function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[ch]));
}

function badges(row) {
  const out = [];
  if (row.total >= 1) out.push("初次探索");
  if (row.cats.relic >= 5) out.push("文物猎人");
  if (row.cats.tree >= 5) out.push("古树守护者");
  if (row.cats.animal >= 5) out.push("动物观察家");
  if (row.cats.place >= 5) out.push("生活地图家");
  if (
    row.cats.relic >= 3 && row.cats.tree >= 3 && row.cats.animal >= 3 &&
    row.cats.place >= 3
  ) out.push("全能探索者");
  return out;
}

async function load() {
  const root = document.querySelector("#rank-body");
  try {
    const res = await fetch("api/leaderboard");
    const data = await res.json();
    const rows = data.rows || [];
    if (!rows.length) {
      root.innerHTML =
        `<p class="empty">还没有人上传点位。去 <a href="upload">上传第一个</a> 吧。</p>`;
      return;
    }
    const body = rows.map((row, i) => {
      const badgeHtml = badges(row)
        .map((b) => `<span class="badge">${escapeHtml(b)}</span>`)
        .join("");
      return `<tr>
        <td class="rank">${i + 1}</td>
        <td>${escapeHtml(row.nickname)}<div>${badgeHtml}</div></td>
        <td class="num">${row.cats.relic}</td>
        <td class="num">${row.cats.tree}</td>
        <td class="num">${row.cats.animal}</td>
        <td class="num">${row.cats.place}</td>
        <td class="num"><strong>${row.total}</strong></td>
      </tr>`;
    }).join("");
    root.innerHTML = `<table class="rank-table">
      <thead><tr>
        <th class="rank">#</th><th>贡献者</th>
        <th class="num">文物</th><th class="num">古树</th><th class="num">动物</th><th class="num">生活</th><th class="num">总计</th>
      </tr></thead>
      <tbody>${body}</tbody>
    </table>`;
  } catch (err) {
    root.innerHTML = `<p class="empty">加载失败：${escapeHtml(err.message)}</p>`;
  }
}

load();
