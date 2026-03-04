export type Quote = {
  currencyName: string;
  spotBuy: number | null;
  cashBuy: number | null;
  spotSell: number | null;
  cashSell: number | null;
  bocConversionPrice: number | null;
  publishDate: string;
  publishTime: string;
};

export type OpenRow = {
  spot_sell: number;
};

export type QuoteWindowRow = {
  min_spot_sell: number | null;
  max_spot_sell: number | null;
  sample_count?: number;
};

export type AlertRuleMatch = {
  ruleId: string;
  threshold: number;
  diff: number;
  reason: string;
};

export type NotificationPayload = {
  dedupeKey: string;
  currencyName: string;
  publishDate: string;
  publishTime: string;
  ruleId: string;
  diff: number;
  threshold: number;
  spotSell: number;
  openSpotSell: number;
  subject: string;
  bodyText: string;
};

export type NotificationRow = {
  id: number;
  dedupe_key: string;
  currency_name: string;
  publish_date: string;
  publish_time: string;
  diff: number;
  threshold: number;
  spot_sell: number;
  open_spot_sell: number;
  subject: string;
  body_text: string;
  status: "pending" | "sending" | "sent" | "failed";
  attempts: number;
  max_attempts: number;
  next_attempt_at_ms: number;
};

export type QuoteQuery = {
  page: number;
  pageSize: number;
  currencyName?: string;
  startDate?: string;
  endDate?: string;
  startTime?: string;
  endTime?: string;
};

export type QuoteRecord = {
  id: number;
  currency_name: string;
  spot_buy: number | null;
  cash_buy: number | null;
  spot_sell: number | null;
  cash_sell: number | null;
  boc_conversion_price: number | null;
  publish_date: string;
  publish_time: string;
  fetched_at: string;
};
