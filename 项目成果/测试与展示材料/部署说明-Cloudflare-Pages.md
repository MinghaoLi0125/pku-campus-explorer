# Cloudflare Pages 部署说明（当前正式方案）

> 线上地址：<https://pku-explore.pages.dev>
> 架构：Cloudflare Pages（`_worker.js`）+ D1（`kv` 表 + `images` BLOB 表）
> 不需要 R2、不需要信用卡；Pages + D1 免费额度足够课程项目。

---

## 1. 前置

- Node.js + npm（或直接用 `npx`）。
- Cloudflare 账号。
- 项目根目录：` homework_final/项目成果/`。
- Deno 2（构建 `dist/_worker.js`）。

---

## 2. 构建

```bash
cd 项目成果
deno task build
```

产物：

```text
dist/
├── _worker.js        # deno bundle 出的 Worker（API + 图片路由）
├── index.html / upload.html / ...
├── style.css / app.js / upload.js / ...
├── vendor/leaflet/...
├── vendor/exifr/...
└── seed/pois.json
```

---

## 3. 创建 D1

```bash
npx wrangler@3 d1 create pku-explore
```

把输出的 `database_id` 填入 `wrangler.jsonc`：

```jsonc
"d1_databases": [
  {
    "binding": "DB",
    "database_name": "pku-explore",
    "database_id": "<你的 database_id>"
  }
]
```

表结构由 Worker 首次请求自动创建：

- `kv(k TEXT PRIMARY KEY, v TEXT NOT NULL)`
- `images(id, kind, mime, bytes BLOB, ..., PRIMARY KEY(id, kind))`

---

## 4. 部署 Pages

> Wrangler 4 的 `pages project create` 已被 Cloudflare 改走 Workers 部署路径，
> 会报 “missing worker entrypoint or assets directory”；这里用 Wrangler 3 的 Pages 命令。

```bash
npx wrangler@3 pages deploy dist \
  --project-name pku-explore \
  --branch main \
  --no-bundle \
  --commit-dirty=true
```

首次会创建 Pages 项目，地址为 `https://pku-explore.pages.dev`。

---

## 5. 绑定 D1 和密钥

在 Cloudflare Dashboard：

- Workers & Pages → `pku-explore` → Settings → Bindings → Add → D1 database
  - Variable name：`DB`
  - Database：`pku-explore`
- Settings → Variables and Secrets：
  - `APP_SECRET`：随机长字符串（secret）
  - `ADMIN_TOKEN`：管理密钥（secret）
- 保存后重新部署一次，让绑定/密钥生效：

```bash
npx wrangler@3 pages deploy dist --project-name pku-explore --branch main --no-bundle
```

> 也可以用 Cloudflare API：
> `PATCH /accounts/{account_id}/pages/projects/{project_name}`，
> 在 `deployment_configs.production` 里设置 `d1_databases` 和 `env_vars`。

---

## 6. 验收

```bash
BASE=https://pku-explore.pages.dev
curl $BASE/api/health
curl $BASE/api/stats
curl -I $BASE/
curl -I $BASE/style.css
```

浏览器检查：

- 首页地图、四类筛选、marker/面板层级正常；
- `/upload` 有“拍照 / 从相册选择”；
- 相册带 GPS 照片出现“使用照片中的位置”；
- 上传后立即上图，统计/排行榜更新；
- `/admin` 输入 `ADMIN_TOKEN` 可隐藏/删除。

---

## 7. 常见问题

### 页面 500 / `env.DB` undefined

D1 没有绑定到 `DB`，或绑定后没有重新部署。

### `/img` 或 `/thumb` 返回 HTML

Worker 的静态资源分支拦截了图片路径；确认 `worker.ts` 中静态分支排除了
`/img/` 和 `/thumb/`，并重新 `deno task build` + 部署。

### 上传返回 429

触发限流：每人每天 30 次、每 IP 每分钟 20 次。

### 上传返回“照片太大了”

客户端压缩后仍超过 1.2MB；换一张图，或调低压缩参数。

### `pages.dev` 在个别网络打不开

先换网络/手机热点验证；如持续不稳定，可在 Cloudflare 绑定自定义域名。

### 数据会不会丢

D1 是持久化数据库；Pages 免费版磁盘不用于业务数据。定期可用
`wrangler d1 export pku-explore --remote` 备份。