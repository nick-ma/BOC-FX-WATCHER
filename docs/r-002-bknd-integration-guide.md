# R-002 bknd 集成指南（Node + SQLite）

## 1. 目标

为 `boc-fx-watcher` 提供一份基于官方文档的可执行集成指引，用于：

1. 启动 bknd 服务
2. 配置 SQLite 连接
3. 选择合适运行模式（db/code/hybrid）
4. 建立最小安全与运维流程

## 2. 官方依据摘要

1. Node 适配器可 `serve()` 并服务 Admin 静态资源。  
   https://docs.bknd.io/integration/node/
2. 数据库连接可在 `bknd.config.*` 中声明，SQLite 支持 `file:` URL。  
   https://docs.bknd.io/usage/database/  
   https://docs.bknd.io/extending/config/
3. 模式有 `UI-only(db) / code / hybrid`。  
   https://docs.bknd.io/usage/setup/
4. CLI 提供 `run/config/types/sync`。  
   https://docs.bknd.io/usage/cli/
5. Guard 开启前必须先建管理员，否则可能锁死。  
   https://docs.bknd.io/modules/auth/

## 3. 推荐集成拓扑

## 方案 A（推荐起步）：bknd sidecar 进程

- watcher 继续原主进程。
- bknd 作为独立进程运行（不同端口）。
- 优点：隔离故障域、回滚简单。

## 方案 B：同进程嵌入

- 在 Node 服务中使用 `bknd/adapter/node` 启动。
- 优点：部署单体化。
- 风险：运行时耦合更高，故障边界更窄。

## 4. 最小可运行步骤（sidecar 方式）

### 4.1 安装

```bash
npm install bknd
```

### 4.2 配置 `bknd.config.cjs`

> 放在项目根目录，CLI 自动识别。  
> 依据：https://docs.bknd.io/extending/config/

示例（请替换数据库路径）：

```js
const { nodeSqlite } = require("bknd/adapter/node");

module.exports = {
  connection: nodeSqlite({
    url: "file:./data/quotes.sqlite",
    onCreateConnection: (db) => {
      db.exec("PRAGMA journal_mode = WAL;");
    },
  }),
  options: {
    mode: "code",
  },
};
```

### 4.3 启动

```bash
npx bknd run --port 1337
```

## 5. 模式选择建议

### 5.1 db（UI-only）

- 适合快速验证。
- 注意：初始配置在数据库非空时不会自动重放。

### 5.2 code（推荐生产）

- 配置可版本化。
- 结合 `bknd sync --force` 管理 schema 变更。

### 5.3 hybrid

- 开发期 UI 调整，生产期 code 固化。

## 6. 与 watcher 共存建议

1. **端口隔离**：bknd 与 watcher API 不同端口。
2. **读优先**：先开放读取能力，写能力后置。
3. **SQLite 并发控制**：
   - 使用 WAL（若采用 nodeSqlite onCreateConnection）
   - 查询分页上限控制
4. **保留现有 `/api/quotes` fallback**，避免一刀切。

## 7. 安全上线基线

1. 先创建 admin 角色与用户，再启用 Guard。
2. 不在仓库存放密钥/口令。
3. 管理端写操作默认仅测试环境开放。

## 8. 运维命令手册（最小）

```bash
# 运行
npx bknd run

# 导出配置
npx bknd config --out appconfig.json

# 生成类型
npx bknd types

# 同步（高风险，谨慎）
npx bknd sync --force
```

> `sync --drop` 为破坏性操作，仅允许受控环境。

## 9. 已知注意事项

1. bknd 官方当前标记为 beta，生产使用需额外谨慎。
2. 官方 Data/Auth 页面部分章节仍为“work in progress”，应以可验证功能为准做分阶段接入。

### 9.1 常见错误：Invalid select field(s)

错误示例：

`InvalidSearchParamsException: Invalid select field(s) ... _context.entity='fx_quotes'`

含义：

- 当前请求的实体是 `fx_quotes`，但请求参数 `select` 里混入了其他实体字段（常见为 `fx_notifications` 字段）。

常见触发场景：

1. 浏览器地址栏残留了旧的 `select` 查询参数。
2. 管理端缓存了上一实体的列表视图状态（列选择/筛选状态）。

处理步骤（按顺序）：

1. 直接打开干净路径（不要带 query 参数）：`/data/entity/fx_quotes`
2. 在列表页执行“重置列/重置视图”（如有该按钮）
3. 强制刷新页面（`Ctrl/Cmd + Shift + R`）
4. 若仍复现，清理该站点浏览器缓存（localStorage/sessionStorage）后重新登录

校验标准：

- `fx_quotes` 查询仅包含以下字段：
  - `id`
  - `currency_name`
  - `spot_buy`
  - `cash_buy`
  - `spot_sell`
  - `cash_sell`
  - `boc_conversion_price`
  - `publish_date`
  - `publish_time`
  - `fetched_at`

## 10. `fx_quotes` 默认视图操作说明（常用筛选）

本节用于指导运维/分析同学在 bknd Admin UI 中快速建立 `fx_quotes` 常用工作视图。

### 10.1 进入实体列表

1. 打开 bknd Admin UI。
2. 进入 `Data` -> `Entities`。
3. 选择 `fx_quotes`。

### 10.2 建议默认展示列

将以下字段固定在表格列中（按建议顺序）：

1. `currency_name`
2. `spot_sell`
3. `publish_date`
4. `publish_time`
5. `fetched_at`

> 目的：先看“币种 + 报价 + 发布时间”，`fetched_at` 用于定位抓取延迟。

### 10.3 常用筛选模板

## 模板 A：按币种（currency_name）

- 场景：只看某个币种（如英镑）。
- 条件：
  - `currency_name = 英镑`

## 模板 B：按日期（publish_date）

- 场景：查看某一天或某区间的数据。
- 条件示例：
  - 单日：`publish_date = 2026-03-04`
  - 区间：`publish_date >= 2026-03-01` 且 `publish_date <= 2026-03-04`

## 模板 C：按时间（publish_time）

- 场景：查看某时段报价（例如上午盘）。
- 条件示例：
  - `publish_time >= 09:00:00` 且 `publish_time <= 12:00:00`

## 模板 D：组合筛选（推荐默认工作视图）

- 场景：日常排查最常用。
- 条件：
  - `currency_name = 英镑`
  - `publish_date = 2026-03-04`
  - `publish_time >= 09:00:00` 且 `publish_time <= 18:00:00`

### 10.4 建议排序

建议设置为：

1. `publish_date` 降序
2. `publish_time` 降序

> 与系统 API 查询排序保持一致，便于交叉核对。

### 10.5 建议分页

- `pageSize` 建议 50~200。
- 数据量较大时优先缩小日期范围再分页，减少 UI 查询压力。

### 10.6 排查对照清单（UI 与 API）

当你怀疑数据异常时，建议同时对照：

1. bknd `fx_quotes` 列表筛选结果。
2. 系统 `GET /api/quotes` 同条件结果。

若不一致，优先检查：

1. 筛选条件是否完全一致（特别是时间格式）。
2. 时区与日期边界是否一致。
3. 是否命中过滤范围外分页。
