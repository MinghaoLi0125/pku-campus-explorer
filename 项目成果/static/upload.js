const PKU_CENTER = [39.9928, 116.3055];
const PKU_BOUNDS = { minLat: 39.975, maxLat: 40.01, minLng: 116.28, maxLng: 116.33 };
const MAX_UPLOAD_BYTES = 1_150_000;

const state = {
  mode: "new",
  poi: null,
  lat: null,
  lng: null,
  fullBlob: null,
  thumbBlob: null,
  width: 0,
  height: 0,
  user: null,
  photoGps: null,
  locationSource: null,
  videoFile: null,
  videoUrl: null,
  plaqueFull: null,
  plaqueThumb: null,
  plaqueUrl: null,
  qrText: null,
  qrUrl: null,
  qrTitle: null,
  qrDescription: null,
  ocrText: null,
  ocrFields: null,
};

const $ = (sel) => document.querySelector(sel);
const catEl = $("#cat");
const nameEl = $("#name");
const descEl = $("#desc");
const tagsEl = $("#tags");
const metaFieldsEl = $("#meta-fields");
const statusEl = $("#status");
const submitBtn = $("#submit-btn");
const coordsEl = $("#coords");
const previewEl = $("#photo-preview");
const dropTitle = $("#dropzone-title");
const dropHint = $("#dropzone-hint");
const useGpsEl = $("#use-gps");
const gpsOptionEl = $("#gps-option");
const gpsCoordsEl = $("#gps-coords");
const gpsNoteEl = $("#gps-note");
const aiBox = $("#ai-box");
const aiBtn = $("#ai-btn");
const aiHint = $("#ai-hint");
const aiResults = $("#ai-results");
const videoField = $("#video-field");
const videoInput = $("#video-input");
const videoBtn = $("#video-btn");
const videoHint = $("#video-hint");
const videoPreview = $("#video-preview");
const plaqueField = $("#plaque-field");
const plaqueCameraInput = $("#plaque-camera-input");
const plaqueAlbumInput = $("#plaque-album-input");
const plaqueCameraBtn = $("#plaque-camera-btn");
const plaqueAlbumBtn = $("#plaque-album-btn");
const plaqueHint = $("#plaque-hint");
const plaquePreview = $("#plaque-preview");
const qrResultEl = $("#qr-result");
const ocrResultEl = $("#ocr-result");

let map;
let marker = null;
let locationLocked = false;

function toast(message) {
  const el = $("#toast");
  el.textContent = message;
  el.classList.add("is-show");
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => el.classList.remove("is-show"), 2600);
}

function setStatus(message) {
  statusEl.textContent = message;
}

function inPku(lat, lng) {
  return lat >= PKU_BOUNDS.minLat && lat <= PKU_BOUNDS.maxLat &&
    lng >= PKU_BOUNDS.minLng && lng <= PKU_BOUNDS.maxLng;
}

function initMap() {
  map = L.map("pick-map", { center: PKU_CENTER, zoom: 16, zoomControl: true });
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

  map.on("click", (event) => {
    if (locationLocked) return;
    setLocation(event.latlng.lat, event.latlng.lng);
  });
}

function updateCoords() {
  if (state.lat === null || state.lng === null) {
    coordsEl.textContent = "在右侧地图点选，或使用我的位置";
    return;
  }
  coordsEl.textContent = `${state.lat.toFixed(5)}, ${state.lng.toFixed(5)}`;
}

function setLocation(lat, lng, pan = true, source = "manual") {
  if (source === "manual" && useGpsEl.checked) useGpsEl.checked = false;
  state.locationSource = source;
  state.lat = Number(lat);
  state.lng = Number(lng);
  if (!marker) {
    marker = L.marker([state.lat, state.lng], { draggable: true }).addTo(map);
    marker.on("dragend", () => {
      const p = marker.getLatLng();
      setLocation(p.lat, p.lng, false, "manual");
    });
  } else {
    marker.setLatLng([state.lat, state.lng]);
  }
  if (pan) map.panTo([state.lat, state.lng]);
  updateCoords();
}

function clearLocation() {
  if (marker) {
    map.removeLayer(marker);
    marker = null;
  }
  state.lat = null;
  state.lng = null;
  state.locationSource = null;
  updateCoords();
}

