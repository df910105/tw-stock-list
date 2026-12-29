import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const SOURCES = {
  twseInfo: "https://openapi.twse.com.tw/v1/opendata/t187ap03_L",
  twseQuotes: "https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL",
  tpexInfo: "https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O",
  tpexQuotes: "https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes",
  esbInfo: "https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_R",
  esbQuotes: "https://www.tpex.org.tw/openapi/v1/tpex_esb_latest_statistics",
};

export const MARKET_MIN_ROWS = { 上市: 1000, 上櫃: 800, 興櫃: 250 };
export const MARKET_MIN_FRESH_PRICE_RATIO = { 上市: 0.7, 上櫃: 0.7, 興櫃: 0.5 };
export const MIN_RETENTION_RATIO = 0.85;

// Trim regular whitespace and full-width spaces (\u3000) found in TPEx Symbol fields.
export function cleanText(value) {
  if (value === null || value === undefined) return "";
  return String(value).replace(/^[\s\u3000]+|[\s\u3000]+$/g, "");
}

// Normalize ROC (1151228 / 115/12/28) or Gregorian (20261228 / 2026-12-28) dates to YYYY-MM-DD.
export function normalizeDate(raw) {
  const text = cleanText(raw);
  if (!text) return "";
  const iso = text.match(/^(\d{4})[-/]?(\d{2})[-/]?(\d{2})$/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const roc = text.match(/^(\d{2,3})[-/]?(\d{2})[-/]?(\d{2})$/);
  if (roc) {
    const year = Number(roc[1]) + 1911;
    return `${year}-${roc[2]}-${roc[3]}`;
  }
  return "";
}

// Parse a positive closing price; returns "" for empty, "---", "0", or non-numeric strings.
export function parsePrice(raw) {
  const text = cleanText(raw).replace(/,/g, "");
  if (!text || text === "---" || text === "--" || text === "-") return "";
  const num = Number(text);
  if (!Number.isFinite(num) || num <= 0) return "";
  return String(num);
}

// Exclude TWSE (03xxxx-08xxxx) and TPEx (7xxxxx) 6-character warrants.
export function isWarrant(code) {
  if (code.length !== 6) return false;
  return /^7[0-9A-Z]{5}$/.test(code) || /^0[3-8][0-9A-Z]{4}$/.test(code);
}

export function isValidCode(code) {
  return /^[0-9A-Z]{4,6}$/.test(code) && !isWarrant(code);
}

// Classify security type from official TWSE/TPEx code conventions.
export function classifyType(code) {
  if (/^00/.test(code)) return "ETF";
  if (/^02/.test(code)) return "ETN";
  if (/^01\d{3}T$/.test(code)) return "REITs";
  if (/^91\d{4}$/.test(code)) return "TDR";
  if (/^[1-9]\d{3}[A-Z]\d?$/.test(code)) return "特別股";
  return "股票";
}

// RFC 4180 CSV cell escaping.
export function csvCell(value) {
  const text = value === null || value === undefined ? "" : String(value);
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function mergeSources({
  twseInfo = [],
  twseQuotes = [],
  tpexInfo = [],
  tpexQuotes = [],
  esbInfo = [],
  esbQuotes = [],
  previous = [],
  overrides = {},
}) {
  const prevByCode = new Map(previous.map((row) => [cleanText(row.code), row]));
  const map = new Map();
  const esbFallback = new Map();
  const freshPricedByMarket = { 上市: 0, 上櫃: 0, 興櫃: 0 };

  const upsert = (code, patch) => {
    const cleanCode = cleanText(code).toUpperCase();
    if (!isValidCode(cleanCode)) return;
    const existing = map.get(cleanCode) ?? {
      code: cleanCode,
      zh: "",
      en: "",
      market: "",
      type: classifyType(cleanCode),
      close: "",
      priceDate: "",
    };
    if (patch.zh) existing.zh = patch.zh;
    if (patch.en) existing.en = patch.en;
    if (patch.market && !existing.market) existing.market = patch.market;
    if (patch.close) {
      if (!patch.priceDate) {
        throw new Error(`Unparseable or missing quote date for ${cleanCode} (market: ${existing.market || patch.market})`);
      }
      existing.close = patch.close;
      existing.priceDate = patch.priceDate;
      freshPricedByMarket[existing.market] = (freshPricedByMarket[existing.market] ?? 0) + 1;
    }
    map.set(cleanCode, existing);
  };

  // 1. Listed (TWSE)
  for (const row of twseInfo) {
    upsert(row["公司代號"], {
      zh: cleanText(row["公司簡稱"]) || cleanText(row["公司名稱"]),
      en: cleanText(row["英文簡稱"]),
      market: "上市",
    });
  }
  for (const row of twseQuotes) {
    upsert(row.Code, {
      zh: cleanText(row.Name),
      market: "上市",
      close: parsePrice(row.ClosingPrice),
      priceDate: normalizeDate(row.Date),
    });
  }

  // 2. OTC (TPEx)
  for (const row of tpexInfo) {
    upsert(row.SecuritiesCompanyCode, {
      zh: cleanText(row.CompanyAbbreviation) || cleanText(row.CompanyName),
      en: cleanText(row.Symbol),
      market: "上櫃",
    });
  }
  for (const row of tpexQuotes) {
    upsert(row.SecuritiesCompanyCode, {
      zh: cleanText(row.CompanyName),
      market: "上櫃",
      close: parsePrice(row.Close),
      priceDate: normalizeDate(row.Date),
    });
  }

  // 3. Emerging (ESB)
  for (const row of esbInfo) {
    upsert(row.SecuritiesCompanyCode, {
      zh: cleanText(row.CompanyAbbreviation) || cleanText(row.CompanyName),
      en: cleanText(row.Symbol),
      market: "興櫃",
    });
  }
  for (const row of esbQuotes) {
    const cleanCode = cleanText(row.SecuritiesCompanyCode).toUpperCase();
    const latest = parsePrice(row.LatestPrice);
    const prevAvg = parsePrice(row.PreviousAveragePrice);
    if (!latest && prevAvg && isValidCode(cleanCode)) {
      esbFallback.set(cleanCode, prevAvg);
    }
    upsert(cleanCode, {
      zh: cleanText(row.CompanyName),
      market: "興櫃",
      close: latest,
      priceDate: normalizeDate(row.Date),
    });
  }

  // Preserve previously listed symbols that disappeared from live APIs as delisted (keeps historical names/prices intact).
  for (const [code, prev] of prevByCode) {
    if (!map.has(code) && isValidCode(code)) {
      map.set(code, {
        code,
        zh: cleanText(prev.zh),
        en: cleanText(prev.en),
        market: "已下市",
        type: prev.type || classifyType(code),
        close: prev.close ? String(prev.close) : "",
        priceDate: prev.priceDate ?? "",
      });
    }
  }

  // Carry forward previous closing price when today had no trades;
  // for ESB symbols with no trades and no previous snapshot, fall back to PreviousAveragePrice with empty priceDate.
  for (const [code, row] of map) {
    if (!row.close && row.market !== "已下市") {
      const prev = prevByCode.get(code);
      if (prev?.close) {
        row.close = String(prev.close);
        row.priceDate = prev.priceDate ?? "";
      } else if (esbFallback.has(code)) {
        row.close = esbFallback.get(code);
        row.priceDate = "";
      }
    }
  }

  // Apply manual overrides (also supports adding historical delisted symbols not present in live APIs).
  for (const [rawCode, custom] of Object.entries(overrides)) {
    const code = cleanText(rawCode).toUpperCase();
    if (!isValidCode(code) || !custom || typeof custom !== "object") continue;
    let row = map.get(code);
    if (!row && custom.zh && custom.market) {
      row = {
        code,
        zh: cleanText(custom.zh),
        en: cleanText(custom.en),
        market: cleanText(custom.market),
        type: cleanText(custom.type) || classifyType(code),
        close: parsePrice(custom.close),
        priceDate: normalizeDate(custom.priceDate),
      };
      map.set(code, row);
    } else if (row) {
      if (custom.zh) row.zh = cleanText(custom.zh);
      if (custom.en) row.en = cleanText(custom.en);
      if (custom.type) row.type = cleanText(custom.type);
    }
  }

  const rows = [...map.values()].sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
  return { rows, freshPricedByMarket };
}

export function latestPriceDate(rows) {
  let latest = "";
  for (const row of rows) {
    if (row.priceDate && row.priceDate > latest) latest = row.priceDate;
  }
  return latest;
}

export function formatCsv(rows) {
  const header = ["code", "zh_name", "en_name", "market", "close", "price_date", "type"];
  const lines = [header.join(",")];
  for (const row of rows) {
    lines.push([row.code, row.zh, row.en, row.market, row.close, row.priceDate, row.type].map(csvCell).join(","));
  }
  return `${lines.join("\n")}\n`;
}

// Google Sheets IMPORTDATA-safe CSV:
// - Row 1: update date banner (uses latest data date so holidays cause zero diff)
// - Row 2: Traditional Chinese headers
// - Row 3+: every code prefixed with "T" so IMPORTDATA never strips leading zeros (e.g. 006208 -> 6208)
export function formatSheetsCsv(rows) {
  const updated = latestPriceDate(rows);
  const banner = [updated ? `股票代號連動區 更新: ${updated}` : "股票代號連動區", "", "", "", "", "", ""];
  const header = ["代號", "名稱", "英文名稱", "市場", "收盤價", "股價日期", "類型"];
  const lines = [banner.map(csvCell).join(","), header.map(csvCell).join(",")];
  for (const row of rows) {
    lines.push([`T${row.code}`, row.zh, row.en, row.market, row.close, row.priceDate, row.type].map(csvCell).join(","));
  }
  return `${lines.join("\n")}\n`;
}

export function formatJson(rows) {
  return `${JSON.stringify({ updated: latestPriceDate(rows), count: rows.length, items: rows }, null, 2)}\n`;
}

export function validateData(
  rows,
  freshPricedByMarket,
  previous = [],
  { minRows = MARKET_MIN_ROWS, minFreshRatio = MARKET_MIN_FRESH_PRICE_RATIO } = {},
) {
  const counts = { 上市: 0, 上櫃: 0, 興櫃: 0 };
  for (const row of rows) counts[row.market] = (counts[row.market] ?? 0) + 1;

  const prevCounts = { 上市: 0, 上櫃: 0, 興櫃: 0 };
  for (const row of previous) prevCounts[row.market] = (prevCounts[row.market] ?? 0) + 1;

  for (const market of ["上市", "上櫃", "興櫃"]) {
    const count = counts[market] ?? 0;
    const required = minRows[market] ?? 0;
    if (count < required) {
      throw new Error(`Market ${market} has too few rows (${count} < ${required}); refusing to overwrite.`);
    }
    const prevCount = prevCounts[market] ?? 0;
    if (prevCount > 0 && count < Math.floor(prevCount * MIN_RETENTION_RATIO)) {
      throw new Error(`Market ${market} row count dropped abruptly (${prevCount} -> ${count}); refusing to overwrite.`);
    }
    const fresh = freshPricedByMarket[market] ?? 0;
    const ratio = count > 0 ? fresh / count : 0;
    const requiredRatio = minFreshRatio[market] ?? 0;
    if (ratio < requiredRatio) {
      throw new Error(
        `Market ${market} fresh price coverage too low (${fresh}/${count} = ${(ratio * 100).toFixed(1)}% < ${(requiredRatio * 100).toFixed(0)}%); refusing to overwrite.`,
      );
    }
  }
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function fetchJson(name, url, attempts = 3) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { Accept: "application/json", "User-Agent": "tw-stock-list/1.0" },
        signal: AbortSignal.timeout(30000),
      });
      if (!response.ok) throw new Error(`${name} failed: HTTP ${response.status} (${url})`);
      const data = await response.json();
      if (!Array.isArray(data) || data.length === 0) {
        throw new Error(`${name} returned empty or non-array data (${url})`);
      }
      return data;
    } catch (error) {
      lastError = error;
      if (attempt < attempts) await sleep(attempt * 2000);
    }
  }
  throw lastError;
}

