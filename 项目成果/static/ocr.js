const OCR_BASE = "https://hf-mirror.com/x3zvawq/paddleocr-js-onnx/resolve/main/ppocr_v5_mobile/";
const OCR_CACHE = "campus-ocr-v1";
let servicePromise = null;

async function fetchCached(url, kind, onProgress) {
  let cache = null;
  try {
    cache = await caches.open(OCR_CACHE);
    const hit = await cache.match(url);
    if (hit) {
      onProgress?.({ stage: "model", file: kind, progress: 100 });
      return kind === "字典" ? await hit.text() : await hit.arrayBuffer();
    }
  } catch {
    // ignore cache failures
  }
  const res = await fetch(url, { mode: "cors" });
  if (!res.ok) throw new Error(`${kind}下载失败：HTTP ${res.status}`);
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
      stage: "model",
      file: kind,
      progress: total ? (received / total) * 100 : 0,
      loaded: received,
      total,
    });
  }
  if (cache) {
    try {
      await cache.put(url, new Response(new Blob(chunks), { headers: { "content-type": "application/octet-stream" } }));
    } catch {
      // ignore
    }
  }
  const blob = new Blob(chunks);
  return kind === "字典" ? await blob.text() : await blob.arrayBuffer();
}

async function getService(onProgress) {
  if (servicePromise) return await servicePromise;
  servicePromise = (async () => {
    const ort = globalThis.ort;
    if (!ort) throw new Error("ONNX Runtime 未加载");
    ort.env.wasm.wasmPaths = new URL("vendor/ort/", document.baseURI).href;
    ort.env.wasm.numThreads = 1;
    const mod = await import(new URL("vendor/paddleocr/index.mjs", document.baseURI).href);
    const [det, rec, dict] = await Promise.all([
      fetchCached(OCR_BASE + "PP-OCRv5_mobile_det_infer.onnx", "检测模型", onProgress),
      fetchCached(OCR_BASE + "PP-OCRv5_mobile_rec_infer.onnx", "识别模型", onProgress),
      fetchCached(OCR_BASE + "ppocrv5_dict.txt", "字典", onProgress),
    ]);
    onProgress?.({ stage: "model", file: "初始化 OCR 引擎", progress: 100 });
    return await mod.PaddleOcrService.createInstance({
      ort,
      modelPreset: "PP-OCRv5_mobile",
      detection: { modelBuffer: det },
      recognition: {
        modelBuffer: rec,
        charactersDictionary: mod.parseRecognitionDictionary(dict),
      },
    });
  })();
  try {
    return await servicePromise;
  } catch (err) {
    servicePromise = null;
    throw err;
  }
}

function parsePlaqueText(text) {
  const compact = String(text || "").replace(/\r/g, "").replace(/[ \t]+/g, " ");
  const lines = compact.split("\n").map((line) => line.trim()).filter(Boolean);
  const number = compact.match(/编[^\d\n]{0,6}号[：:]\s*([A-Za-z0-9-]+)/)?.[1] || "";
  const species = compact.match(/科[：:]\s*([^\n]+)/)?.[1]?.trim() || "";
  const latin = compact.match(/学\s*名[：:]\s*([^\n]+)/)?.[1]?.trim() || "";
  const era = compact.match(/年[^\n]{0,3}代[：:]\s*([^\n]+)/)?.[1]?.trim()
    || compact.match(/树[^\n]{0,3}龄[：:]\s*([^\n]+)/)?.[1]?.trim() || "";
  const age = era.match(/(?:约)?\s*(\d{2,4})\s*年/)?.[1] || era;
  const level = compact.match(/[（(]\s*(一级|二级|三级)\s*[）)]/)?.[1] || "";
  const issuer = lines.find((line) => /园林绿化局|人民政府|文物局/.test(line)) || "";
  return {
    number,
    species: species || latin,
    latin,
    era,
    age,
    level,
    issuer,
    raw: text,
  };
}

async function recognize(file, onProgress) {
  const service = await getService(onProgress);
  const bitmap = await createImageBitmap(file);
  const width = bitmap.width;
  const height = bitmap.height;
  const scale = Math.min(1, 2000 / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  onProgress?.({ stage: "ocr", file: "识别文字", progress: 0 });
  const results = await service.recognize(
    { width: canvas.width, height: canvas.height, data: pixels },
    {
      onProgress: (event) => {
        onProgress?.({
          stage: "ocr",
          file: event.stage || "识别文字",
          progress: event.progress ?? 0,
        });
      },
    },
  );
  const text = service.processRecognition(results).text;
  onProgress?.({ stage: "ocr", file: "识别文字", progress: 100 });
  return { text, fields: parsePlaqueText(text) };
}

globalThis.CampusOCR = { recognize, parse: parsePlaqueText };