function initLocate() {
  $("#locate-btn").addEventListener("click", () => {
    if (locationLocked) {
      toast("补充照片模式沿用已有点位位置");
      return;
    }
    if (!navigator.geolocation) {
      toast("当前浏览器不支持定位");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        if (!inPku(latitude, longitude)) {
          toast("当前位置不在北大校园范围内");
          return;
        }
        map.setView([latitude, longitude], 18);
        setLocation(latitude, longitude, false);
      },
      () => toast("定位失败，请检查浏览器权限"),
      { enableHighAccuracy: true, timeout: 8000 },
    );
  });
}

const META_FIELDS = {
  relic: [
    ["type", "类型", "如：石雕 / 石碑 / 建筑"],
    ["era", "年代", "如：清代 / 1924"],
  ],
  tree: [
    ["type", "类型", "古树 / 名木 / 花卉"],
    ["species", "树种 / 花卉", "如：银杏 / 二月兰"],
    ["number", "编号", "古树铭牌编号（可选）"],
    ["age", "树龄 / 花期", "如：约 120 年 / 春季"],
  ],
  animal: [
    ["species", "物种", "如：鸳鸯 / 松鼠 / 戴胜"],
    ["count", "数量", "如：1 只 / 3 只"],
    ["behavior", "行为", "如：觅食 / 筑巢 / 停歇"],
  ],
  place: [
    ["type", "类型", "自习点 / 食堂 / 打印 / 饮水 / 超市"],
    ["open", "开放时间", "如：7:00-22:30"],
    ["socket", "插座", "多 / 少 / 无"],
    ["wifi", "WiFi", "稳定 / 一般 / 无"],
  ],
};

function renderMetaFields() {
  const fields = META_FIELDS[catEl.value] || [];
  metaFieldsEl.innerHTML = "";
  for (const [key, label, placeholder] of fields) {
    const wrap = document.createElement("label");
    wrap.className = "field meta-field";
    const span = document.createElement("span");
    span.textContent = label;
    const input = document.createElement("input");
    input.dataset.metaKey = key;
    input.placeholder = placeholder;
    wrap.append(span, input);
    metaFieldsEl.append(wrap);
  }
}

function collectMeta() {
  const out = {};
  for (const input of metaFieldsEl.querySelectorAll("input[data-meta-key]")) {
    const value = input.value.trim();
    if (value) out[input.dataset.metaKey] = value;
  }
  return out;
}

