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

export type NotificationPayload = {
  dedupeKey: string;
  currencyName: string;
  publishDate: string;
  publishTime: string;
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
