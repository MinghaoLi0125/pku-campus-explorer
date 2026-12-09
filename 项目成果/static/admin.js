const CAT_LABEL = { relic: "文物", tree: "古树", animal: "动物", place: "生活便利" };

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
  el.textContent = message;
  el.classList.add("is-show");
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => el.classList.remove("is-show"), 2600);
}

const tokenInput = document.querySelector("#admin-token");
tokenInput.value = localStorage.getItem("admin_token") || "";
tokenInput.addEventListener("change", () => {
  localStorage.setItem("admin_token", tokenInput.value.trim());
});

async function adminAction(action, id) {
  const token = tokenInput.value.trim();
  if (!token) return toast("请先填写管理密钥");
  if (action === "delete" && !confirm("确定删除这个点位？不可恢复。")) return;
  const res = await fetch(`api/admin/${action}/${encodeURIComponent(id)}`, {
    method: "POST",
    headers: { "x-admin-token": token },
  });
  const data = await res.json();
  if (!res.ok) return toast(data.error || "操作失败");
  toast(action === "hide" ? "已隐藏" : "已删除");
  await load();
}

async function load() {
  const box = document.querySelector("#admin-list");
  box.innerHTML = `<p class="muted">正在加载…</p>`;
  try {
    const res = await fetch("api/pois");
    const data = await res.json();
    const pois = data.pois || [];
    if (!pois.length) {
      box.innerHTML = `<p class="empty">没有点位。</p>`;
      return;
    }
    box.innerHTML = `<table class="rank-table">
      <thead><tr><th>名称</th><th>类别</th><th>坐标</th><th class="num">操作</th></tr></thead>
      <tbody>${
      pois.map((poi) =>
        `<tr>
        <td><a href="poi/${encodeURIComponent(poi.id)}">${escapeHtml(poi.name)}</a></td>
        <td>${escapeHtml(CAT_LABEL[poi.cat] || poi.cat)}</td>
        <td class="muted">${poi.lat.toFixed(5)}, ${poi.lng.toFixed(5)}</td>
        <td class="num">
          <button class="btn btn-ghost" data-action="hide" data-id="${
          escapeHtml(poi.id)
        }">隐藏</button>
          <button class="btn btn-ghost" data-action="delete" data-id="${
          escapeHtml(poi.id)
        }">删除</button>
        </td>
      </tr>`
      ).join("")
    }</tbody>
    </table>`;
    box.onclick = (event) => {
      const btn = event.target.closest("button[data-action]");
      if (!btn) return;
      adminAction(btn.dataset.action, btn.dataset.id);
    };
  } catch (err) {
    box.innerHTML = `<p class="empty">加载失败：${escapeHtml(err.message)}</p>`;
  }
}

document.querySelector("#load-btn").addEventListener("click", load);
if (tokenInput.value) load();