function parseTags(value) {
  return value.split(/[,，]/).map((s) => s.trim()).filter(Boolean).slice(0, 12);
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

function clearAiResults() {
  aiResults.hidden = true;
  aiResults.innerHTML = "";
  aiHint.textContent = "AI 物种识别：首次下载约 45MB 模型，建议 WiFi";
}

function clearVideo() {
  if (state.videoUrl) URL.revokeObjectURL(state.videoUrl);
  state.videoFile = null;
  state.videoUrl = null;
  videoPreview.src = "";
  videoPreview.hidden = true;
  videoHint.textContent = "≤5MB，建议 10–20 秒；不上传也可以";
}

function updateVideoUi() {
  const show = (state.mode === "new" && catEl.value === "animal") ||
    (state.mode === "add" && state.poi?.cat === "animal");
  if (!show) clearVideo();
  videoField.hidden = !show;
}

function handleVideo(file) {
  if (!file) return;
  if (!file.type.startsWith("video/")) {
    toast("请选择视频文件");
    return;
  }
  if (file.size > 5_000_000) {
    toast("视频太大了，请换一段 5MB 以内的短片");
    return;
  }
  clearVideo();
  state.videoFile = file;
  state.videoUrl = URL.createObjectURL(file);
  videoPreview.src = state.videoUrl;
  videoPreview.hidden = false;
  videoHint.textContent = `${(file.size / 1024 / 1024).toFixed(1)}MB · 已选择，可重新选择`;
}

function clearPlaque() {
  if (state.plaqueUrl) URL.revokeObjectURL(state.plaqueUrl);
  state.plaqueFull = null;
  state.plaqueThumb = null;
  state.plaqueUrl = null;
  state.qrText = null;
  state.qrUrl = null;
  state.qrTitle = null;
  state.qrDescription = null;
  state.ocrText = null;
  state.ocrFields = null;
  plaquePreview.src = "";
  plaquePreview.hidden = true;
  qrResultEl.hidden = true;
  qrResultEl.innerHTML = "";
  ocrResultEl.hidden = true;
  ocrResultEl.innerHTML = "";
  plaqueHint.textContent = "会自动识别二维码并读取信息";
}

function updatePlaqueUi() {
  const show = (state.mode === "new" && catEl.value === "tree") ||
    (state.mode === "add" && state.poi?.cat === "tree");
  if (!show) clearPlaque();
  plaqueField.hidden = !show;
}

async function scanQr(file) {
  const ZXing = globalThis.ZXing;
  if (!ZXing) throw new Error("二维码库未加载");
  const image = await decodeImage(file);
  const width = image.width || image.naturalWidth;
  const height = image.height || image.naturalHeight;
  const maxSide = Math.max(width, height);

  for (const cap of [2400, 1400]) {
    const scale = Math.min(1, cap / maxSide);
    const cw = Math.max(1, Math.round(width * scale));
    const ch = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0, cw, ch);
    const pixels = ctx.getImageData(0, 0, cw, ch).data;
    const count = cw * ch;
    const luminance = new Int32Array(count);
    for (let i = 0; i < count; i++) {
      luminance[i] = (pixels[i * 4 + 3] << 24) |
        (pixels[i * 4] << 16) |
        (pixels[i * 4 + 1] << 8) |
        pixels[i * 4 + 2];
    }
    for (const Binarizer of [ZXing.HybridBinarizer, ZXing.GlobalHistogramBinarizer]) {
      try {
        const source = new ZXing.RGBLuminanceSource(luminance, cw, ch);
        const bitmap = new ZXing.BinaryBitmap(new Binarizer(source));
        const result = new ZXing.QRCodeReader().decode(bitmap);
        if (result) return result.getText();
      } catch {
        // try next binarizer/scale
      }
    }
  }
  return null;
}

function showQrResult() {
  const parts = [`<strong>铭牌二维码</strong>`];
  if (state.qrTitle) parts.push(`<p><b>页面标题：</b>${escapeHtml(state.qrTitle)}</p>`);
  if (state.qrDescription) parts.push(`<p>${escapeHtml(state.qrDescription)}</p>`);
  if (state.qrText) parts.push(`<p class="muted">${escapeHtml(state.qrText)}</p>`);
  if (state.qrUrl) {
    parts.push(
      `<a href="${escapeHtml(state.qrUrl)}" target="_blank" rel="noopener">打开二维码链接</a>`,
    );
  }
  qrResultEl.innerHTML = parts.join("");
  qrResultEl.hidden = false;
}

async function resolveQrInfo(url) {
  try {
    const res = await fetch("api/qr/resolve", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      state.qrTitle = data.title || null;
      state.qrDescription = data.description || null;
      plaqueHint.textContent = "已读取二维码页面信息";
      showQrResult();
    } else {
      plaqueHint.textContent = data.error || "无法自动读取，可手动打开链接";
    }
  } catch {
    plaqueHint.textContent = "无法自动读取，可手动打开链接";
  }
}

function setMetaField(key, value) {
  if (!value) return;
  const input = metaFieldsEl.querySelector(`input[data-meta-key="${key}"]`);
  if (input && !input.value) input.value = value;
}

function applyOcrFields(fields) {
  if (!fields) return;
  renderMetaFields();
  setMetaField("type", fields.level ? `古树（${fields.level}）` : "古树");
  setMetaField("species", fields.species);
  setMetaField("number", fields.number);
  setMetaField("age", fields.age || fields.era);
}

