import * as cheerio from "cheerio";
import { Quote } from "./types";
import { normalizeCurrencyName, parsePublishFields, parseRate } from "./utils";

export function extractQuotes(html: string, targets: Set<string>): Quote[] {
  const $ = cheerio.load(html);
  const result: Quote[] = [];

  $("table").each((_, table) => {
    const rows = $(table).find("tr");
    rows.each((__, row) => {
      const tds = $(row).find("td");
      if (tds.length < 8) {
        return;
      }

      const currencyName = normalizeCurrencyName($(tds[0]).text().trim());
      if (!targets.has(currencyName)) {
        return;
      }

      const publish = parsePublishFields($(tds[6]).text(), $(tds[7]).text());
      if (!publish) {
        return;
      }

      result.push({
        currencyName,
        spotBuy: parseRate($(tds[1]).text()),
        cashBuy: parseRate($(tds[2]).text()),
        spotSell: parseRate($(tds[3]).text()),
        cashSell: parseRate($(tds[4]).text()),
        bocConversionPrice: parseRate($(tds[5]).text()),
        publishDate: publish.publishDate,
        publishTime: publish.publishTime,
      });
    });
  });

  const deduped = new Map<string, Quote>();
  for (const quote of result) {
    deduped.set(`${quote.currencyName}|${quote.publishDate}|${quote.publishTime}`, quote);
  }

  return [...deduped.values()];
}
