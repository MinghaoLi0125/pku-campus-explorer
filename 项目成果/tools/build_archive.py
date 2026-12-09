#!/usr/bin/env python3
"""Extract text + cover images from 燕园文物.zip into a static archive JSON.

Usage:
    python3 tools/build_archive.py

Source zip is expected at <repo>/燕园文物.zip (outside homework_final).
Outputs:
    static/data/archive.json
    static/archive/img/relic-XX.jpg
"""

from __future__ import annotations

import hashlib
import io
import json
import os
import re
import zipfile
from datetime import date
from pathlib import Path

from docx import Document
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
ZIP_PATH = ROOT.parents[1] / "燕园文物.zip"
OUT_JSON = ROOT / "static" / "data" / "archive.json"
OUT_IMG = ROOT / "static" / "archive" / "img"

SKIP_TITLES = {
    "关于资料整理的一些问题",
    "文物标识牌初步的方案——燕遗2.0",
}

SEED_MATCH = {
    "博雅塔": "boya-tower",
    "石舫": "stone-boat",
    "斯诺墓": "snow-grave",
    "日晷": "sundial",
    "塞万提斯像": "cervantes-statue",
    "李大钊像": "li-dazhao-statue",
    "蔡元培像": "cai-yuanpei-statue",
    "燕南园": "yannanyuan",
    "鸣鹤园": "minghe-yuan",
    "镜春园75号石狮": "jingchun-yuan",
    "静园石构件": "jingyuan",
}

AREA_KEYWORDS = [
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
]

SECTION_RE = re.compile(r"^【(.+?)】$")
ALT_HEADING_RE = re.compile(r"^(参考书目|参考文献|注释|备注|资料来源)[：:]?$")
KNOWN_HEADINGS = {
    "基本信息", "文物位置", "文物类别", "历史溯源", "文物特色", "名人故事",
    "象征与功能", "来历", "故事", "现状", "参考书目", "参考文献",
    "Distinguishing feature", "History", "Celebrity story", "Location", "Category",
}


def clean_title(stem: str) -> str:
    t = stem.strip()
    t = re.sub(r"\s+[A-Za-z][A-Za-z\s\-]+$", "", t).strip()
    return t or stem


def clean_text(parts: list[str]) -> str:
    text = "\n\n".join(p.strip() for p in parts if p.strip())
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def paragraph_text(doc: Document) -> list[tuple[str, str]]:
    out: list[tuple[str, str]] = []
    for p in doc.paragraphs:
        t = p.text.strip()
        if t:
            out.append((t, p.style.name if p.style else ""))
    return out


def build_sections(paras: list[tuple[str, str]], tables_text: str) -> list[dict[str, str]]:
    sections: list[dict[str, str]] = []
    current_heading = "正文"
    current: list[str] = []
    first = True

    def flush() -> None:
        nonlocal current
        text = clean_text(current)
        if text:
            sections.append({"heading": current_heading, "text": text})
        current = []

    for raw, style in paras:
        is_heading = (
            bool(SECTION_RE.match(raw))
            or bool(ALT_HEADING_RE.match(raw))
            or raw in KNOWN_HEADINGS
            or style.lower().startswith("heading")
        )
        if first and not is_heading:
            first = False
            continue
        first = False
        m = SECTION_RE.match(raw)
        if m:
            flush()
            current_heading = m.group(1).strip()
            continue
        if is_heading:
            flush()
            current_heading = raw.rstrip("：:").strip()
            continue
        current.append(raw)
    flush()
    if tables_text:
        sections.append({"heading": "表格信息", "text": tables_text})
    if not sections:
        sections = [{"heading": "正文", "text": clean_text([t for t, _ in paras])}]
    return sections


def table_text(doc: Document) -> str:
    rows: list[str] = []
    for table in doc.tables:
        for row in table.rows:
            cells = [c.text.strip().replace("\n", " ") for c in row.cells]
            line = " | ".join(c for c in cells if c)
            if line:
                rows.append(line)
    return "\n".join(rows)


