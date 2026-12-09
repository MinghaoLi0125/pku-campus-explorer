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
  const card = document.querySelector("#me-card");
  try {
    const res = await fetch("api/me");
    const data = await res.json();
    const user = data.user;
    if (!user?.nickname) {
      card.innerHTML =
        `<p class="empty">还没有设置昵称。回到 <a href=".">地图</a> 设置一个吧。</p>`;
      return;
    }
    card.innerHTML = `
      <h2>${escapeHtml(user.nickname)}</h2>
      <p class="muted">贡献功能将在 M4 上线。目前可以先浏览地图、查看点位。</p>
      <p><a class="btn btn-ghost" href=".">回到地图</a></p>
    `;
  } catch (err) {
    card.innerHTML = `<p class="empty">加载失败：${escapeHtml(err.message)}</p>`;
  }
}

load();
