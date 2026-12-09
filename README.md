# 燕园探索（PKU Campus Explorer）

一张由同学共同补充的北大校园细粒度地图，覆盖四类内容：

1. **文物 / 历史建筑**：石雕、石碑、雕像、老建筑、园林遗址。
2. **古树 / 名木 / 花卉**：有编号/铭牌/树龄信息的树，以及值得记录的花卉。
3. **动物**：校园里观察到的鸟类、松鼠、昆虫等，记录物种、数量和行为。
4. **生活便利**：自习点、图书馆、食堂、打印、饮水、超市、体育馆等。

拍照上传 → 浏览器压缩 → 地图定位 → 立即公开；贡献进入排行榜与统计。
浏览器端 AI 可识别校园常见植物/动物物种；古树可扫铭牌二维码；动物点位可上传短视频。
另有燕园资料库：83 条（文物档案 + 未名湖区景点介绍 + 讲解词），可搜索、可关联地图点位。

**在线地址：<https://pku-explore.pages.dev>**

**快速入口**：地图 `/` · 资料库 `/archive` · 上传 `/upload` · 验证材料 [`测试与展示材料/验证说明.md`](项目成果/测试与展示材料/验证说明.md)

> 当前进度：**M1–M3 已完成**（地图/卫星图、四类、上传/视频、资料库/关键词匹配、植物/动物 AI、铭牌 OCR、统计/排行、管理清理）。
> 设计文档：[`过程记录/设计文档.md`](过程记录/设计文档.md)
> 实验记录：[`过程记录/实验记录.md`](过程记录/实验记录.md)

---

## 1. 现在能做什么

- **地图浏览**：Leaflet + OpenStreetMap / Esri 卫星图切换，25 个种子点位；四类筛选、搜索、点位详情、照片画廊。
- **上传**：
  - 拍照 / 从相册选择两种入口；
  - 浏览器端压缩、生成缩略图、剥离 EXIF；
  - 相册照片若带 GPS，可选择“使用照片中的位置”，否则手动在地图点选；
  - 提交后立即上图，支持给已有点位补充照片；
  - **动物**点位可上传 ≤5MB 的短视频（D1 分块存储）。
- **AI 物种识别**：上传页按类别运行 MobileCLIP S0：
  - 古树/花卉：给出 5 个常见校园植物物种建议；
  - 动物：给出 5 个常见校园动物物种建议（鸟类、松鼠、昆虫等）；
  - 其他类别不显示 AI（“识别类别”没有实际价值，已移除）；
  - 模型在浏览器本地运行，首次下载约 45MB 视觉模型并缓存。
- **古树铭牌二维码**：
  - 古树上时可上传铭牌照片；
  - 铭牌支持“拍照 / 从相册选择”；浏览器用 ZXing 自动解码；校园域名链接会自动读取页面标题/描述；
  - 铭牌照片作为第二张图保存，二维码内容/标题/描述写入点位元数据；
  - 浏览器端 PaddleOCR v5 自动识别铭牌文字，自动填入编号、树种、年代/树龄、级别；
  - 给已有古树补铭牌时，可以不选新主照片。
- **燕园资料库**：`/archive`，83 条资料（文物档案 + 未名湖区景点介绍 + 讲解词）、31 张封面图；可搜索、阅读全文、关联地图点位。
- **资料库关键词匹配**：点位名称/简介/标签命中资料库标题时，详情页和地图侧栏会显示“资料库相关条目”跳转。
- **铭牌 OCR**：PaddleOCR v5 mobile 在浏览器本地运行，首次下载约 21MB 模型；识别后自动填入编号/物种/年代，并展示 OCR 原文。
- **类别特色入口**：
  - 文物详情 → 中文维基百科搜索；
  - 生活便利详情 → 北大树洞搜索（自动复制点位名，粘贴即可搜索）；
  - 动物详情 → 短视频播放。
