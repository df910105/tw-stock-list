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
const CONTROL_CHARS = /[\u0000-\u001F\u007F]/;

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

export function validateOverrideRequest(req) {
  const errors = [];
  const code = cleanText(req.code).toUpperCase();
  const zh = cleanText(req.zh);
  const en = cleanText(req.en);
  const kind = cleanText(req.kind);
  const source = cleanText(req.source);

  const isDelisted = kind.includes("已下市") || kind.toLowerCase().includes("delisted");
  const isNameOnly = kind.includes("補充中英文名稱") || kind.toLowerCase().includes("name override");
  if (!isDelisted && !isNameOnly) {
    errors.push("Invalid request type. Please use the dropdown in the issue form.");
  }

  if (!isValidCode(code)) {
    errors.push(`Invalid stock code "${code}". Must be 4–6 alphanumeric characters and not a warrant.`);
  }

  for (const [label, value, maxLen] of [
    ["Chinese name", zh, 40],
    ["English name", en, 80],
  ]) {
    if (!value) continue;
    if (value.length > maxLen) errors.push(`${label} is too long (max ${maxLen} characters).`);
    if (CONTROL_CHARS.test(value) || value.includes("\n")) errors.push(`${label} must be a single line without control characters.`);
    if (FORMULA_PREFIX.test(value)) errors.push(`${label} must not start with =, +, -, or @.`);
  }

  if (isDelisted && !zh) {
    errors.push("Chinese name is required for a delisted stock.");
  }
  if (isNameOnly && !zh && !en) {
    errors.push("Provide at least a Chinese name or an English name.");
  }

  let parsedUrl = null;
  try {
    parsedUrl = new URL(source);
  } catch {
    // Handled below
  }
  if (!parsedUrl || parsedUrl.protocol !== "https:" || !parsedUrl.hostname.includes(".")) {
    errors.push("Source URL must be a valid https:// link.");
  }

  if (errors.length) return { ok: false, errors };

  const entry = {};
  if (zh) entry.zh = zh;
  if (en) entry.en = en;
  if (isDelisted) entry.market = "已下市";

  return { ok: true, code, entry, isDelisted, source: parsedUrl.href };
}

export function applyOverride(overrides, code, entry) {
  const next = { ...overrides };
  next[code] = { ...(next[code] ?? {}), ...entry };
  const sorted = {};
  for (const key of Object.keys(next).sort()) sorted[key] = next[key];
  return sorted;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const overridesPath = path.join(rootDir, "overrides.json");
  const resultPath = process.env.RESULT_PATH || path.join(rootDir, ".override-result.json");

  const parsed = parseIssueBody(process.env.ISSUE_BODY ?? "");
  const validation = validateOverrideRequest(parsed);

  if (!validation.ok) {
    fs.writeFileSync(resultPath, JSON.stringify({ ok: false, errors: validation.errors }, null, 2), "utf8");
    console.log("Validation failed:", validation.errors.join("; "));
    process.exit(0);
  }

  const current = fs.existsSync(overridesPath) ? JSON.parse(fs.readFileSync(overridesPath, "utf8")) : {};
  const updated = applyOverride(current, validation.code, validation.entry);
  fs.writeFileSync(overridesPath, `${JSON.stringify(updated, null, 2)}\n`, "utf8");

  const action = validation.isDelisted ? "add delisted stock" : "update name override";
  const issueNum = cleanText(process.env.ISSUE_NUMBER);
  const title = `chore(overrides): ${action} ${validation.code}`;
  const prBody = [
    issueNum ? `Closes #${issueNum}` : "",
    "",
    `- **Code**: \`${validation.code}\``,
    validation.entry.zh ? `- **Chinese name**: ${validation.entry.zh}` : "",
    validation.entry.en ? `- **English name**: ${validation.entry.en}` : "",
    validation.entry.market ? `- **Market**: ${validation.entry.market}` : "",
    `- **Source**: ${validation.source}`,
    "",
    "Please verify the source link above before merging.",
  ]
    .filter((line, i, arr) => line !== "" || (i > 0 && arr[i - 1] !== ""))
    .join("\n");

  fs.writeFileSync(resultPath, JSON.stringify({ ok: true, code: validation.code, title, body: prBody }, null, 2), "utf8");
  console.log(`Updated overrides.json for ${validation.code}`);
}
