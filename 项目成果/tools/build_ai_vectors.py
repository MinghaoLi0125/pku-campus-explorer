#!/usr/bin/env python3
"""Precompute MobileCLIP text vectors for categories and campus species.

The browser only needs the vision encoder; text vectors are shipped as
static/data/ai.json. This avoids downloading the 160MB text encoder and avoids
the broken quantized vision encoder.

Requires the MobileCLIP S0 ONNX files (text_model_quantized.onnx + tokenizer.json).
Set MODEL_DIR, default /tmp/mclip.

Usage:
    MODEL_DIR=/tmp/mclip python3 tools/build_ai_vectors.py
"""

from __future__ import annotations

import json
import os
from datetime import date
from pathlib import Path

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

ROOT = Path(__file__).resolve().parents[1]
MODEL_DIR = Path(os.environ.get("MODEL_DIR", "/tmp/mclip"))
OUT = ROOT / "static" / "data" / "ai.json"

CATEGORIES = [
    {
        "key": "relic",
        "name": "文物 / 历史建筑",
        "prompts": [
            "a historical monument, sculpture, stone tablet, or old building on a university campus",
            "a photo of a campus cultural relic or memorial",
        ],
    },
    {
        "key": "tree",
        "name": "古树 / 名木 / 花卉",
        "prompts": [
            "an old tree, flower, or plant on a university campus",
            "a photo of a tree or flower in a campus garden",
        ],
    },
    {
        "key": "animal",
        "name": "动物",
        "prompts": [
            "an animal, bird, squirrel, or insect on a university campus",
            "a photo of a campus bird or small animal",
        ],
    },
    {
        "key": "place",
        "name": "生活便利",
        "prompts": [
            "a library, canteen, study spot, gym, or campus building",
            "a photo of a campus building or study space",
        ],
    },
]

SPECIES = [
    ("银杏", "Ginkgo biloba", "a ginkgo tree (Ginkgo biloba) with fan-shaped yellow leaves", "a close-up photo of ginkgo biloba leaves"),
    ("国槐", "Styphnolobium japonicum", "a Chinese scholar tree (Styphnolobium japonicum) with small leaves", "a close-up photo of Chinese scholar tree leaves"),
    ("侧柏", "Platycladus orientalis", "an oriental arborvitae (Platycladus orientalis) with scale-like leaves", "a close-up photo of oriental arborvitae foliage"),
    ("圆柏", "Juniperus chinensis", "a Chinese juniper (Juniperus chinensis) tree", "a close-up photo of Chinese juniper foliage"),
    ("油松", "Pinus tabuliformis", "a Chinese pine tree (Pinus tabuliformis) with needles", "a close-up photo of Chinese pine needles"),
    ("白皮松", "Pinus bungeana", "a lacebark pine (Pinus bungeana) with white bark", "a close-up photo of lacebark pine bark"),
    ("玉兰", "Magnolia denudata", "a white lily magnolia (Magnolia denudata) flower", "a close-up photo of white magnolia flowers"),
    ("紫玉兰", "Magnolia liliiflora", "a purple magnolia (Magnolia liliiflora) flower", "a close-up photo of purple magnolia flowers"),
    ("樱花", "Prunus serrulata", "a Japanese cherry blossom (Prunus serrulata) with pink flowers", "a close-up photo of cherry blossoms"),
    ("碧桃", "Prunus persica", "a peach blossom (Prunus persica) with pink flowers", "a close-up photo of peach blossoms"),
    ("海棠", "Malus spectabilis", "a crabapple (Malus spectabilis) with pink flowers", "a close-up photo of crabapple flowers"),
    ("丁香", "Syringa oblata", "a lilac (Syringa oblata) with purple flowers", "a close-up photo of lilac flowers"),
    ("连翘", "Forsythia suspensa", "a forsythia (Forsythia suspensa) with yellow flowers", "a close-up photo of forsythia flowers"),
    ("迎春", "Jasminum nudiflorum", "a winter jasmine (Jasminum nudiflorum) with yellow flowers", "a close-up photo of winter jasmine flowers"),
    ("紫藤", "Wisteria sinensis", "a wisteria (Wisteria sinensis) with purple flowers", "a close-up photo of wisteria flowers"),
    ("二月兰", "Orychophragmus violaceus", "a February orchid (Orychophragmus violaceus) with purple flowers", "a close-up photo of February orchid flowers"),
    ("荷花", "Nelumbo nucifera", "a lotus (Nelumbo nucifera) in a pond", "a close-up photo of lotus flowers and leaves"),
    ("睡莲", "Nymphaea", "a water lily (Nymphaea) in a pond", "a close-up photo of water lily flowers"),
    ("芦苇", "Phragmites australis", "a reed (Phragmites australis) by the water", "a close-up photo of reed plumes"),
    ("元宝枫", "Acer truncatum", "a trident maple (Acer truncatum) with maple leaves", "a close-up photo of trident maple leaves"),
    ("悬铃木", "Platanus", "a plane tree (Platanus) with large lobed leaves", "a close-up photo of plane tree leaves and bark"),
    ("白蜡", "Fraxinus chinensis", "a Chinese ash tree (Fraxinus chinensis)", "a close-up photo of Chinese ash leaves"),
    ("杨树", "Populus", "a poplar tree (Populus) with tall trunk", "a close-up photo of poplar leaves"),
    ("柳树", "Salix babylonica", "a weeping willow (Salix babylonica) by the water", "a close-up photo of weeping willow branches"),
    ("榆树", "Ulmus pumila", "a Chinese elm tree (Ulmus pumila)", "a close-up photo of Chinese elm leaves"),
    ("栾树", "Koelreuteria paniculata", "a goldenrain tree (Koelreuteria paniculata)", "a close-up photo of goldenrain tree flowers or seed pods"),
    ("金银木", "Lonicera maackii", "an Amur honeysuckle (Lonicera maackii) shrub", "a close-up photo of Amur honeysuckle flowers"),
    ("榆叶梅", "Prunus triloba", "a flowering plum (Prunus triloba) with pink flowers", "a close-up photo of flowering plum blossoms"),
    ("紫薇", "Lagerstroemia indica", "a crape myrtle (Lagerstroemia indica) with pink flowers", "a close-up photo of crape myrtle flowers"),
    ("木槿", "Hibiscus syriacus", "a rose of Sharon (Hibiscus syriacus) flower", "a close-up photo of rose of Sharon flowers"),
    ("月季", "Rosa chinensis", "a Chinese rose (Rosa chinensis) flower", "a close-up photo of Chinese rose flowers"),
    ("牡丹", "Paeonia suffruticosa", "a tree peony (Paeonia suffruticosa) flower", "a close-up photo of tree peony flowers"),
    ("芍药", "Paeonia lactiflora", "a herbaceous peony (Paeonia lactiflora) flower", "a close-up photo of herbaceous peony flowers"),
    ("鸢尾", "Iris", "an iris (Iris) with purple flowers", "a close-up photo of iris flowers"),
    ("萱草", "Hemerocallis", "a daylily (Hemerocallis) with orange flowers", "a close-up photo of daylily flowers"),
    ("玉簪", "Hosta", "a hosta (Hosta) with broad green leaves", "a close-up photo of hosta leaves"),
    ("竹", "Bamboo", "a bamboo grove", "a close-up photo of bamboo stems and leaves"),
]

