import test from "node:test";
import assert from "node:assert/strict";
import { Quote, QuoteWindowRow } from "../types";

function loadEvaluateAlertRules() {
  const configPath = require.resolve("../config");
  const notificationsPath = require.resolve("../notifications");
  delete require.cache[configPath];
  delete require.cache[notificationsPath];
  const notifications = require("../notifications") as {
    evaluateAlertRules: (params: {
      quote: Quote;
      todayWindow: QuoteWindowRow;
      day3Window: QuoteWindowRow;
      day7Window: QuoteWindowRow;
      day30Window: QuoteWindowRow;
      openSpotSell: number;
    }) => Array<{ ruleId: string }>;
  };

  return notifications.evaluateAlertRules;
}

function makeQuote(spotSell: number): Quote {
  return {
    currencyName: "英镑",
    spotBuy: null,
    cashBuy: null,
    spotSell,
    cashSell: null,
    bocConversionPrice: null,
    publishDate: "2026-03-04",
    publishTime: "10:00:00",
  };
}

function makeWindow(min: number | null, max: number | null, sampleCount?: number): QuoteWindowRow {
  return {
    min_spot_sell: min,
    max_spot_sell: max,
    sample_count: sampleCount,
  };
}

test("today rule only runs when sample_count > configured threshold", () => {
  process.env.ALERT_RULE_TODAY_ENABLED = "true";
  process.env.ALERT_RULE_TODAY_DELTA_MIN = "0";
  process.env.ALERT_RULE_TODAY_MIN_SAMPLES = "10";
  process.env.ALERT_RULE_3D_ENABLED = "false";
  process.env.ALERT_RULE_7D_ENABLED = "false";
  process.env.ALERT_RULE_30D_ENABLED = "false";
  process.env.ALERT_RULE_FIXED_BAND_ENABLED = "false";

  const evaluateAlertRules = loadEvaluateAlertRules();

  const quote = makeQuote(100);
  const openSpotSell = 100;

  const noTodayMatch = evaluateAlertRules({
    quote,
    todayWindow: makeWindow(90, 99, 10),
    day3Window: makeWindow(90, 110),
    day7Window: makeWindow(90, 110),
    day30Window: makeWindow(90, 110),
    openSpotSell,
  });

  assert.equal(noTodayMatch.some((m) => m.ruleId === "today-break"), false);

  const withTodayMatch = evaluateAlertRules({
    quote,
    todayWindow: makeWindow(90, 99, 11),
    day3Window: makeWindow(90, 110),
    day7Window: makeWindow(90, 110),
    day30Window: makeWindow(90, 110),
    openSpotSell,
  });

  assert.equal(withTodayMatch.some((m) => m.ruleId === "today-break"), true);
});

test("3d/7d/30d windows can trigger independently", () => {
  process.env.ALERT_RULE_TODAY_ENABLED = "false";
  process.env.ALERT_RULE_3D_ENABLED = "true";
  process.env.ALERT_RULE_3D_DELTA_MIN = "1";
  process.env.ALERT_RULE_7D_ENABLED = "true";
  process.env.ALERT_RULE_7D_DELTA_MIN = "1";
  process.env.ALERT_RULE_30D_ENABLED = "true";
  process.env.ALERT_RULE_30D_DELTA_MIN = "1";
  process.env.ALERT_RULE_FIXED_BAND_ENABLED = "false";

  const evaluateAlertRules = loadEvaluateAlertRules();

  const matches = evaluateAlertRules({
    quote: makeQuote(120),
    todayWindow: makeWindow(90, 110, 99),
    day3Window: makeWindow(90, 100),
    day7Window: makeWindow(90, 100),
    day30Window: makeWindow(90, 100),
    openSpotSell: 120,
  });

  assert.equal(matches.some((m) => m.ruleId === "3d-break"), true);
  assert.equal(matches.some((m) => m.ruleId === "7d-break"), true);
  assert.equal(matches.some((m) => m.ruleId === "30d-break"), true);
});

test("legacy open threshold rule is still preserved", () => {
  process.env.ALERT_THRESHOLD = "5";
  process.env.ALERT_RULE_TODAY_ENABLED = "false";
  process.env.ALERT_RULE_3D_ENABLED = "false";
  process.env.ALERT_RULE_7D_ENABLED = "false";
  process.env.ALERT_RULE_30D_ENABLED = "false";
  process.env.ALERT_RULE_FIXED_BAND_ENABLED = "false";

  const evaluateAlertRules = loadEvaluateAlertRules();

  const matches = evaluateAlertRules({
    quote: makeQuote(120),
    todayWindow: makeWindow(90, 110, 20),
    day3Window: makeWindow(90, 110),
    day7Window: makeWindow(90, 110),
    day30Window: makeWindow(90, 110),
    openSpotSell: 100,
  });

  assert.equal(matches.some((m) => m.ruleId === "legacy-open-threshold"), true);
});