function showOcrResult(ocr) {
  const fields = ocr.fields || {};
  const filled = [];
  if (fields.number) filled.push(`编号 ${fields.number}`);
  if (fields.species) filled.push(`物种 ${fields.species}`);
  if (fields.age) filled.push(`树龄 ${fields.age}`);
  if (fields.era && fields.era !== fields.age) filled.push(`年代 ${fields.era}`);
  if (fields.level) filled.push(`级别 ${fields.level}`);
  ocrResultEl.innerHTML = `<strong>铭牌 OCR</strong>
    <p class="ocr-text">${escapeHtml(ocr.text || "")}</p>
    ${filled.length ? `<p>已自动填入：${escapeHtml(filled.join(" · "))}（请核对）</p>` : ""}`;
  ocrResultEl.hidden = false;
}

async function handlePlaque(file) {
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    toast("请选择铭牌图片");
    return;
  }
  clearPlaque();
  plaqueHint.textContent = "正在处理铭牌…";
  try {
    const full = await compress(file, 1000, 0.82);
    const thumb = await compress(file, 400, 0.8);
    state.plaqueFull = full.blob;
    state.plaqueThumb = thumb.blob;
    state.plaqueUrl = URL.createObjectURL(full.blob);
    plaquePreview.src = state.plaqueUrl;
    plaquePreview.hidden = false;
    plaqueHint.textContent = "正在扫描二维码…";

    const code = await scanQr(file);
    if (code) {
      state.qrText = code;
      state.qrUrl = /^https?:\/\//i.test(code) ? code : null;
      showQrResult();
      if (state.qrUrl) {
        plaqueHint.textContent = "二维码已识别，正在读取页面信息…";
        await resolveQrInfo(state.qrUrl);
      } else {
        plaqueHint.textContent = "二维码已识别（文本内容）";
      }
    } else {
      plaqueHint.textContent = "未识别到二维码；可重拍/裁切到二维码，或手动填写信息";
    }

    if (globalThis.CampusOCR?.recognize) {
      plaqueHint.textContent = "正在识别铭牌文字（首次约 21MB）…";
      try {
        const ocr = await globalThis.CampusOCR.recognize(file, (p) => {
          const pct = Math.round(p.progress || 0);
          plaqueHint.textContent = p.stage === "model"
            ? `下载 OCR 模型：${p.file || ""} ${pct}%`
            : `正在识别铭牌文字：${p.file || ""} ${pct}%`;
        });
        if (ocr?.text) {
          state.ocrText = ocr.text;
          state.ocrFields = ocr.fields;
          applyOcrFields(ocr.fields);
          showOcrResult(ocr);
          plaqueHint.textContent = "铭牌文字已识别，已自动填入编号/物种/年代（请核对）";
        }
      } catch (err) {
        console.error(err);
        plaqueHint.textContent = "铭牌文字识别失败，可手动填写";
      }
    }
  } catch (err) {
    console.error(err);
    toast(err.message || "铭牌处理失败");
    plaqueHint.textContent = "铭牌处理失败，可重试或手动填写";
  }
}

function updateAiUi() {
  const show = state.mode === "new" && (catEl.value === "tree" || catEl.value === "animal");
  aiBox.hidden = !show;
  if (!show) {
    aiResults.hidden = true;
    return;
  }
  aiBtn.textContent = catEl.value === "animal" ? "AI 识别动物" : "AI 识别植物";
  aiBtn.disabled = !state.fullBlob;
}

function applySpecies(name) {
  const input = metaFieldsEl.querySelector('input[data-meta-key="species"]');
  if (input) {
    input.value = name;
    input.focus();
    toast(`已填入物种建议：${name}`);
  } else {
    toast(`AI 建议：${name}（请手动填写物种）`);
  }
  updateAiUi();
}