- **身份**：随机 uid + HMAC 签名 cookie，只需昵称，无需注册。
- **统计 / 排行榜**：点位、照片、贡献者；四类分别计数；徽章。
- **管理**：按 `ADMIN_TOKEN` 事后隐藏/删除；没有审核队列（上传即公开）。
- **防滥用**：每人每天 30 次上传、每 IP 每分钟 20 次；图片 MIME/大小/文件头校验；管理员清理。

## 2. 技术架构

```text
浏览器（Leaflet + 原生 JS）
  ├─ 图片压缩 / 缩略图 / EXIF GPS 读取（exifr）
  ├─ 二维码 ZXing + 铭牌 OCR PaddleOCR v5（浏览器本地）
  └─ fetch / multipart
        │
Cloudflare Pages（_worker.js，Deno/TypeScript 同源代码打包）
  ├─ 静态资源（HTML/CSS/JS/Leaflet/exifr/ORT/ZXing/PaddleOCR/资料库图片）
  ├─ API：点位 / 上传 / 图片 / 视频 / 昵称 / 排行 / 统计 / 管理
  ├─ 浏览器 AI：ORT Web + MobileCLIP S0 视觉编码器 + 预计算物种向量
  ├─ 浏览器 OCR：PaddleOCR v5 mobile（det + rec）+ 编辑距离后处理
  ├─ D1：kv 表 + images 表 + video_meta/video_chunks 表
  └─ 签名 cookie + 限流 + 文件校验
        │
D1（免费 5GB）
```

- 本地开发另有一个 **Deno** 入口（`main.ts`）：Deno KV + 文件图片存储，方便不依赖 Cloudflare 跑通。
- 业务逻辑在 `lib/` 中共享：`geo`、`auth`、`kv`、`upload`、`image-store`、`rate`。
- 云端图片存 D1 BLOB（压缩后约 100–300KB），视频按 512KB 分块存 D1；不依赖 R2、不需要信用卡。
- AI 文本向量离线预计算（`static/data/ai.json`），浏览器只下载 45MB 未量化视觉编码器；
  量化视觉模型会导致图文向量对齐异常，因此没有使用。
- 铭牌 OCR 模型（PP-OCRv5 mobile det 4.8MB + rec 16.5MB + 字典）从 hf-mirror 加载并缓存；
  真实铭牌测试可读出编号/科属/学名/年代/级别。
- 资料库文字/图片从用户提供的《燕园文物》、未名湖区景点介绍、讲解词提取，放在 `static/data/archive.json` 与 `static/archive/img/`。

## 3. 本地运行（Deno 版）

需要 Deno 2：

```bash
cd 项目成果
deno task dev
# 打开 http://localhost:8000
```

- 本地 KV：`项目成果/.data/kv.sqlite`
- 本地图片：`项目成果/.data/images/`
- 本地视频：`项目成果/.data/videos/`
- 删除 `.data/` 即可重置种子数据。

### 环境变量（Deno 本地）

| 变量 | 作用 | 默认 |
|---|---|---|
| `PORT` | 本地端口 | `8000` |
| `APP_SECRET` | cookie HMAC 密钥 | 开发默认值，**部署时必须改** |
| `ADMIN_TOKEN` | 管理密钥；为空则关闭管理接口 | 空 |
| `BASE_PATH` | 反向代理子路径（SCOW 预览用） | 空（根路径） |
| `KV_PATH` | 本地 KV 文件路径 | `./.data/kv.sqlite` |

## 4. 本地运行（Cloudflare Pages 同构版）

```bash
cd 项目成果
deno task build                 # 生成 dist/（静态资源 + _worker.js）
npm install -g wrangler         # 或 npx wrangler
wrangler pages dev dist --port 8788
```

`wrangler.jsonc` 已配置 D1 绑定 `DB`；本地会使用 `.wrangler/state` 下的模拟 D1。
工具脚本（可选，仅重新生成资料库/向量时需要）：

```bash
pip install -r tools/requirements.txt
```
本地密钥放在 `.dev.vars`（不要提交）：

```bash
cp .dev.vars.example .dev.vars
# 修改其中的 APP_SECRET / ADMIN_TOKEN
```