def pick_image(doc: Document) -> bytes | None:
    best: tuple[int, bytes] | None = None
    for rel in doc.part.rels.values():
        if "image" not in rel.reltype:
            continue
        try:
            blob = rel.target_part.blob
            with Image.open(io.BytesIO(blob)) as im:
                w, h = im.size
                if w < 120 or h < 120:
                    continue
                area = w * h
            if best is None or area > best[0]:
                best = (area, blob)
        except Exception:
            continue
    return best[1] if best else None


def save_image(blob: bytes, slug: str) -> str | None:
    try:
        with Image.open(io.BytesIO(blob)) as im:
            im = im.convert("RGB")
            im.thumbnail((900, 900), Image.Resampling.LANCZOS)
            OUT_IMG.mkdir(parents=True, exist_ok=True)
            path = OUT_IMG / f"{slug}.jpg"
            im.save(path, "JPEG", quality=82, optimize=True)
            return f"archive/img/{slug}.jpg"
    except Exception as exc:
        print(f"  image skipped: {exc}")
        return None


def summary_of(sections: list[dict[str, str]], title: str) -> str:
    text = ""
    for s in sections:
        if s["heading"] in ("基本信息", "正文"):
            text = s["text"]
            break
    if not text:
        text = sections[0]["text"] if sections else ""
    text = re.sub(r"\s+", " ", text).strip()
    parts = re.split(r"(?<=[。！？])", text)
    summary = "".join(parts[:2]).strip()
    if len(summary) > 240:
        summary = summary[:240].rstrip() + "…"
    return summary or f"{title}（《燕园文物》资料库条目）"


def infer_area(title: str, text: str) -> str:
    if title in ("博雅塔", "石舫"):
        return "未名湖"
    if title == "花神庙碑":
        return "燕南园"
    if title.startswith("镜春园"):
        return "镜春园"
    if title.startswith("朗润园"):
        return "朗润园"
    if title.startswith("鸣鹤园"):
        return "鸣鹤园"
    if title.startswith("静园"):
        return "静园"
    if title in ("一体",) or "一体" in title or "魏士毅" in title:
        return "一体"
    if title.startswith("勺园"):
        return "勺园"
    if "西门" in title:
        return "西门"
    if title.startswith("红四楼"):
        return "红四楼"
    if title.startswith("治贝子园"):
        return "治贝子园"
    if title.startswith("守仁国际"):
        return "守仁国际"
    if title.startswith("慈济寺"):
        return "慈济寺"
    haystack = title + "\n" + text
    for keyword in AREA_KEYWORDS:
        if keyword in haystack:
            return keyword
    return "其他"


# ---------------------------------------------------------------------------
# Extra documents: 未名湖区景点介绍 + 燕小丫讲解词
# ---------------------------------------------------------------------------

EXTRA_DOCS = [
    {
        "path": ROOT.parents[1] / "未名湖区景点介绍.docx",
        "source": "未名湖区景点介绍",
        "titles": [
            "博雅塔", "未名湖", "石舫", "慈济寺山门", "斯诺墓", "临湖轩",
            "翻尾石鱼", "五供", "钟亭", "蔡元培铜像", "丹墀", "华表",
            "西校门", "德才均备体健全斋", "石屏风",
        ],
    },
    {
        "path": ROOT.parents[1] / "燕小丫讲解词（ 改2.0 ）.docx",
        "source": "燕小丫讲解词",
        "titles": [
            "北大概况", "百周年讲堂", "图书馆", "“振兴中华”碑", "博雅塔",
            "未名湖", "石舫", "湖心岛", "慈济寺山门", "斯诺墓", "临湖轩",
            "赖朴吾夏仁德墓", "镜春园", "朗润园", "断桥残雪石牌坊遗存",
            "柳浪闻莺石牌坊遗存", "鸣鹤园", "石屏风", "德才均备体健全斋",
            "翻尾石鱼", "五供", "钟亭", "蔡元培铜像", "燕京大学", "司徒雷登",
            "办公楼（贝公楼）", "贝施德", "丹墀", "华表", "西校门", "畅春园",
            "恩佑寺山门", "恩慕寺山门", "海晏堂流水槽", "葛利普教授碑",
            "国立西南联合大学纪念碑", "塞万提斯像", "勺园", "南北阁",
            "李大钊像", "静园", "杭爱墓碑、石像生", "燕南园", "花神庙碑",
        ],
    },
    {
        "path": None,
        "zip_member": "燕园文物/《燕园文物》补充信息/其他多个.docx",
        "source": "其他多个（拆分）",
        "titles": [
            "“断桥残雪”石牌坊构件", "“柳浪闻莺”石牌坊构件", "畅春园",
            "蔚秀园", "承泽园", "畅春园东北界碑", "“紫琳浸月”石碑",
            "“云根”石", "“重修观音庵”碑", "六圣祠碑",
        ],
    },
    {
        "path": None,
        "zip_member": "燕园文物/文物资料库/文物标识牌整理+鲁斯亭—钟亭.docx",
        "source": "文物标识牌整理（拆分）",
        "titles": ["鲁斯亭", "临湖轩", "翻尾石鱼", "钟亭"],
    },
]