async function runAi() {
  if (!state.fullBlob) {
    toast("请先选择照片");
    return;
  }
  if (catEl.value !== "tree" && catEl.value !== "animal") {
    toast("AI 物种识别只用于古树/花卉和动物");
    return;
  }
  if (!globalThis.CampusAI?.analyze) {
    aiHint.textContent = "AI 脚本未加载，请刷新页面，或手动填写";
    return;
  }
  const group = catEl.value === "animal" ? "animal" : "plant";

  aiBtn.disabled = true;
  aiResults.hidden = true;
  aiResults.innerHTML = "";
  aiHint.textContent = "正在准备 AI 模型…";
  try {
    const results = await globalThis.CampusAI.analyze(state.fullBlob, group, (p) => {
      if (p.status === "progress") {
        aiHint.textContent = `下载模型：${p.file || ""} ${Math.round(p.progress || 0)}%`;
      } else if (p.status === "ready") {
        aiHint.textContent = "模型已加载，正在识别…";
      } else if (p.status === "initiate") {
        aiHint.textContent = `准备${p.file || "模型"}…`;
      }
    });
    const buttons = results.map((r) => {
      const pct = Math.round((r.score || 0) * 100);
      return `<button class="ai-result" type="button" data-species="${
        escapeHtml(r.name)
      }"><strong>${escapeHtml(r.name)}</strong><span>${pct}%</span></button>`;
    }).join("");
    aiResults.innerHTML = `<p class="ai-note">AI 物种建议（仅供参考），点击填入：</p>${buttons}`;
    aiResults.hidden = false;
    aiHint.textContent = "AI 物种建议（仅供参考），请人工确认";
    for (const btn of aiResults.querySelectorAll("button[data-species]")) {
      btn.addEventListener("click", () => applySpecies(btn.dataset.species));
    }
  } catch (err) {
    console.error(err);
    aiHint.textContent = "AI 识别失败，请手动填写（模型下载可能被网络阻断）";
  } finally {
    aiBtn.disabled = false;
  }
}

async function decodeImage(file) {
  if ("createImageBitmap" in window) {
    return await createImageBitmap(file);
  }
  return await new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("无法读取这张图片，请换 JPG/PNG"));
    img.src = URL.createObjectURL(file);
  });
}

async function compress(file, maxSize, quality) {
  const img = await decodeImage(file);
  const width = img.width || img.naturalWidth;
  const height = img.height || img.naturalHeight;
  if (!width || !height) throw new Error("图片尺寸异常");
  const scale = Math.min(1, maxSize / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  if (!blob) throw new Error("图片压缩失败");
  return { blob, width: canvas.width, height: canvas.height };
}

async function readPhotoGps(file) {
  if (!globalThis.exifr?.gps) return null;
  try {
    const gps = await globalThis.exifr.gps(file);
    if (!gps) return null;
    const lat = Number(gps.latitude);
    const lng = Number(gps.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    return { lat, lng };
  } catch {
    return null;
  }
}

async function handleFile(file, options = {}) {
  const fromAlbum = Boolean(options.fromAlbum);
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    toast("请选择图片文件");
    return;
  }

  state.photoGps = null;
  gpsOptionEl.hidden = true;
  gpsNoteEl.hidden = true;
  gpsCoordsEl.textContent = "";
  useGpsEl.checked = false;
  if (state.locationSource === "gps") clearLocation();
  clearAiResults();

  dropTitle.textContent = "正在处理图片…";
  dropHint.textContent = fromAlbum ? "读取照片信息并压缩…" : "压缩中，请稍候";
  submitBtn.disabled = true;
  try {
    if (fromAlbum && state.mode === "new") {
      const gps = await readPhotoGps(file);
      if (gps) {
        state.photoGps = gps;
        gpsCoordsEl.textContent = `${gps.lat.toFixed(5)}, ${gps.lng.toFixed(5)}`;
        if (inPku(gps.lat, gps.lng)) {
          gpsOptionEl.hidden = false;
          gpsNoteEl.textContent = "照片带 GPS；勾选后使用照片坐标，否则请在地图点选。照片本身会剥离 EXIF。";
        } else {
          gpsNoteEl.textContent = "照片位置不在北大校园范围内，请在地图手动选点。";
        }
      } else {
        gpsNoteEl.textContent = "这张相册照片没有可读的 GPS 位置，请在地图手动选点。";
      }
      gpsNoteEl.hidden = false;
    }

    let full = await compress(file, 1280, 0.82);
    if (full.blob.size > MAX_UPLOAD_BYTES) {
      full = await compress(file, 1000, 0.65);
    }
    if (full.blob.size > MAX_UPLOAD_BYTES) {
      throw new Error("图片压缩后仍然太大，请换一张");
    }
    const thumb = await compress(file, 400, 0.8);
    state.fullBlob = full.blob;
    state.thumbBlob = thumb.blob;
    state.width = full.width;
    state.height = full.height;
    if (previewEl.src) URL.revokeObjectURL(previewEl.src);
    previewEl.src = URL.createObjectURL(full.blob);
    previewEl.hidden = false;
    dropTitle.textContent = "已选择照片";
    dropHint.textContent = `${full.width}×${full.height} · ${Math.round(full.blob.size / 1024)}KB · 可重新选择`;
    updateAiUi();
  } catch (err) {
    state.fullBlob = null;
    state.thumbBlob = null;
    dropTitle.textContent = "拍照或从相册选择";
    dropHint.textContent = "会自动压缩并剥离 EXIF；单张上限约 1.2MB";
    toast(err.message);
    updateAiUi();
  } finally {
    submitBtn.disabled = false;
  }
}

async function loadMe() {
  try {
    const res = await fetch("api/me", { headers: { accept: "application/json" } });
    const data = await res.json();
    state.user = data.user;
    if (!data.user?.nickname) {
      $("#nickname-dialog").showModal();
    }
  } catch {
    // ignore; submit will ask again
  }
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
      const res = await fetch("api/me", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ nickname: input.value }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "保存失败");
      state.user = data.user;
      dialog.close();
      toast(`欢迎，${data.user.nickname}`);
    } catch (err) {
      error.textContent = err.message;
    }
  });
}