## 5. 部署到 Cloudflare Pages（正式）

当前线上项目：`pku-explore` → <https://pku-explore.pages.dev>

```bash
cd 项目成果
deno task build
wrangler pages deploy dist --project-name pku-explore --branch main --no-bundle
```

需要在 Cloudflare 项目中配置：

- **D1 绑定**：变量名 `DB`，数据库 `pku-explore`；
- **环境变量/密钥**：`APP_SECRET`、`ADMIN_TOKEN`；
- `wrangler.jsonc` 里保存 D1 的 `database_id`。

部署后验证：

```bash
curl https://pku-explore.pages.dev/api/health
curl https://pku-explore.pages.dev/api/stats
```

> 说明：最初计划用 Deno Deploy，但官方已停止接受新组织，所以迁移到 Cloudflare Pages + D1。
> `*.pages.dev` 在 DNS 上可正常解析；如个别网络访问不稳定，可绑定自定义域名。

## 6. 测试

```bash
cd 项目成果
deno test --allow-read --allow-write
```

当前 **27 项测试**覆盖：

- Haversine 距离、geohash、余弦相似度；
- cookie 签名/篡改；
- 种子导入幂等、昵称、隐藏/删除、排行榜计数；
- 上传：新点位、补充照片、类别/坐标/大小校验、限流、删除时清理图片；
- 动物视频：MP4 入库/读取、类型与大小校验、删除时清理视频；
- 古树铭牌：铭牌图片入库、二维码元数据、二维码域名白名单/解析。

另外已在本地 Cloudflare Pages 模拟环境和线上真实环境各跑通一次完整上传/图片/视频/删除链路；
二维码解析已在本地对 `https://www.pku.edu.cn/` 实测返回“北京大学”。

更完整的真实浏览器验收、真实使用数据、修改前后对比、截图索引和已知失败案例：
[`项目成果/测试与展示材料/验证说明.md`](项目成果/测试与展示材料/验证说明.md)。

## 7. 目录

```text
homework_final/
├── README.md
├── 项目成果/
│   ├── main.ts                 # Deno 本地入口
│   ├── worker.ts               # Cloudflare Pages 入口
│   ├── lib/
│   │   ├── types.ts            # 四类点位类型
│   │   ├── geo.ts              # 距离 / geohash / 余弦
│   │   ├── auth.ts             # uid / 签名 cookie / IP
│   │   ├── kv.ts               # 点位/用户/统计/排行榜
│   │   ├── kvstore.ts          # KV 抽象
│   │   ├── kv-deno.ts          # Deno KV 适配
│   │   ├── kv-d1.ts            # D1 KV 适配
│   │   ├── image-store.ts      # 图片存储抽象
│   │   ├── image-store-file.ts # 本地文件存储
│   │   ├── image-store-d1.ts   # D1 BLOB 存储
│   │   ├── video-store.ts      # 视频存储抽象
│   │   ├── video-store-file.ts # 本地视频
│   │   ├── video-store-d1.ts   # D1 分块视频
│   │   ├── qr.ts               # 二维码链接白名单/标题提取
│   │   ├── upload.ts           # 上传校验/入库
│   │   └── rate.ts             # 限流
│   ├── static/
│   │   ├── archive.html/js     # 燕园资料库
│   │   ├── data/archive.json   # 83 条资料
│   │   ├── data/ai.json        # 预计算植物/动物物种向量
│   │   ├── archive/img/        # 31 张资料库封面
│   │   ├── ocr.js              # 铭牌 PaddleOCR
│   │   ├── vendor/ort/         # ORT Web + WASM
│   │   ├── vendor/zxing/       # 二维码解码
│   │   └── vendor/paddleocr/   # PaddleOCR 运行时
│   ├── tools/                  # 资料库/向量提取脚本 + requirements.txt
│   ├── seed/pois.json          # 25 个种子点位
│   ├── tests/                  # 27 项测试
│   ├── wrangler.jsonc          # Cloudflare Pages/D1 配置
│   ├── deno.json               # dev/test/build 任务
│   └── 测试与展示材料/
│       ├── 验证说明.md
│       └── screenshots/
└── 过程记录/
    ├── 设计文档.md
    ├── 实验记录.md
    └── AI原始对话记录.md       # 已导出用户/助手文字原文（路径已脱敏）
```