export async function run(rootDir) {
  const dataDir = path.join(rootDir, "data");
  const jsonPath = path.join(dataDir, "tw-stocks.json");
  const csvPath = path.join(dataDir, "tw-stocks.csv");
  const sheetsCsvPath = path.join(dataDir, "tw-stocks-sheets.csv");
  const overridesPath = path.join(rootDir, "overrides.json");

  const prevRaw = fs.existsSync(jsonPath) ? JSON.parse(fs.readFileSync(jsonPath, "utf8")) : [];
  const previous = Array.isArray(prevRaw) ? prevRaw : Array.isArray(prevRaw?.items) ? prevRaw.items : [];
  const overrides = fs.existsSync(overridesPath) ? JSON.parse(fs.readFileSync(overridesPath, "utf8")) : {};

  // Fetch sequentially per host with a short pause so TPEx/TWSE edges do not drop concurrent handshakes (HTTP 525).
  const twseInfo = await fetchJson("twseInfo", SOURCES.twseInfo);
  await sleep(300);
  const twseQuotes = await fetchJson("twseQuotes", SOURCES.twseQuotes);
  await sleep(300);
  const tpexInfo = await fetchJson("tpexInfo", SOURCES.tpexInfo);
  await sleep(300);
  const tpexQuotes = await fetchJson("tpexQuotes", SOURCES.tpexQuotes);
  await sleep(300);
  const esbInfo = await fetchJson("esbInfo", SOURCES.esbInfo);
  await sleep(300);
  const esbQuotes = await fetchJson("esbQuotes", SOURCES.esbQuotes);

  const { rows, freshPricedByMarket } = mergeSources({
    twseInfo,
    twseQuotes,
    tpexInfo,
    tpexQuotes,
    esbInfo,
    esbQuotes,
    previous,
    overrides,
  });

  validateData(rows, freshPricedByMarket, previous);

  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(jsonPath, formatJson(rows), "utf8");
  fs.writeFileSync(csvPath, formatCsv(rows), "utf8");
  fs.writeFileSync(sheetsCsvPath, formatSheetsCsv(rows), "utf8");

  const counts = { 上市: 0, 上櫃: 0, 興櫃: 0 };
  for (const row of rows) counts[row.market] = (counts[row.market] ?? 0) + 1;
  console.log(
    `Built ${rows.length} rows (上市: ${counts["上市"]}, 上櫃: ${counts["上櫃"]}, 興櫃: ${counts["興櫃"]}), latest date: ${latestPriceDate(rows)}`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  run(rootDir).catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
