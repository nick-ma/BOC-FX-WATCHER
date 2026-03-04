# R-002 测试用例清单（bknd 集成验收）

## 1. 文档信息

- 关联需求：`docs/r-002.md`
- 关联实施计划：`docs/r-002-implementation-plan.md`
- 文档编号：R-002-TC
- 状态：Draft
- 最后更新：2026-03-04

## 2. 测试范围

1. bknd 在 Node + SQLite 场景下可启动并可访问。
2. quotes 数据可管理、可查询。
3. 与 watcher 共存，不影响现有主流程。
4. Guard 启用流程遵循官方安全顺序。

## 3. 测试矩阵

| Test ID | Level | 场景 | 前置条件 | 测试步骤 | 期望结果 | FR IDs | AC IDs | 优先级 | 状态 |
|---|---|---|---|---|---|---|---|---|---|
| TC-R002-001 | Integration | bknd 可启动 | 已安装依赖、存在配置文件 | 执行启动命令（CLI 或 Node serve） | 服务启动成功，可访问管理入口 | FR-BKND-01 | AC-01 | P0 | todo |
| TC-R002-002 | Integration | 配置文件自动识别 | 根目录存在 `bknd.config.*` | 执行 `npx bknd run` | 配置被识别并使用指定连接 | FR-BKND-01 | AC-01 | P0 | todo |
| TC-R002-003 | Integration | SQLite file URL 连通 | 数据库文件可访问 | 启动后读取 quotes 资源 | 查询成功，无连接异常 | FR-BKND-01, FR-BKND-02 | AC-01, AC-02 | P0 | todo |
| TC-R002-004 | Integration | quotes 字段映射正确 | 已准备示例数据 | 在管理端查看 quotes 字段 | 核心字段可见且语义正确 | FR-BKND-02 | AC-02 | P0 | todo |
| TC-R002-005 | Integration | quotes API 分页过滤 | 已有多条 quotes 数据 | 进行分页+过滤查询 | 返回结果满足过滤与分页预期 | FR-BKND-03 | AC-03 | P0 | todo |
| TC-R002-006 | Integration | API 错误响应语义 | 构造非法参数 | 调用查询接口 | 返回 `4xx` 并可定位错误 | FR-BKND-03 | AC-03 | P1 | todo |
| TC-R002-007 | E2E | watcher + bknd 并行 | watcher 正常运行 | 同时进行抓取入库与 bknd 查询 | 双方可用，无明显阻塞/崩溃 | FR-BKND-04 | AC-04 | P0 | todo |
| TC-R002-008 | Security | Guard 启用闭环 | 已按顺序创建角色/用户 | 启用 Guard 后登录管理端 | 可正常登录且未锁死 | FR-BKND-04 | AC-04 | P0 | todo |
| TC-R002-009 | Security | 锁死恢复流程可执行 | 故意制造锁死场景（测试库） | 按 SOP 回退 `auth.guard.enabled` | 可恢复管理端访问 | FR-BKND-04 | AC-04 | P1 | todo |
| TC-R002-010 | Ops | CLI 工具链可执行 | 配置就绪 | 执行 `bknd config/types/sync` | 产物生成成功，命令行为符合预期 | FR-BKND-05 | AC-05 | P1 | todo |
| TC-R002-011 | Ops | 高风险命令约束 | 非生产环境 | 执行 `sync --force`；验证 `--drop` 管控 | 有明确边界与审批策略 | FR-BKND-05 | AC-05 | P2 | todo |

## 4. 覆盖检查

### 4.1 FR 覆盖

- FR-BKND-01 -> TC-R002-001/002/003
- FR-BKND-02 -> TC-R002-003/004
- FR-BKND-03 -> TC-R002-005/006
- FR-BKND-04 -> TC-R002-007/008/009
- FR-BKND-05 -> TC-R002-010/011

### 4.2 AC 覆盖

- AC-01 -> TC-R002-001/002/003
- AC-02 -> TC-R002-003/004
- AC-03 -> TC-R002-005/006
- AC-04 -> TC-R002-007/008/009
- AC-05 -> TC-R002-010/011

## 5. 执行记录模板

- 执行日期：
- 执行人：
- 环境（Node 版本/DB 路径/mode）：
- 结果：PASS/FAIL
- 证据：日志片段 / 命令输出 / 接口响应
- 问题单：
