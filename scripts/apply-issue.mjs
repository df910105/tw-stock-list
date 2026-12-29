import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cleanText, isValidCode } from "./build.mjs";

const FIELD_MAP = {
  "類型 (Request type)": "kind",
  "股票代號 (Stock code)": "code",
  "中文名稱 (Chinese name)": "zh",
  "英文名稱 (English name)": "en",
  "來源證明網址 (Source URL)": "source",
};

const FORMULA_PREFIX = /^[=+\-@\t\r]/;
const ALLOWED_NAME_CHARS = /^[\p{Script=Han}A-Za-z0-9 .&*'()+%,/、＆-]+$/u;
const HAS_URL = /(?:https?:\/\/|www\.)/i;
const ALLOWED_SOURCE_DOMAINS = ["twse.com.tw", "tpex.org.tw", "tdcc.com.tw", "sitca.org.tw", "fsc.gov.tw"];
const ACTIVE_MARKETS = new Set(["上市", "上櫃", "興櫃"]);

export function isAllowedSourceUrl(rawUrl) {
  if (typeof rawUrl !== "string" || /[`\s\u0000-\u001F\u007F]/.test(rawUrl)) return null;
  let parsed = null;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password || parsed.port) return null;
  if (parsed.href.includes("`")) return null;
  const host = parsed.hostname.toLowerCase();
  const allowed = ALLOWED_SOURCE_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`));
  return allowed ? parsed.href : null;
}

// Parse GitHub Issue Form markdown ("### Label\n\nValue") into a plain object.
export function parseIssueBody(body) {
  const result = { kind: "", code: "", zh: "", en: "", source: "" };
  if (typeof body !== "string" || !body.trim()) return result;

  const sections = body.replace(/\r\n/g, "\n").split(/^### /m).slice(1);
  for (const section of sections) {
    const newline = section.indexOf("\n");
    if (newline < 0) continue;
    const heading = section.slice(0, newline).trim();
    const key = FIELD_MAP[heading];
    if (!key) continue;
    const rawValue = section.slice(newline + 1).trim();
    result[key] = rawValue === "_No response_" ? "" : cleanText(rawValue);
  }
  return result;
}

export function validateOverrideRequest(req, { activeStocks = new Map(), existingOverrides = {} } = {}) {
  const errors = [];
  const code = cleanText(req.code).toUpperCase();
  const zh = cleanText(req.zh);
  const en = cleanText(req.en);
  const kind = cleanText(req.kind);
  const source = cleanText(req.source);

  const isDelisted = kind.includes("已下市") || kind.toLowerCase().includes("delisted");
  const isNameOnly = kind.includes("補充中英文名稱") || kind.toLowerCase().includes("name override");
  if (!isDelisted && !isNameOnly) {
    errors.push("Invalid request type. Please select an option from the dropdown.");
  }

  if (!isValidCode(code)) {
    errors.push("Invalid stock code. Must be 4–6 alphanumeric characters and not a warrant.");
  }

  for (const [label, value, maxLen] of [
    ["Chinese name", zh, 40],
    ["English name", en, 80],
  ]) {
    if (!value) continue;
    if (value.length > maxLen) errors.push(`${label} is too long (max ${maxLen} characters).`);
    if (FORMULA_PREFIX.test(value)) errors.push(`${label} must not start with =, +, -, or @.`);
    if (HAS_URL.test(value)) errors.push(`${label} must not contain a URL.`);
    if (!ALLOWED_NAME_CHARS.test(value)) errors.push(`${label} contains unsupported characters.`);
  }

  const verifiedSource = isAllowedSourceUrl(source);
  if (!verifiedSource) {
    errors.push("Source URL must be an https:// link on an official domain (twse.com.tw, tpex.org.tw, tdcc.com.tw, sitca.org.tw, or fsc.gov.tw) without credentials or custom port.");
  }

  if (code && existingOverrides[code]) {
    errors.push("An override for this stock code already exists and cannot be overwritten via issue form.");
  }

  const existing = code ? activeStocks.get(code) : null;
  if (existing && (ACTIVE_MARKETS.has(existing.market) || existing.zh)) {
    if (isDelisted) {
      errors.push("This stock code already exists in market data and cannot be re-added as delisted.");
    }
    if (zh) {
      errors.push("Chinese name of an existing stock comes from official data and cannot be changed via issue form.");
    }
    if (!en) {
      errors.push("For an existing stock, please provide an English name to fill in.");
    } else if (existing.en) {
      errors.push("This stock already has an English name in official data.");
    }
  } else {
    if (isNameOnly) {
      errors.push("This stock code is not in existing market data; choose the delisted stock option instead.");
    }
    if (isDelisted && !zh) {
      errors.push("Chinese name is required for a delisted stock.");
    }
  }

  if (errors.length) return { ok: false, errors };

  const entry = {};
  if (existing && (ACTIVE_MARKETS.has(existing.market) || existing.zh)) {
    entry.en = en;
  } else {
    entry.zh = zh;
    if (en) entry.en = en;
    entry.market = "已下市";
  }

  return { ok: true, code, entry, isDelisted: !existing, source: verifiedSource };
}

export function applyOverride(overrides, code, entry) {
  const next = { ...overrides };
  next[code] = { ...entry };
  const sorted = {};
  for (const key of Object.keys(next).sort()) sorted[key] = next[key];
  return sorted;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const overridesPath = path.join(rootDir, "overrides.json");
  const stocksPath = path.join(rootDir, "data", "tw-stocks.json");
  const resultPath = process.env.RESULT_PATH || path.join(rootDir, ".override-result.json");

  const existingOverrides = fs.existsSync(overridesPath) ? JSON.parse(fs.readFileSync(overridesPath, "utf8")) : {};
  const stocksRaw = fs.existsSync(stocksPath) ? JSON.parse(fs.readFileSync(stocksPath, "utf8")) : [];
  const stockItems = Array.isArray(stocksRaw) ? stocksRaw : Array.isArray(stocksRaw?.items) ? stocksRaw.items : [];
  const activeStocks = new Map(stockItems.map((row) => [cleanText(row.code).toUpperCase(), row]));

  const parsed = parseIssueBody(process.env.ISSUE_BODY ?? "");
  const validation = validateOverrideRequest(parsed, { activeStocks, existingOverrides });

  if (!validation.ok) {
    fs.writeFileSync(resultPath, JSON.stringify({ ok: false, errors: validation.errors }, null, 2), "utf8");
    console.log("Validation failed:", validation.errors.join("; "));
    process.exit(0);
  }

  const updated = applyOverride(existingOverrides, validation.code, validation.entry);
  fs.writeFileSync(overridesPath, `${JSON.stringify(updated, null, 2)}\n`, "utf8");

  const action = validation.isDelisted ? "add delisted stock" : "fill English name";
  const issueNum = cleanText(process.env.ISSUE_NUMBER);
  const title = `chore(overrides): ${action} ${validation.code}`;
  // Wrap user-supplied fields in inline code so @mentions, links, and images cannot render.
  const prBody = [
    issueNum ? `Closes #${issueNum}` : "",
    "",
    `- **Code**: \`${validation.code}\``,
    validation.entry.zh ? `- **Chinese name**: \`${validation.entry.zh}\`` : "",
    validation.entry.en ? `- **English name**: \`${validation.entry.en}\`` : "",
    validation.entry.market ? `- **Market**: \`${validation.entry.market}\`` : "",
    `- **Source**: \`${validation.source}\``,
    "",
    "Please verify the source URL above before merging.",
  ]
    .filter((line, i, arr) => line !== "" || (i > 0 && arr[i - 1] !== ""))
    .join("\n");

  fs.writeFileSync(resultPath, JSON.stringify({ ok: true, code: validation.code, title, body: prBody }, null, 2), "utf8");
  console.log(`Updated overrides.json for ${validation.code}`);
}