ANIMALS = [
    ("绿头鸭", "Anas platyrhynchos", "a mallard duck (Anas platyrhynchos) on a pond", "a close-up photo of a mallard duck"),
    ("鸳鸯", "Aix galericulata", "a mandarin duck (Aix galericulata) with colorful plumage", "a close-up photo of a mandarin duck"),
    ("黑天鹅", "Cygnus atratus", "a black swan (Cygnus atratus) on the water", "a close-up photo of a black swan"),
    ("喜鹊", "Pica pica", "a Eurasian magpie (Pica pica) with black and white plumage", "a close-up photo of a magpie"),
    ("灰喜鹊", "Cyanopica cyanus", "an azure-winged magpie (Cyanopica cyanus)", "a close-up photo of an azure-winged magpie"),
    ("麻雀", "Passer montanus", "a Eurasian tree sparrow (Passer montanus)", "a close-up photo of a sparrow"),
    ("白头鹎", "Pycnonotus sinensis", "a light-vented bulbul (Pycnonotus sinensis) with a white head", "a close-up photo of a light-vented bulbul"),
    ("乌鸫", "Turdus merula", "a Eurasian blackbird (Turdus merula)", "a close-up photo of a blackbird"),
    ("珠颈斑鸠", "Spilopelia chinensis", "a spotted dove (Spilopelia chinensis)", "a close-up photo of a spotted dove"),
    ("戴胜", "Upupa epops", "a Eurasian hoopoe (Upupa epops) with a crest", "a close-up photo of a hoopoe"),
    ("灰椋鸟", "Spodiopsar cineraceus", "a white-cheeked starling (Spodiopsar cineraceus)", "a close-up photo of a starling"),
    ("乌鸦", "Corvus", "a crow (Corvus) on the ground", "a close-up photo of a crow"),
    ("夜鹭", "Nycticorax nycticorax", "a black-crowned night heron (Nycticorax nycticorax) by water", "a close-up photo of a night heron"),
    ("苍鹭", "Ardea cinerea", "a grey heron (Ardea cinerea) standing by water", "a close-up photo of a grey heron"),
    ("小䴙䴘", "Tachybaptus ruficollis", "a little grebe (Tachybaptus ruficollis) on a pond", "a close-up photo of a little grebe"),
    ("池鹭", "Ardeola bacchus", "a Chinese pond heron (Ardeola bacchus)", "a close-up photo of a pond heron"),
    ("岩松鼠", "Sciurotamias davidianus", "a rock squirrel (Sciurotamias davidianus) on a campus", "a close-up photo of a rock squirrel"),
    ("花鼠", "Eutamias sibiricus", "a Siberian chipmunk (Eutamias sibiricus) with stripes", "a close-up photo of a chipmunk"),
    ("黄鼬", "Mustela sibirica", "a yellow weasel (Mustela sibirica)", "a close-up photo of a weasel"),
    ("刺猬", "Erinaceus", "a hedgehog (Erinaceus) on the ground", "a close-up photo of a hedgehog"),
    ("红耳龟", "Trachemys scripta elegans", "a red-eared slider turtle (Trachemys scripta elegans) by a pond", "a close-up photo of a red-eared slider"),
    ("锦鲤", "Koi carp", "koi carp swimming in a pond", "a close-up photo of koi fish"),
    ("菜粉蝶", "Pieris rapae", "a cabbage white butterfly (Pieris rapae)", "a close-up photo of a white butterfly"),
    ("柑橘凤蝶", "Papilio xuthus", "a citrus swallowtail butterfly (Papilio xuthus)", "a close-up photo of a swallowtail butterfly"),
    ("蜻蜓", "Anisoptera", "a dragonfly (Anisoptera) perched on a plant", "a close-up photo of a dragonfly"),
    ("蜜蜂", "Apis", "a honey bee (Apis) on a flower", "a close-up photo of a bee"),
    ("蝉", "Cicada", "a cicada (Cicada) on a tree trunk", "a close-up photo of a cicada"),
    ("螳螂", "Mantis", "a praying mantis (Mantis) on a leaf", "a close-up photo of a praying mantis"),
    ("瓢虫", "Coccinellidae", "a ladybug (Coccinellidae) on a leaf", "a close-up photo of a ladybug"),
]


