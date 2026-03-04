# R-002 实施任务分解（bknd 集成）

## 1. 文档信息

- 关联需求：`docs/r-002.md`
- 文档编号：R-002-IMP
- 状态：Draft
- 最后更新：2026-03-04

## 2. 方案结论（基于官方文档）

### 2.1 推荐接入路径

对 `boc-fx-watcher` 推荐采用：

1. **Node Runtime 集成**（`bknd/adapter/node`）或 sidecar CLI 运行。
2. **优先 Code 模式**管理配置（版本可控），避免仅 UI 配置导致漂移。
3. **SQLite 连接使用 file URL**，并考虑 WAL 模式减轻并发锁竞争。

### 2.2 关键依据

- Node 适配器 `serve` 可同时服务 API 与 Admin 静态资源。  
  https://docs.bknd.io/integration/node/
- 支持 `bknd.config.*` 统一配置连接、hooks、plugins。  
  https://docs.bknd.io/extending/config/
- `db/code/hybrid` 三种模式，Code 模式每次启动应用配置。  
  https://docs.bknd.io/usage/setup/
- CLI 支持 `run/types/config/sync`，`sync --force` 才应用 schema mutation。  
  https://docs.bknd.io/usage/cli/
- 数据连接可用 SQLite file URL，Node 可通过 `nodeSqlite(...onCreateConnection...)` 配置 WAL。  
  https://docs.bknd.io/usage/database/

## 3. 实施策略

## M1：最小可运行集成

### T1 依赖与运行入口

- 目标：引入 `bknd` 并提供独立启动入口（不影响 watcher 入口）。
- 产出：
  - 新增 bknd 启动脚本（如 `npm run bknd:dev`）
  - 运行端口与 watcher 分离
- 验收点：服务可启动并访问管理端首页

### T2 配置文件落地（`bknd.config.ts`）

- 目标：建立统一配置源。
- 产出：
  - `connection` 指向 SQLite 文件（file URL）
  - mode、plugins、必要 hooks 结构
- 验收点：CLI 自动识别配置文件并能 `run`

> 备注：在 CommonJS 工程中优先使用 `bknd.config.cjs`，避免 ESM/CJS 加载冲突。

### T3 SQLite 并发基线

- 目标：降低 watcher 与 bknd 并行访问冲突概率。
- 产出：
  - Node sqlite 连接下 WAL 配置（按官方 onCreateConnection）
  - 压测/并发读写观察记录
- 验收点：并行运行 30min 无明显锁死

## M2：Quotes 数据模型与 API 打通

### T4 quotes 资源定义与字段映射

- 目标：将 `fx_quotes` 核心字段映射为 bknd 可管理实体。
- 产出：
  - 字段映射表（含命名差异）
  - 只读查询能力优先
- 验收点：可在管理端查看并过滤 quotes 数据

### T5 RESTful 查询能力验证

- 目标：验证 bknd 对 quotes 的读取 API 可用于外部调用。
- 产出：
  - 查询、分页、过滤的示例请求
  - 典型错误码示例
- 验收点：满足 R-002 的 AC-02/AC-03

### T6 与现有 API 共存策略

- 目标：确保 `/api/quotes` 与 bknd API 共存，不相互破坏。
- 产出：
  - 路由/端口隔离方案
  - fallback 策略（必要时切回现有 API）
- 验收点：现有 API 行为回归通过

## M3：安全与运维落地

### T7 管理端最小安全闭环

- 目标：按官方 checklist 启用 Guard，避免锁死。
- 产出：
  - 角色、用户、授权、Guard 启用顺序文档
  - 锁死恢复 SOP（`__bknd` 配置回退）
- 验收点：Guard 启用后仍可管理员登录

### T8 工具链与可追踪性

- 目标：把配置/类型/同步流程纳入开发规范。
- 产出：
  - `bknd config --out`、`bknd types`、`bknd sync --force` 操作手册
  - 高风险命令权限约束（`--drop`）
- 验收点：新环境可按文档复现

## 4. 需求追踪矩阵（R-002）

| 需求项 | 对应任务 |
|---|---|
| FR-BKND-01 | T1, T2 |
| FR-BKND-02 | T4 |
| FR-BKND-03 | T5 |
| FR-BKND-04 | T6, T7 |
| FR-BKND-05 | T8 |
| AC-01 | T1, T2 |
| AC-02 | T4 |
| AC-03 | T5 |
| AC-04 | T6, T7 |
| AC-05 | T8 |

## 5. 关键风险与对策

1. **Beta 稳定性风险**：锁版本、先在 staging 验证。  
   参考：https://docs.bknd.io/start/
2. **SQLite 锁竞争**：WAL + 限流 + 查询分页上限。  
   参考：https://docs.bknd.io/usage/database/
3. **Guard 锁死风险**：严格执行官方启用顺序，保留恢复脚本。  
   参考：https://docs.bknd.io/modules/auth/

## 6. 完成定义（DoD）

1. R-002 FR/AC 均有对应实现任务与结果记录。
2. bknd 与 watcher 可并行运行且回归通过。
3. 文档完整（配置、启动、安全、排障、回滚）。
4. 关键命令可在干净环境复现。
