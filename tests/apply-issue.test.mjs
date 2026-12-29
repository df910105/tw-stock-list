import assert from "node:assert/strict";
import test from "node:test";
import { applyOverride, parseIssueBody, validateOverrideRequest } from "../scripts/apply-issue.mjs";

const sampleDelisted = `### 類型 (Request type)

已下市股票 (Delisted)

### 股票代號 (Stock code)

2888

### 中文名稱 (Chinese name)

新光金

### 英文名稱 (English name)

SKFH

### 來源證明網址 (Source URL)

https://www.twse.com.tw/zh/announcement/public.html
`;

test("parseIssueBody extracts form fields and treats _No response_ as empty", () => {
  const parsed = parseIssueBody(sampleDelisted);
  assert.deepEqual(parsed, {
    kind: "已下市股票 (Delisted)",
    code: "2888",
    zh: "新光金",
    en: "SKFH",
    source: "https://www.twse.com.tw/zh/announcement/public.html",
  });

  const withNoResponse = sampleDelisted.replace("SKFH", "_No response_");
  assert.equal(parseIssueBody(withNoResponse).en, "");
});

test("validateOverrideRequest accepts valid delisted and name-override requests", () => {
  const delisted = validateOverrideRequest(parseIssueBody(sampleDelisted));
  assert.equal(delisted.ok, true);
  assert.equal(delisted.code, "2888");
  assert.deepEqual(delisted.entry, { zh: "新光金", en: "SKFH", market: "已下市" });

  const etf = validateOverrideRequest({
    kind: "補充中英文名稱 (Name override)",
    code: "00919",
    zh: "",
    en: "Capital TIP Customized Taiwan Select High Dividend ETF",
    source: "https://www.twse.com.tw/",
  });
  assert.equal(etf.ok, true);
  assert.deepEqual(etf.entry, { en: "Capital TIP Customized Taiwan Select High Dividend ETF" });
});

test("validateOverrideRequest rejects warrants, formula injection, missing fields, and non-https URLs", () => {
  assert.equal(
    validateOverrideRequest({
      kind: "已下市股票 (Delisted)",
      code: "700001",
      zh: "權證",
      en: "",
      source: "https://www.tpex.org.tw/",
    }).ok,
    false,
  );

  assert.equal(
    validateOverrideRequest({
      kind: "已下市股票 (Delisted)",
      code: "2888",
      zh: "=IMPORTXML(\"http://evil\")",
      en: "",
      source: "https://www.twse.com.tw/",
    }).ok,
    false,
  );

  assert.equal(
    validateOverrideRequest({
      kind: "已下市股票 (Delisted)",
      code: "2888",
      zh: "",
      en: "SKFH",
      source: "https://www.twse.com.tw/",
    }).ok,
    false,
  );

  assert.equal(
    validateOverrideRequest({
      kind: "補充中英文名稱 (Name override)",
      code: "0050",
      zh: "",
      en: "Test",
      source: "http://insecure.example.com/",
    }).ok,
    false,
  );
});

test("applyOverride merges and sorts keys without dropping existing entries", () => {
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
