import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyType,
  cleanText,
  csvCell,
  formatCsv,
  formatJson,
  formatSheetsCsv,
  isWarrant,
  mergeSources,
  normalizeDate,
  parsePrice,
  validateData,
} from "../scripts/build.mjs";

test("cleanText trims ASCII whitespace and full-width spaces", () => {
  assert.equal(cleanText("  TSMC\u3000\u3000 "), "TSMC");
  assert.equal(cleanText(null), "");
});

test("normalizeDate handles ROC and Gregorian formats", () => {
  assert.equal(normalizeDate("1151228"), "2026-12-28");
  assert.equal(normalizeDate("115/12/28"), "2026-12-28");
  assert.equal(normalizeDate("20261228"), "2026-12-28");
  assert.equal(normalizeDate("2026-12-28"), "2026-12-28");
  assert.equal(normalizeDate(""), "");
});

test("parsePrice rejects empty, dashes, and zero", () => {
  assert.equal(parsePrice("1,085.50"), "1085.5");
  assert.equal(parsePrice(" --- "), "");
  assert.equal(parsePrice("0"), "");
  assert.equal(parsePrice(""), "");
});

test("isWarrant filters TWSE and TPEx 6-char warrants but keeps ETFs and TDRs", () => {
  assert.equal(isWarrant("700001"), true);
  assert.equal(isWarrant("71234P"), true);
  assert.equal(isWarrant("030001"), true);
  assert.equal(isWarrant("089999"), true);
  assert.equal(isWarrant("0050"), false);
  assert.equal(isWarrant("006208"), false);
  assert.equal(isWarrant("00679B"), false);
  assert.equal(isWarrant("020000"), false);
  assert.equal(isWarrant("910322"), false);
  assert.equal(isWarrant("2881A"), false);
});

test("classifyType distinguishes stocks, ETFs, ETNs, REITs, TDRs, and preferred shares", () => {
  assert.equal(classifyType("2330"), "股票");
  assert.equal(classifyType("0050"), "ETF");
  assert.equal(classifyType("00679B"), "ETF");
  assert.equal(classifyType("00400A"), "ETF");
  assert.equal(classifyType("020000"), "ETN");
  assert.equal(classifyType("01001T"), "REITs");
  assert.equal(classifyType("910322"), "TDR");
  assert.equal(classifyType("2881A"), "特別股");
  assert.equal(classifyType("2887Z1"), "特別股");
});

test("csvCell quotes commas and double quotes per RFC 4180", () => {
  assert.equal(csvCell("ABC, Inc."), '"ABC, Inc."');
  assert.equal(csvCell('A "B" C'), '"A ""B"" C"');
  assert.equal(csvCell("TSMC"), "TSMC");
});

test("mergeSources merges TWSE, TPEx, ESB, carries forward missing prices, and applies overrides", () => {
  const { rows, freshPricedByMarket } = mergeSources({
    twseInfo: [
      { 公司代號: "2330", 公司簡稱: "台積電", 英文簡稱: "TSMC" },
      { 公司代號: "6208", 公司簡稱: "日揚", 英文簡稱: "Hightech, Inc." },
    ],
    twseQuotes: [
      { Code: "006208", Name: "富邦台50", ClosingPrice: "112.50", Date: "1151228" },
      { Code: "2330", Name: "台積電", ClosingPrice: "", Date: "1151228" },
      { Code: "030001", Name: "某權證", ClosingPrice: "1.2", Date: "1151228" },
    ],
    tpexInfo: [
      { SecuritiesCompanyCode: "6488", CompanyAbbreviation: "環球晶", Symbol: "GWC\u3000\u3000" },
    ],
    tpexQuotes: [
      { SecuritiesCompanyCode: "6488", CompanyName: "環球晶", Close: " ---", Date: "1151228" },
      { SecuritiesCompanyCode: "00679B", CompanyName: "元大美債20年", Close: "29.15", Date: "1151228" },
      { SecuritiesCompanyCode: "700001", CompanyName: "某上櫃權證", Close: "0.5", Date: "1151228" },
    ],
    esbInfo: [
      { SecuritiesCompanyCode: "6998", CompanyAbbreviation: "有舊價興櫃", Symbol: "OLD ESB\u3000" },
      { SecuritiesCompanyCode: "6999", CompanyAbbreviation: "無舊價興櫃", Symbol: "NEW ESB\u3000" },
    ],
    esbQuotes: [
      { SecuritiesCompanyCode: "6998", CompanyName: "有舊價興櫃", LatestPrice: "0", PreviousAveragePrice: "50.0", Date: "1151228" },
      { SecuritiesCompanyCode: "6999", CompanyName: "無舊價興櫃", LatestPrice: "0", PreviousAveragePrice: "42.5", Date: "1151228" },
    ],
    previous: [
      { code: "2330", close: "1080", priceDate: "2026-12-25" },
      { code: "6488", close: "350", priceDate: "2026-12-25" },
      { code: "6998", close: "49.2", priceDate: "2026-12-24" },
    ],
    overrides: {
      "006208": { en: "Fubon FTSE TWSE Taiwan 50 ETF" },
    },
  });

  const byCode = new Map(rows.map((r) => [r.code, r]));
  assert.equal(byCode.has("030001"), false);
  assert.equal(byCode.has("700001"), false);

  // Leading-zero ETF stays distinct from 6208
  assert.deepEqual(byCode.get("006208"), {
    code: "006208",
    zh: "富邦台50",
    en: "Fubon FTSE TWSE Taiwan 50 ETF",
    market: "上市",
    type: "ETF",
    close: "112.5",
    priceDate: "2026-12-28",
  });
  assert.equal(byCode.get("6208").zh, "日揚");

  // Carry forward on empty / --- prices
  assert.equal(byCode.get("2330").close, "1080");
  assert.equal(byCode.get("2330").priceDate, "2026-12-25");
  assert.equal(byCode.get("6488").close, "350");
  assert.equal(byCode.get("6488").en, "GWC");

  // OTC ETF included
  assert.equal(byCode.get("00679B").market, "上櫃");
  assert.equal(byCode.get("00679B").close, "29.15");

  // ESB no-trade: carries forward previous price & date if available; otherwise uses PreviousAveragePrice with empty date
  assert.equal(byCode.get("6998").close, "49.2");
  assert.equal(byCode.get("6998").priceDate, "2026-12-24");
  assert.equal(byCode.get("6999").close, "42.5");
  assert.equal(byCode.get("6999").priceDate, "");
  assert.equal(byCode.get("6999").en, "NEW ESB");

  // Fresh price counts only include actual traded quotes from today
  assert.deepEqual(freshPricedByMarket, { 上市: 1, 上櫃: 1, 興櫃: 0 });

  // Standard CSV properly quotes commas
  const csv = formatCsv(rows);
  assert.match(csv, /6208,日揚,"Hightech, Inc.",上市,,,股票/);

  // Sheets CSV prefixes codes with T and includes update banner
  const sheetsCsv = formatSheetsCsv(rows);
  const lines = sheetsCsv.trim().split("\n");
  assert.equal(lines[0], "股票代號連動區 更新: 2026-12-28,,,,,,");
  assert.equal(lines[1], "代號,名稱,英文名稱,市場,收盤價,股價日期,類型");
  assert.ok(lines.some((line) => line.startsWith("T006208,富邦台50,")));
  assert.ok(lines.some((line) => line.startsWith("T6208,日揚,")));

  // JSON includes updated, count, and items
  const parsed = JSON.parse(formatJson(rows));
  assert.equal(parsed.updated, "2026-12-28");
  assert.equal(parsed.count, rows.length);
  assert.equal(parsed.items.length, rows.length);
});