ALIASES = {
    "蔡元培铜像": "蔡元培像",
    "石五供": "五供",
    "海晏堂流水槽": "海晏堂引水槽",
    "“断桥残雪”石牌坊构件": "断桥残雪石牌坊遗存",
    "“柳浪闻莺”石牌坊构件": "柳浪闻莺石牌坊遗存",
    "“紫琳浸月”石碑": "紫琳浸月碑",
    "“云根”石": "云根石",
    "“重修观音庵”碑": "重修观音庵碑",
}

EXTRA_SEED = {
    "未名湖": "weiming-lake",
    "翻尾石鱼": "stone-fish",
    "蔡元培铜像": "cai-yuanpei-statue",
    "华表": "huabiao",
    "西校门": "west-gate",
    "百周年讲堂": "century-hall",
    "图书馆": "pku-library",
    "静园": "jingyuan",
    "燕南园": "yannanyuan",
    "鸣鹤园": "minghe-yuan",
    "镜春园": "jingchun-yuan",
    "临湖轩": "linhu-xuan",
    "塞万提斯像": "cervantes-statue",
    "李大钊像": "li-dazhao-statue",
}

EXTRA_AREA = {
    "未名湖": "未名湖",
    "临湖轩": "未名湖",
    "翻尾石鱼": "未名湖",
    "钟亭": "未名湖",
    "湖心岛": "未名湖",
    "德才均备体健全斋": "未名湖",
    "南北阁": "未名湖",
    "百周年讲堂": "其他",
    "图书馆": "其他",
    "“振兴中华”碑": "其他",
    "镜春园": "镜春园",
    "朗润园": "朗润园",
    "鸣鹤园": "鸣鹤园",
    "燕南园": "燕南园",
    "静园": "静园",
    "勺园": "勺园",
    "西校门": "西门",
    "华表": "西门",
    "办公楼（贝公楼）": "西门",
    "丹墀": "西门",
    "花神庙碑": "燕南园",
    "畅春园": "其他",
    "恩佑寺山门": "其他",
    "恩慕寺山门": "其他",
    "海晏堂流水槽": "其他",
    "葛利普教授碑": "其他",
    "国立西南联合大学纪念碑": "其他",
    "杭爱墓碑、石像生": "其他",
    "“断桥残雪”石牌坊构件": "朗润园",
    "“柳浪闻莺”石牌坊构件": "朗润园",
    "畅春园": "其他",
    "蔚秀园": "其他",
    "承泽园": "其他",
    "畅春园东北界碑": "其他",
    "“紫琳浸月”石碑": "其他",
    "“云根”石": "其他",
    "“重修观音庵”碑": "其他",
    "六圣祠碑": "其他",
}


def norm_title(title: str) -> str:
    t = ALIASES.get(title, title)
    return re.sub(r"[\s“”\"'（）()、，,·]+", "", t)


def match_title(text: str, titles: list[str]) -> str | None:
    matches: list[str] = []
    for title in titles:
        if text == title:
            matches.append(title)
        elif text.startswith(title):
            suffix = text[len(title):]
            if suffix.startswith(" ") or re.match(r"^[A-Za-z“]", suffix):
                matches.append(title)
    return max(matches, key=len) if matches else None


