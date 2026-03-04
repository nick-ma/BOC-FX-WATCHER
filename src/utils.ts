export function normalizeCurrencyName(value: string): string {
  return value.replace(/\s+/g, "").trim();
}

export function parseRate(value: string): number | null {
  const normalized = value.replace(/,/g, "").trim();
  if (!normalized || normalized === "-" || normalized === "--") {
    return null;
  }

  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

export function roundTo3(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

export function formatTo3(value: number): string {
  return roundTo3(value).toFixed(3).replace(/\.?0+$/, "");
}

export function normalizeDate(value: string): string | null {
  const cleaned = value.trim().replace(/[./]/g, "-");
  const match = cleaned.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!match) {
    return null;
  }

  const year = match[1];
  const month = match[2].padStart(2, "0");
  const day = match[3].padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function normalizeTime(value: string): string | null {
  const cleaned = value.trim();
  if (!cleaned) {
    return null;
  }

  const match = cleaned.match(/^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/);
  if (!match) {
    return null;
  }

  const hh = match[1].padStart(2, "0");
  const mm = match[2].padStart(2, "0");
  const ss = (match[3] || "0").padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

export function parsePublishFields(dateCell: string, timeCell: string): { publishDate: string; publishTime: string } | null {
  const normalizedDateCell = dateCell.trim().replace(/\s+/g, " ");
  const normalizedTimeCell = timeCell.trim().replace(/\s+/g, " ");

  const datePart = normalizedDateCell.split(" ")[0] || "";
  const timePart = normalizedTimeCell || normalizedDateCell.split(" ")[1] || "";

  const publishDate = normalizeDate(datePart);
  const publishTime = normalizeTime(timePart);
  if (!publishDate || !publishTime) {
    return null;
  }

  return { publishDate, publishTime };
}
