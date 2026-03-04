# R-001 测试用例清单（Test Case Matrix）

## 1. 文档信息

- 关联需求：`docs/r-001.md`
- 关联实施计划：`docs/r-001-implementation-plan.md`
- 文档编号：R-001-TC
- 状态：Draft
- 最后更新：2026-03-04

## 2. 测试范围与策略

1. 以验收标准 AC-01~AC-05 为主线，覆盖对应 FR。
2. 当前仓库未配置自动化测试框架，先提供“可执行手工/脚本化测试清单”。
3. 测试分层：
   - 配置/规则判定验证（偏单元思路）
   - API 入参与查询行为验证（偏集成思路）
   - 主流程回归验证（端到端思路）

## 3. 测试用例矩阵

| Test ID | Level | 场景 | 前置条件/数据 | 测试步骤 | 期望结果 | FR IDs | AC IDs | 自动化状态 | 优先级 | 状态 |
|---|---|---|---|---|---|---|---|---|---|---|
| TC-ALERT-001 | Integration | Today 规则关闭不触发 | `ALERT_RULE_TODAY_ENABLED=false`，构造可突破样本 | 启动服务并执行一轮判定 | 不产生该规则告警记录 | FR-ALERT-01, FR-ALERT-04 | AC-01 | manual | P0 | todo |
| TC-ALERT-002 | Integration | Today 规则开启并触发 | `ALERT_RULE_TODAY_ENABLED=true`，`DELTA_MIN=0`，构造突破样本 | 执行判定 | 写入 `fx_notifications`，含对应币种与时点 | FR-ALERT-01 | AC-01 | manual | P0 | todo |
| TC-ALERT-003 | Integration | 3D 规则阈值生效 | `ALERT_RULE_3D_ENABLED=true`，设置 `ALERT_RULE_3D_DELTA_MIN` | 构造“突破但差值不足”样本，再构造“达到阈值”样本 | 前者不触发，后者触发 | FR-ALERT-02 | AC-02 | manual | P0 | todo |
| TC-ALERT-004 | Integration | 7D/30D 规则独立触发 | 开启 7D、关闭 30D（或反向） | 使用同一行情样本分别验证 | 开启窗口按规则触发，关闭窗口不触发 | FR-ALERT-02, FR-ALERT-04 | AC-02 | manual | P0 | todo |
| TC-ALERT-005 | Integration | 固定上下限触发 | `ALERT_RULE_FIXED_BAND_ENABLED=true`，配置上下限 | 分别构造低于下限、高于上限、区间内样本 | 低于/高于触发，区间内不触发 | FR-ALERT-03 | AC-03 | manual | P0 | todo |
| TC-ALERT-006 | Integration | 配置非法安全降级 | 配置非法值（如上下限反转、非数字） | 启动服务观察日志并执行轮询 | 对应规则禁用并记录错误；服务持续运行 | FR-ALERT-04 | AC-01, AC-05 | manual | P0 | todo |
| TC-ALERT-007 | Integration | 多规则同次命中 | 同时开启 Today/3D/FixedBand，构造可同时命中样本 | 执行判定 | 可产生多规则命中行为（重复通知由既有去重控制） | FR-ALERT-01, FR-ALERT-02, FR-ALERT-03 | AC-02 | manual | P1 | todo |
| TC-API-001 | Integration | 查询 API 基础可用 | 启动 API 服务并预置若干 `fx_quotes` 数据 | `GET /api/quotes` | 返回 `200`，包含 `page/pageSize/total/items` | FR-API-01 | AC-04 | manual | P0 | todo |
| TC-API-002 | Integration | 分页参数边界 | 已有 30+ 条数据 | 调用 `page=1&pageSize=20` 与 `page=2&pageSize=20` | 返回条数与偏移正确，total 正确 | FR-API-01 | AC-04 | manual | P0 | todo |
| TC-API-003 | Integration | 组合筛选：币种+日期范围 | 有多币种多日期数据 | 调用 `currencyName=英镑&startDate=...&endDate=...` | 仅返回符合组合条件数据 | FR-API-01 | AC-04 | manual | P0 | todo |
| TC-API-004 | Integration | 组合筛选：时间范围 | 同日多时点数据 | 调用 `startTime/endTime` 过滤 | 仅返回时间窗内数据 | FR-API-01 | AC-04 | manual | P1 | todo |
| TC-API-005 | Integration | 参数错误 400 | 无 | 调用非法参数（如 `page=0`、坏日期格式） | 返回 `400` 与字段级错误信息 | FR-API-02 | AC-04 | manual | P0 | todo |
| TC-API-006 | Integration | 空结果集 | 过滤条件命中为空 | 调用查询 | 返回 `200`，`items=[]`，`total` 合法 | FR-API-02 | AC-04 | manual | P1 | todo |
| TC-API-007 | Integration | 非 GET 方法受限 | 启动 API 服务 | `POST /api/quotes` | 返回方法不允许类错误（如 405/404，按实现约定） | FR-API-01, FR-API-02 | AC-04 | manual | P2 | todo |
| TC-REG-001 | E2E | 轮询主流程不退化 | 正常配置可访问 BOC_URL 与 SQLite | 启动服务跑多轮 tick | 抓取、入库、通知队列消费保持正常 | FR-ALERT-04 | AC-05 | manual | P0 | todo |
| TC-REG-002 | E2E | API 异常隔离轮询 | 注入 API 异常场景（坏参数、高频请求） | 并行观察轮询日志与 DB 写入 | API 异常不影响轮询入库 | FR-API-02 | AC-05 | manual | P0 | todo |

## 4. 覆盖检查（Traceability Check）

### 4.1 FR 覆盖

- FR-ALERT-01 -> TC-ALERT-001/002/007
- FR-ALERT-02 -> TC-ALERT-003/004/007
- FR-ALERT-03 -> TC-ALERT-005/007
- FR-ALERT-04 -> TC-ALERT-001/004/006 + TC-REG-001
- FR-API-01 -> TC-API-001/002/003/004/007
- FR-API-02 -> TC-API-005/006/007 + TC-REG-002

### 4.2 AC 覆盖

- AC-01 -> TC-ALERT-001/002/006
- AC-02 -> TC-ALERT-003/004/007
- AC-03 -> TC-ALERT-005
- AC-04 -> TC-API-001/002/003/004/005/006/007
- AC-05 -> TC-ALERT-006 + TC-REG-001/002

## 5. 执行记录模板

可在每条用例后追加执行结果，建议格式：

- 执行日期：
- 执行人：
- 环境：
- 结果：PASS/FAIL
- 证据：日志片段 / SQL 查询结果 / API 响应
- 缺陷单：
