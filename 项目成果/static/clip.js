const AI_DATA_URL = "data/ai.json?v=2";
const MODEL_CACHE = "campus-ai-v1";
const INPUT_SIZE = 256;

let dataPromise = null;
let sessionPromise = null;

function loadData() {
  if (!dataPromise) {
    dataPromise = fetch(AI_DATA_URL, { headers: { accept: "application/json" } }).then((res) => {
      if (!res.ok) throw new Error(`AI 数据加载失败：HTTP ${res.status}`);
      return res.json();
    });
  }
  return dataPromise;
}

function ortRuntime() {
  const ort = globalThis.ort;
  if (!ort) throw new Error("ONNX Runtime 未加载");
  ort.env.wasm.wasmPaths = new URL("vendor/ort/", document.baseURI).href;
  ort.env.wasm.numThreads = 1;
  return ort;
}

async function fetchWithCache(url, onProgress) {
  let cache = null;
  try {
    cache = await caches.open(MODEL_CACHE);
    const hit = await cache.match(url);
    if (hit) {
      onProgress?.({ status: "progress", file: "本地缓存", progress: 100 });
      return await hit.arrayBuffer();
    }
  } catch {
    // Cache API may be unavailable (e.g. non-secure context)
  }

  const res = await fetch(url, { mode: "cors" });
  if (!res.ok) throw new Error(`模型下载失败：HTTP ${res.status}`);
  const total = Number(res.headers.get("content-length")) || 0;
  const reader = res.body.getReader();
  const chunks = [];
  let received = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    onProgress?.({
      status: "progress",
      file: "视觉模型（44MB）",
      progress: total ? (received / total) * 100 : 0,
      loaded: received,
      total,
    });
  }
  const blob = new Blob(chunks, { type: "application/octet-stream" });
  if (cache) {
    try {
      await cache.put(url, new Response(blob.slice(0), {
        headers: { "content-type": "application/octet-stream" },
      }));
    } catch {
      // ignore cache failures
    }
  }
  return await blob.arrayBuffer();
}

async function getSession(onProgress) {
  if (sessionPromise) return await sessionPromise;
  sessionPromise = (async () => {
    const data = await loadData();
    const ort = ortRuntime();
    onProgress?.({ status: "initiate", file: "视觉模型" });
    const buffer = await fetchWithCache(data.model, onProgress);
    onProgress?.({ status: "initiate", file: "推理引擎" });
    return await ort.InferenceSession.create(buffer, {
      executionProviders: ["wasm"],
      graphOptimizationLevel: "all",
    });
  })();
  try {
    return await sessionPromise;
  } catch (err) {
    sessionPromise = null;
    throw err;
  }
}

async function decodeImage(blob) {
  if ("createImageBitmap" in globalThis) return await createImageBitmap(blob);
  return await new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("无法读取这张图片"));
    img.src = URL.createObjectURL(blob);
  });
}

async function embedImage(ort, session, blob) {
  const image = await decodeImage(blob);
  const width = image.width || image.naturalWidth;
  const height = image.height || image.naturalHeight;
  if (!width || !height) throw new Error("图片尺寸异常");

  const scale = INPUT_SIZE / Math.min(width, height);
  const w = Math.max(INPUT_SIZE, Math.round(width * scale));
  const h = Math.max(INPUT_SIZE, Math.round(height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(image, 0, 0, w, h);
  const left = Math.floor((w - INPUT_SIZE) / 2);
  const top = Math.floor((h - INPUT_SIZE) / 2);
  const pixels = ctx.getImageData(left, top, INPUT_SIZE, INPUT_SIZE).data;

  const area = INPUT_SIZE * INPUT_SIZE;
  const input = new Float32Array(3 * area);
  for (let i = 0; i < area; i++) {
    input[i] = pixels[i * 4] / 255;
    input[area + i] = pixels[i * 4 + 1] / 255;
    input[area * 2 + i] = pixels[i * 4 + 2] / 255;
  }

  const tensor = new ort.Tensor("float32", input, [1, 3, INPUT_SIZE, INPUT_SIZE]);
  const outputs = await session.run({ [session.inputNames[0]]: tensor });
  const emb = outputs[session.outputNames[0]].data;
  let norm = 0;
  for (const value of emb) norm += value * value;
  norm = Math.sqrt(norm) || 1;
  return Array.from(emb, (value) => value / norm);
}

function cosine(a, b) {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot;
}

function softmaxTop(top, temperature = 20) {
  const max = top[0]?.cosine ?? 0;
  const exps = top.map((item) => Math.exp((item.cosine - max) * temperature));
  const sum = exps.reduce((a, b) => a + b, 0) || 1;
  return top.map((item, i) => ({ ...item, score: exps[i] / sum }));
}

async function analyze(blob, mode, onProgress) {
  const data = await loadData();
  const ort = ortRuntime();
  const session = await getSession(onProgress);
  onProgress?.({ status: "ready", file: "视觉模型" });
  const embedding = await embedImage(ort, session, blob);

  const items = mode === "animal" ? data.animal_species : data.species;
  const scored = items.map((item) => ({
    key: item.key,
    name: item.name,
    latin: item.latin,
    cosine: cosine(embedding, item.vector),
  }));
  scored.sort((a, b) => b.cosine - a.cosine);
  const top = scored.slice(0, 5);
  return softmaxTop(top);
}

globalThis.CampusAI = { analyze };