test("mergeSources preserves newly delisted symbols from previous snapshot and historical delisted overrides", () => {
  const { rows } = mergeSources({
    twseQuotes: [{ Code: "2330", Name: "台積電", ClosingPrice: "1080", Date: "1151228" }],
    previous: [
      { code: "2330", zh: "台積電", en: "TSMC", market: "上市", type: "股票", close: "1070", priceDate: "2026-12-25" },
      { code: "9998", zh: "舊上市", en: "OLD", market: "上市", type: "股票", close: "25.5", priceDate: "2026-12-25" },
    ],
    overrides: {
      "2888": { zh: "新光金", en: "SKFH", market: "已下市" },
    },
  });
  const byCode = new Map(rows.map((r) => [r.code, r]));
  assert.deepEqual(byCode.get("9998"), {
    code: "9998",
    zh: "舊上市",
    en: "OLD",
    market: "已下市",
    type: "股票",
    close: "25.5",
    priceDate: "2026-12-25",
  });
  assert.deepEqual(byCode.get("2888"), {
    code: "2888",
    zh: "新光金",
    en: "SKFH",
    market: "已下市",
    type: "股票",
    close: "",
    priceDate: "",
  });
});

test("mergeSources throws on unparseable date when a fresh price is present", () => {
  assert.throws(
    () =>
      mergeSources({
        twseQuotes: [{ Code: "2330", Name: "台積電", ClosingPrice: "1080", Date: "bad-date" }],
      }),
    /Unparseable or missing quote date/,
  );
});

test("validateData rejects missing market, abrupt drop, or low fresh-price coverage", () => {
  const make = (market, n) => Array.from({ length: n }, (_, i) => ({ code: `${i}`, market }));
  const goodRows = [...make("上市", 1400), ...make("上櫃", 1000), ...make("興櫃", 370)];
  const goodFresh = { 上市: 1350, 上櫃: 950, 興櫃: 320 };

  assert.doesNotThrow(() => validateData(goodRows, goodFresh, goodRows));

  // 1. Emerging market almost empty (total > 2400, but 興櫃 < 250)
  const missingEsb = [...make("上市", 1400), ...make("上櫃", 1000), ...make("興櫃", 5)];
  assert.throws(() => validateData(missingEsb, { 上市: 1350, 上櫃: 950, 興櫃: 5 }, goodRows), /興櫃.*too few rows/);

  // 2. Listed ETFs missing (total > 2500, but 上市 dropped >15%)
  const droppedTwse = [...make("上市", 1100), ...make("上櫃", 1000), ...make("興櫃", 370)];
  assert.throws(() => validateData(droppedTwse, { 上市: 1050, 上櫃: 950, 興櫃: 320 }, goodRows), /上市.*dropped abruptly/);

  // 3. Closing price field renamed (all carried forward, 0 fresh prices today)
  assert.throws(() => validateData(goodRows, { 上市: 0, 上櫃: 950, 興櫃: 320 }, goodRows), /上市.*fresh price coverage too low/);
});
