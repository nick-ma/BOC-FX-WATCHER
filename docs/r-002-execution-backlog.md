# R-002 执行优先级与开工清单（Execution Backlog）

## 1. 目标

将 `R-002` 转换为“可直接开工”的任务队列，明确：

1. 先做什么（P0）
2. 后做什么（P1/P2）
3. 每项改哪些文件
4. 每项完成后如何验收

## 2. 执行原则

1. **先可运行、后可管理、再可扩展**。
2. **先读能力、后写能力**（降低数据风险）。
3. **先 sidecar，再考虑同进程嵌入**（降低耦合）。
4. 每项任务都必须有“完成定义（DoD）”。

## 3. P0（本周必须完成）

## P0-1：bknd 基础可运行（sidecar）

- 目标：本地可独立启动 bknd，和 watcher 共存。
- 预估：0.5~1 天
- 文件改动：
  - `package.json`（新增脚本）
  - `bknd.config.cjs`（新增）
  - `.env.example`（新增 bknd 相关变量）
- 建议脚本：
  - `bknd:dev`
  - `bknd:run`
- DoD：
  - `npm run bknd:dev` 可启动
  - 可访问 bknd 管理界面/API
  - watcher 原功能不受影响

## P0-2：SQLite 连接与并发基线

- 目标：连接到项目 SQLite，并降低并发锁风险。
- 预估：0.5 天
- 文件改动：
  - `bknd.config.cjs`（连接 URL、mode）
  - `README.md`（并发建议/WAL说明）
- DoD：
  - 连接指向有效 `file:` 路径
  - watcher + bknd 并行运行 30 分钟无致命锁冲突

## P0-3：quotes 只读管理与查询打通

- 目标：bknd 中可读 `quotes`，并支持分页过滤查询。
- 预估：1~2 天
- 文件改动：
  - `bknd.config.cjs`（实体/配置）
  - `docs/r-002-bknd-integration-guide.md`（字段映射）
- DoD：
  - 管理端可查看 quotes
  - API 查询满足分页/过滤
  - 对应 `AC-02/AC-03` 通过

## P0-4：安全最小闭环（Guard）

- 目标：按官方顺序启用 Guard，避免锁死。
- 预估：0.5 天
- 文件改动：
  - `docs/r-002-bknd-integration-guide.md`（操作 SOP）
  - `docs/r-002-test-cases.md`（安全测试记录）
- DoD：
  - 管理员角色/用户创建后启用 Guard
  - 可登录管理端
  - 锁死恢复流程可演练

## 4. P1（下一阶段）

## P1-1：配置固化（code/hybrid）

- 目标：从临时/手工配置升级为可版本控制配置。
- 文件改动：
  - `bknd.config.cjs`
  - `docs/r-002.md`、`docs/r-002-implementation-plan.md`
- DoD：
  - 明确 mode 选择与环境切换策略
  - 团队可复现同一配置

## P1-2：CLI 工具链接入

- 目标：纳入 `config/types/sync` 标准流程。
- 文件改动：
  - `package.json`（工具脚本）
  - `README.md`（命令说明）
- DoD：
  - 命令可执行并产出预期文件
  - 高风险命令有边界说明

## P1-3：回归与压测脚本

- 目标：可重复验证共存稳定性。
- 文件改动：
  - `scripts/`（若新增）
  - `docs/r-002-test-cases.md`（执行记录）
- DoD：
  - 至少一套可重复执行的并行场景测试

## 5. P2（优化项）

1. 同进程嵌入方案评估与 PoC。
2. 针对查询热点增加索引/限流策略。
3. 完整 CI 接入（自动化验收）。

## 6. 文件级改动模板（开工即用）

每个任务按以下模板提交：

- 变更文件：
- 变更目的：
- 核心风险：
- 回滚方法：
- 验证命令：
- 验证结果：

## 7. 建议开工顺序（严格按序）

1. P0-1
2. P0-2
3. P0-3
4. P0-4
5. P1-1
6. P1-2
7. P1-3

## 8. 首批命令清单（草案）

```bash
# 安装依赖
npm install bknd

# 启动 watcher（已有）
npm run dev

# 启动 bknd（待在 package.json 增加脚本后）
npm run bknd:dev

# bknd CLI（按需）
npx bknd run --port 1337
npx bknd config --out appconfig.json
npx bknd types
npx bknd sync --force
```

> 注意：`sync --drop` 仅在受控测试环境执行。
