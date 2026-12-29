import assert from "node:assert/strict";
import test from "node:test";
import { applyOverride, isAllowedSourceUrl, parseIssueBody, validateOverrideRequest } from "../scripts/apply-issue.mjs";

const sampleDelisted = `### 類型 (Request type)

已下市股票 (Delisted)

### 股票代號 (Stock code)

2889

### 中文名稱 (Chinese name)

國票舊股

### 英文名稱 (English name)

OLD CORP

### 來源證明網址 (Source URL)

https://www.twse.com.tw/zh/announcement/public.html
`;

const activeStocks = new Map([
  ["00919", { code: "00919", zh: "群益台灣精選高息", en: "", market: "上市" }],
  ["2330", { code: "2330", zh: "台積電", en: "TSMC", market: "上市" }],
  ["9998", { code: "9998", zh: "自動保留舊股", en: "", market: "已下市" }],
]);

const existingOverrides = {
  "0050": { en: "Yuanta Taiwan Top 50 ETF" },
};

test("parseIssueBody extracts form fields and treats _No response_ as empty", () => {
  const parsed = parseIssueBody(sampleDelisted);
  assert.deepEqual(parsed, {
    kind: "已下市股票 (Delisted)",
    code: "2889",
    zh: "國票舊股",
    en: "OLD CORP",
    source: "https://www.twse.com.tw/zh/announcement/public.html",
  });

  const withNoResponse = sampleDelisted.replace("OLD CORP", "_No response_");
  assert.equal(parseIssueBody(withNoResponse).en, "");
});

test("isAllowedSourceUrl checks hostname strictly and rejects spoofing or http", () => {
  assert.ok(isAllowedSourceUrl("https://www.twse.com.tw/zh/announcement/public.html"));
  assert.ok(isAllowedSourceUrl("https://mops.twse.com.tw/mops/web/index"));
  assert.ok(isAllowedSourceUrl("https://www.tpex.org.tw/web/"));
  assert.equal(isAllowedSourceUrl("http://www.twse.com.tw/"), null);
  assert.equal(isAllowedSourceUrl("https://evil.com/www.twse.com.tw"), null);
  assert.equal(isAllowedSourceUrl("https://faketwse.com.tw/"), null);
  assert.equal(isAllowedSourceUrl("https://user:pass@www.twse.com.tw/"), null);
  assert.equal(isAllowedSourceUrl("https://www.twse.com.tw:8443/"), null);
  assert.equal(isAllowedSourceUrl("https://twse.com.tw.evil.example/a"), null);
  assert.equal(isAllowedSourceUrl("https://www.twse.com.tw/?a=`@someone"), null);
});

test("validateOverrideRequest accepts valid delisted stock and blank-en active ETF", () => {
  const delisted = validateOverrideRequest(parseIssueBody(sampleDelisted), { activeStocks, existingOverrides });
  assert.equal(delisted.ok, true);
  assert.equal(delisted.code, "2889");
  assert.deepEqual(delisted.entry, { zh: "國票舊股", en: "OLD CORP", market: "已下市" });

  const etf = validateOverrideRequest(
    {
      kind: "補充中英文名稱 (Name override)",
      code: "00919",
      zh: "",
      en: "Capital TIP Customized Taiwan Select High Dividend ETF",
      source: "https://www.twse.com.tw/",
    },
    { activeStocks, existingOverrides },
  );
  assert.equal(etf.ok, true);
  assert.deepEqual(etf.entry, { en: "Capital TIP Customized Taiwan Select High Dividend ETF" });
});

test("validateOverrideRequest protects active stocks and existing overrides", () => {
  // Cannot overwrite existing override
  assert.equal(
    validateOverrideRequest(
      { kind: "補充中英文名稱 (Name override)", code: "0050", zh: "", en: "Hacked", source: "https://www.twse.com.tw/" },
      { activeStocks, existingOverrides },
    ).ok,
    false,
  );

  // Cannot change zh or mark active stock as delisted
  assert.equal(
    validateOverrideRequest(
      { kind: "已下市股票 (Delisted)", code: "2330", zh: "假名", en: "", source: "https://www.twse.com.tw/" },
      { activeStocks, existingOverrides },
    ).ok,
    false,
  );
  assert.equal(
    validateOverrideRequest(
      { kind: "補充中英文名稱 (Name override)", code: "00919", zh: "改名", en: "New EN", source: "https://www.twse.com.tw/" },
      { activeStocks, existingOverrides },
    ).ok,
    false,
  );

  // Cannot overwrite active stock that already has an official English name
  assert.equal(
    validateOverrideRequest(
      { kind: "補充中英文名稱 (Name override)", code: "2330", zh: "", en: "Fake", source: "https://www.twse.com.tw/" },
      { activeStocks, existingOverrides },
    ).ok,
    false,
  );

  // Cannot rename an auto-retained delisted stock already in tw-stocks.json, only fill blank en
  assert.equal(
    validateOverrideRequest(
      { kind: "已下市股票 (Delisted)", code: "9998", zh: "被改名", en: "", source: "https://www.twse.com.tw/" },
      { activeStocks, existingOverrides },
    ).ok,
    false,
  );
  assert.equal(
    validateOverrideRequest(
      { kind: "補充中英文名稱 (Name override)", code: "9998", zh: "", en: "Auto Retained Corp", source: "https://www.twse.com.tw/" },
      { activeStocks, existingOverrides },
    ).ok,
    true,
  );
});

test("validateOverrideRequest rejects malicious inputs without echoing raw input", () => {
  const cases = [
    { kind: "已下市股票 (Delisted)", code: "700001", zh: "權證", en: "", source: "https://www.tpex.org.tw/" },
    { kind: "已下市股票 (Delisted)", code: "2889", zh: '=IMPORTXML("http://evil")', en: "", source: "https://www.twse.com.tw/" },
    { kind: "已下市股票 (Delisted)", code: "2889", zh: "正常\u202E反向", en: "", source: "https://www.twse.com.tw/" },
    { kind: "已下市股票 (Delisted)", code: "2889", zh: "看 https://evil.com", en: "", source: "https://www.twse.com.tw/" },
    { kind: "已下市股票 (Delisted)", code: "2889", zh: "bad`tick", en: "", source: "https://www.twse.com.tw/" },
    { kind: "已下市股票 (Delisted)", code: "2889", zh: "![img](https://evil.com/x.png)", en: "", source: "https://www.twse.com.tw/" },
    { kind: "已下市股票 (Delisted)", code: "2889", zh: "hi @someone", en: "", source: "https://www.twse.com.tw/" },
    { kind: "已下市股票 (Delisted)", code: "2889", zh: "名稱", en: "", source: "https://evil.com/twse.com.tw" },
  ];
  for (const input of cases) {
    const res = validateOverrideRequest(input, { activeStocks, existingOverrides });
    assert.equal(res.ok, false);
    assert.ok(!res.errors.join(" ").includes(input.zh || input.code));
  }
});

test("applyOverride merges and preserves existing entries", () => {
  const next = applyOverride(
    { "0056": { en: "Old" }, "2888": { zh: "新光金", market: "已下市" } },
    "0050",
    { en: "Yuanta Taiwan Top 50 ETF" },
  );
  assert.deepEqual(Object.keys(next).sort(), ["0050", "0056", "2888"]);
  assert.deepEqual(next["0050"], { en: "Yuanta Taiwan Top 50 ETF" });
  assert.deepEqual(next["0056"], { en: "Old" });
  assert.deepEqual(next["2888"], { zh: "新光金", market: "已下市" });
});