def parse_multi_doc(
    doc_path: Path | None,
    titles: list[str],
    zip_member: str | None = None,
) -> list[tuple[str, str]]:
    if zip_member:
        with zipfile.ZipFile(ZIP_PATH) as z, z.open(zip_member) as fh:
            doc = Document(io.BytesIO(fh.read()))
    else:
        if doc_path is None or not doc_path.exists():
            print(f"  extra doc missing: {doc_path}")
            return []
        doc = Document(doc_path)
    items: list[tuple[str, str]] = []
    current_title: str | None = None
    buf: list[str] = []
    for p in doc.paragraphs:
        t = p.text.strip()
        if not t:
            continue
        matched = match_title(t, titles)
        if matched:
            if current_title and buf:
                items.append((current_title, clean_text(buf)))
            current_title = matched
            buf = []
        elif current_title:
            buf.append(t)
    if current_title and buf:
        items.append((current_title, clean_text(buf)))
    return [(t, text) for t, text in items if text]


def merge_extra_docs(entries: list[dict]) -> None:
    by_title = {norm_title(e["title"]): e for e in entries}
    extra_index = 0
    for doc in EXTRA_DOCS:
        source = doc["source"]
        items = parse_multi_doc(doc["path"], doc["titles"], doc.get("zip_member"))
        print(f"  {source}: {len(items)} sections")
        for title, text in items:
            display = ALIASES.get(title, title)
            key = norm_title(title)
            existing = by_title.get(key)
            if existing:
                existing["sections"].append({"heading": source, "text": text})
                existing.setdefault("sources", [existing.get("file", "")])
                if source not in existing["sources"]:
                    existing["sources"].append(source)
                existing.setdefault("keywords", [existing["title"]])
                for kw in (title, display):
                    if kw not in existing["keywords"]:
                        existing["keywords"].append(kw)
                continue
            extra_index += 1
            file_name = Path(doc["zip_member"]).name if doc.get("zip_member") else doc["path"].name
            item = {
                "id": f"extra-{extra_index:02d}",
                "title": display,
                "seed_id": EXTRA_SEED.get(display) or EXTRA_SEED.get(title),
                "area": EXTRA_AREA.get(title) or EXTRA_AREA.get(display) or infer_area(display, text),
                "summary": summary_of([{"heading": source, "text": text}], display),
                "sections": [{"heading": source, "text": text}],
                "image": None,
                "file": file_name,
                "sources": [source],
                "keywords": list(dict.fromkeys([title, display])),
            }
            entries.append(item)
            by_title[key] = item


def main() -> None:
    if not ZIP_PATH.exists():
        raise SystemExit(f"missing source zip: {ZIP_PATH}")
    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    OUT_IMG.mkdir(parents=True, exist_ok=True)

    with zipfile.ZipFile(ZIP_PATH) as z:
        names = sorted(n for n in z.namelist() if n.lower().endswith(".docx"))
        entries: list[dict] = []
        index = 0
        for name in names:
            stem = Path(name).stem
            if stem in SKIP_TITLES:
                continue
            index += 1
            if stem in ("其他多个", "文物标识牌整理+鲁斯亭—钟亭"):
                continue
            slug = f"relic-{index:02d}"
            title = clean_title(stem)
            print(f"[{index:02d}] {title}")
            with z.open(name) as fh:
                doc = Document(io.BytesIO(fh.read()))
            paras = paragraph_text(doc)
            tables = table_text(doc)
            sections = build_sections(paras, tables)
            full_text = "\n".join(s["text"] for s in sections)
            blob = pick_image(doc)
            image = save_image(blob, slug) if blob else None
            entries.append({
                "id": slug,
                "title": title,
                "seed_id": SEED_MATCH.get(stem),
                "area": infer_area(title, full_text),
                "summary": summary_of(sections, title),
                "sections": sections,
                "image": image,
                "file": Path(name).name,
            })

    merge_extra_docs(entries)

    for entry in entries:
        entry.setdefault("sources", [entry["file"]] if entry.get("file") else [])
        entry.setdefault("keywords", [entry["title"]])

    data = {
        "version": 5,
        "generated_at": date.today().isoformat(),
        "source": "《燕园文物》资料库（用户提供）",
        "entries": entries,
    }
    OUT_JSON.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\nwrote {OUT_JSON} ({OUT_JSON.stat().st_size // 1024} KB)")
    print(f"images: {len(list(OUT_IMG.glob('*.jpg')))} files")
    print(f"entries: {len(entries)}")


if __name__ == "__main__":
    main()