async function initMode() {
  const poiId = new URLSearchParams(location.search).get("poi");
  if (!poiId) {
    renderMetaFields();
    updateAiUi();
    updateVideoUi();
    updatePlaqueUi();
    return;
  }
  try {
    const res = await fetch(`api/pois/${encodeURIComponent(poiId)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "点位不存在");
    state.mode = "add";
    state.poi = data.poi;
    catEl.value = data.poi.cat;
    renderMetaFields();
    state.lat = data.poi.lat;
    state.lng = data.poi.lng;
    locationLocked = true;
    $("#page-title").textContent = "补充照片";
    $("#mode-banner").hidden = false;
    $("#mode-name").textContent = data.poi.name;
    $("#new-fields").hidden = true;
    $("#new-fields-2").hidden = true;
    gpsOptionEl.hidden = true;
    gpsNoteEl.hidden = true;
    aiBox.hidden = true;
    updateVideoUi();
    updatePlaqueUi();
    map.setView([data.poi.lat, data.poi.lng], 18);
    setLocation(data.poi.lat, data.poi.lng, false, "poi");
    coordsEl.textContent = `沿用「${data.poi.name}」的位置`;
  } catch (err) {
    toast(err.message);
  }
}

async function submit() {
  if (!state.user?.nickname) {
    $("#nickname-dialog").showModal();
    setStatus("请先保存昵称再提交");
    return;
  }
  const plaqueOnly = state.mode === "add" && state.poi?.cat === "tree" &&
    state.plaqueFull && state.plaqueThumb && state.poi?.cover_photo;
  if ((!state.fullBlob || !state.thumbBlob) && !plaqueOnly) {
    setStatus("请先选择一张照片或铭牌");
    return;
  }

  const meta = {};
  if (state.mode === "new") {
    const name = nameEl.value.trim();
    if (!name) {
      setStatus("请填写名称");
      nameEl.focus();
      return;
    }
    if (state.lat === null || state.lng === null) {
      setStatus("请在右侧地图选择位置");
      return;
    }
    if (!inPku(state.lat, state.lng)) {
      setStatus("点位需在北大校园范围内");
      return;
    }
    const extra = collectMeta();
    if (state.qrText) extra.qr_text = state.qrText;
    if (state.qrUrl) extra.qr_url = state.qrUrl;
    if (state.qrTitle) extra.qr_title = state.qrTitle;
    if (state.qrDescription) extra.qr_description = state.qrDescription;
    if (state.ocrText) extra.ocr_text = state.ocrText;
    if (state.ocrFields?.level) extra.level = state.ocrFields.level;
    if (state.ocrFields?.issuer) extra.ocr_issuer = state.ocrFields.issuer;
    if (state.ocrFields?.era) extra.era = state.ocrFields.era;
    Object.assign(meta, {
      cat: catEl.value,
      name,
      desc: descEl.value.trim(),
      tags: parseTags(tagsEl.value),
      lat: state.lat,
      lng: state.lng,
      meta: extra,
      width: state.width,
      height: state.height,
    });
  }

  if (state.mode === "add") {
    const extra = {};
    if (state.qrText) extra.qr_text = state.qrText;
    if (state.qrUrl) extra.qr_url = state.qrUrl;
    if (state.qrTitle) extra.qr_title = state.qrTitle;
    if (state.qrDescription) extra.qr_description = state.qrDescription;
    if (state.ocrText) extra.ocr_text = state.ocrText;
    if (state.ocrFields) {
      if (state.ocrFields.number) extra.number = state.ocrFields.number;
      if (state.ocrFields.species) extra.species = state.ocrFields.species;
      if (state.ocrFields.age || state.ocrFields.era) extra.age = state.ocrFields.age || state.ocrFields.era;
      if (state.ocrFields.era) extra.era = state.ocrFields.era;
      if (state.ocrFields.level) {
        extra.level = state.ocrFields.level;
        extra.type = `古树（${state.ocrFields.level}）`;
      }
      if (state.ocrFields.issuer) extra.ocr_issuer = state.ocrFields.issuer;
    }
    if (Object.keys(extra).length) meta.meta = extra;
  }

  const form = new FormData();
  form.set("meta", JSON.stringify(meta));
  if (state.fullBlob && state.thumbBlob) {
    form.append("image", state.fullBlob, "photo.jpg");
    form.append("thumb", state.thumbBlob, "thumb.jpg");
  }
  if (state.videoFile && !videoField.hidden) {
    form.append("video", state.videoFile, state.videoFile.name || "video.mp4");
  }
  if (state.plaqueFull && state.plaqueThumb && !plaqueField.hidden) {
    form.append("plaque", state.plaqueFull, "plaque.jpg");
    form.append("plaque_thumb", state.plaqueThumb, "plaque-thumb.jpg");
  }

  const url = state.mode === "add"
    ? `api/pois/${encodeURIComponent(state.poi.id)}/photos`
    : "api/pois";

  submitBtn.disabled = true;
  setStatus("正在上传…");
  try {
    const res = await fetch(url, { method: "POST", body: form });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `上传失败（${res.status}）`);
    setStatus("上传成功，正在跳转…");
    location.href = `poi/${encodeURIComponent(data.poi.id)}`;
  } catch (err) {
    setStatus(err.message);
    submitBtn.disabled = false;
  }
}

initMap();
initLocate();
initNickname();
loadMe();
initMode();
catEl.addEventListener("change", () => {
  renderMetaFields();
  updateAiUi();
  updateVideoUi();
  updatePlaqueUi();
});
$("#camera-btn").addEventListener("click", () => $("#camera-input").click());
$("#album-btn").addEventListener("click", () => $("#album-input").click());
$("#camera-input").addEventListener("change", (event) => {
  handleFile(event.target.files?.[0], { fromAlbum: false });
  event.target.value = "";
});
$("#album-input").addEventListener("change", (event) => {
  handleFile(event.target.files?.[0], { fromAlbum: true });
  event.target.value = "";
});
useGpsEl.addEventListener("change", () => {
  if (useGpsEl.checked && state.photoGps) {
    setLocation(state.photoGps.lat, state.photoGps.lng, true, "gps");
  } else if (!useGpsEl.checked && state.locationSource === "gps") {
    clearLocation();
  }
});
aiBtn.addEventListener("click", runAi);
videoBtn.addEventListener("click", () => videoInput.click());
videoInput.addEventListener("change", (event) => {
  handleVideo(event.target.files?.[0]);
  event.target.value = "";
});
plaqueCameraBtn.addEventListener("click", () => plaqueCameraInput.click());
plaqueAlbumBtn.addEventListener("click", () => plaqueAlbumInput.click());
plaqueCameraInput.addEventListener("change", (event) => {
  handlePlaque(event.target.files?.[0]);
  event.target.value = "";
});
plaqueAlbumInput.addEventListener("change", (event) => {
  handlePlaque(event.target.files?.[0]);
  event.target.value = "";
});
submitBtn.addEventListener("click", submit);
updateAiUi();
updateVideoUi();
updatePlaqueUi();