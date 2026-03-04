# API 接入文档（Quotes Query）

## 1. 概览

本服务提供一个只读查询接口，用于按条件检索 `fx_quotes` 历史报价数据。

- Base URL：`http://{API_HOST}:{API_PORT}`
- 默认：`http://127.0.0.1:8787`
- 协议：HTTP
- 数据格式：`application/json; charset=utf-8`

## 2. 启用与配置

在 `.env` 中配置：

- `API_ENABLED`：是否启用 API（默认 `true`）
- `API_HOST`：监听地址（默认 `0.0.0.0`）
- `API_PORT`：监听端口（默认 `8787`）

示例：

```env
API_ENABLED=true
API_HOST=0.0.0.0
API_PORT=8787
```

## 3. 接口定义

### 3.1 查询报价

- Method: `GET`
- Path: `/api/quotes`

#### Query 参数

| 参数 | 类型 | 必填 | 默认值 | 说明 |
|---|---|---|---|---|
| `page` | integer | 否 | `1` | 页码，最小 `1` |
| `pageSize` | integer | 否 | `20` | 每页条数，范围 `1~200` |
| `currencyName` | string | 否 | - | 货币名称，精确匹配 |
| `startDate` | string | 否 | - | 起始日期，格式 `YYYY-MM-DD` |
| `endDate` | string | 否 | - | 结束日期，格式 `YYYY-MM-DD` |
| `startTime` | string | 否 | - | 起始时间，格式 `HH:mm` 或 `HH:mm:ss` |
| `endTime` | string | 否 | - | 结束时间，格式 `HH:mm` 或 `HH:mm:ss` |

#### 查询规则

1. 参数可自由组合，未提供的条件不生效。
2. 日期与时间条件可叠加。
3. 返回结果固定排序：
   - `publish_date DESC`
   - `publish_time DESC`
   - `id DESC`

## 4. 响应规范

### 4.1 成功响应（200）

```json
{
  "page": 1,
  "pageSize": 20,
  "total": 123,
  "items": [
    {
      "id": 1,
      "currency_name": "英镑",
      "spot_buy": 923.11,
      "cash_buy": 895.77,
      "spot_sell": 930.15,
      "cash_sell": 930.15,
      "boc_conversion_price": 926.66,
      "publish_date": "2026-03-04",
      "publish_time": "18:10:00",
      "fetched_at": "2026-03-04 18:10:03"
    }
  ]
}
```

字段说明：

- `total`：符合筛选条件的数据总数（不受分页限制）
- `items`：当前页数据数组

### 4.2 错误响应

#### 400 参数错误

```json
{
  "error": "invalid_query",
  "details": {
    "page": "page must be an integer >= 1",
    "startDate": "startDate must be YYYY-MM-DD"
  }
}
```

#### 404 路径不存在

```json
{
  "error": "not_found"
}
```

#### 405 方法不允许

```json
{
  "error": "method_not_allowed"
}
```

#### 500 服务内部错误

```json
{
  "error": "internal_error"
}
```

## 5. 调用示例

### 5.1 cURL

```bash
# 基础分页
curl "http://127.0.0.1:8787/api/quotes?page=1&pageSize=20"

# 按币种过滤
curl "http://127.0.0.1:8787/api/quotes?currencyName=英镑"

# 日期范围
curl "http://127.0.0.1:8787/api/quotes?startDate=2026-03-01&endDate=2026-03-04"

# 时间范围
curl "http://127.0.0.1:8787/api/quotes?startTime=09:00:00&endTime=12:00:00"

# 组合条件
curl "http://127.0.0.1:8787/api/quotes?currencyName=英镑&startDate=2026-03-01&endDate=2026-03-04&page=1&pageSize=10"
```

### 5.2 JavaScript (fetch)

```ts
const params = new URLSearchParams({
  currencyName: "英镑",
  startDate: "2026-03-01",
  endDate: "2026-03-04",
  page: "1",
  pageSize: "20",
});

const resp = await fetch(`http://127.0.0.1:8787/api/quotes?${params.toString()}`);
if (!resp.ok) {
  throw new Error(`HTTP ${resp.status}`);
}

const data = await resp.json();
console.log(data.total, data.items.length);
```

## 6. 接入建议

1. 调用端应显式处理 `400/404/405/500`。
2. 建议分页拉取（`pageSize` 不超过 200）。
3. 若前端传 `HH:mm`，服务会自动归一化为 `HH:mm:ss`。
4. 日期与时间参数建议由客户端做一次预校验，减少无效请求。