def normalize(v: np.ndarray) -> np.ndarray:
    v = np.asarray(v, dtype=np.float32)
    return v / np.linalg.norm(v)


def main() -> None:
    tok_path = MODEL_DIR / "tokenizer.json"
    text_path = MODEL_DIR / "onnx" / "text_model_quantized.onnx"
    if not tok_path.exists() or not text_path.exists():
        raise SystemExit(f"missing model files under {MODEL_DIR}")

    tok = Tokenizer.from_file(str(tok_path))
    tok.enable_truncation(max_length=77)
    tok.enable_padding(length=77, pad_id=0, pad_token="!")
    sess = ort.InferenceSession(str(text_path), providers=["CPUExecutionProvider"])

    def embed(prompts: list[str]) -> list[float]:
        enc = tok.encode_batch(prompts)
        ids = np.array([e.ids for e in enc], dtype=np.int64)
        vecs = np.asarray(sess.run(None, {"input_ids": ids})[0], dtype=np.float32)
        avg = np.mean(np.stack([normalize(v) for v in vecs]), axis=0)
        return normalize(avg).tolist()

    categories = []
    for item in CATEGORIES:
        categories.append({
            "key": item["key"],
            "name": item["name"],
            "prompts": item["prompts"],
            "vector": embed(item["prompts"]),
        })

    species = []
    for name, latin, p1, p2 in SPECIES:
        species.append({
            "name": name,
            "latin": latin,
            "prompts": [p1, p2],
            "vector": embed([p1, p2]),
        })

    animal_species = []
    for name, latin, p1, p2 in ANIMALS:
        animal_species.append({
            "name": name,
            "latin": latin,
            "prompts": [p1, p2],
            "vector": embed([p1, p2]),
        })

    data = {
        "version": 2,
        "generated_at": date.today().isoformat(),
        "model": "https://hf-mirror.com/Xenova/mobileclip_s0/resolve/main/onnx/vision_model.onnx",
        "input_size": 256,
        "categories": categories,
        "species": species,
        "animal_species": animal_species,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    print(f"wrote {OUT} ({OUT.stat().st_size // 1024} KB)")
    print(f"categories {len(categories)}, plants {len(species)}, animals {len(animal_species)}")


if __name__ == "__main__":
    main()