## 8. 数据来源、隐私与限制

- 种子坐标来自 OpenStreetMap / Photon，页面标注是否已核实；3 个点位待进一步核实。
- 古树/动物/花卉暂不提供种子点位，避免编造坐标和编号，等用户上传补充。
- 相册照片的 GPS 只在浏览器内读取；只有用户勾选时，坐标才写入点位；上传图片会重新编码、剥离 EXIF。
- 没有审核队列：上传即公开；靠限流、校验、管理员清理控制质量。
- 没有密码：昵称可重名，清 cookie 会被视为新用户，排行榜可被刷。
- D1 单行上限约 1MB；服务端限制图片 ≤1.2MB，客户端通常压缩到 100–300KB。
- 动物短视频限制 ≤5MB，按 512KB 分块存 D1；不支持转码/长视频/拖拽进度条。
- AI 首次加载约 45MB 视觉模型（hf-mirror）+ 11MB ORT WASM；模型缓存在浏览器，之后不再下载。
- 铭牌 OCR 首次加载约 21MB（PP-OCRv5 mobile det+rec）；OCR 约 4 秒/张（测试机），也缓存在浏览器。
- 卫星图为 Esri World Imagery，无需 key；如个别网络访问慢可切回 OSM。
- AI 只给物种建议，不保证准确；植物/动物各覆盖约 30 种校园常见物种。
- 铭牌二维码自动读取支持 `pku.edu.cn`、`bjyl.gov.cn` 及其子域名；其他链接仍会显示，但需要手动打开。
- 用户点位关键词匹配基于资料库标题/别名，可能在短标题上产生误匹配；详情页会展示所有候选。
- 北京古树铭牌二维码指向的页面在 HTTP 8080 端口且是 JS 单页应用，Cloudflare Worker 无法抓取，因此只展示链接、不自动提取信息。
- 资料库文字/图片来自用户提供的《燕园文物》、未名湖区景点介绍、讲解词，仅用于课程展示；版权归原作者/拍摄者。
- 维基百科、北大树洞为外部链接，可能需要相应网络/校内登录条件。
- 树洞前端只接受数字 `conditionVal`（搜索历史 ID），不读取 URL 关键词；因此“树洞搜索”会打开搜索页并自动复制点位名，粘贴后搜索。
- 这是课程项目原型，不是学校官方产品。

## 9. AI 使用与过程记录

- AI 参与了：选题讨论、架构比较、Deno/Cloudflare 迁移、代码实现、测试设计、部署排错、OCR/AI 选型。
- 自己的关键判断：放弃 PKU 门户 SSO、放弃审核队列、选择免费持久化托管、图片/视频用 D1 而非 R2、
  四类划分（文物 / 古树花卉 / 动物 / 生活便利）、资料库与地图点位解耦（不伪造坐标）、
  AI 用预计算文本向量 + 未量化视觉编码器（量化视觉模型对齐异常）；
  AI 只做植物/动物物种建议（类别建议无实际价值，已移除）；
  铭牌二维码用 ZXing 本地解码 + 校园域名白名单解析；
  真实铭牌测试发现 jsQR 解码失败、ZXing 成功；
  铭牌文字用 PaddleOCR v5 mobile，浏览器实测读出编号/桧柏/清朝约310年。
- 原始 AI 对话已导出到 `过程记录/AI原始对话记录.md`（用户/助手文字原文，省略工具调用/推理/后台日志；个人主目录路径已脱敏）。
- 源资料 `燕园文物.zip`、两份 docx 体积较大且涉及原始资料版权，未重复放入提交包；
  最终使用的资料已生成在 `static/data/archive.json` 与 `static/archive/img/`，提取流程见 `tools/build_archive.py`。