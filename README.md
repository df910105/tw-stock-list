# tw-stock-list

每日自動更新的台灣上市（TWSE）、上櫃（TPEx）與興櫃（ESB）證券清單（含 ETF／ETN／REITs／特別股／TDR，已濾除權證），提供中英文名稱、市場、類型與官方每日收盤價。零第三方套件、純靜態輸出，可直接給 Google Sheets `IMPORTDATA` 或靜態 JSON API 使用。

> [English version below](#english)

## 輸出檔案

- `data/tw-stocks.csv` — 標準 UTF-8 CSV（`code,zh_name,en_name,market,close,price_date,type`）
- `data/tw-stocks-sheets.csv` — Google Sheets `IMPORTDATA` 專用 CSV：所有代號加上 `T` 前綴（如 `T0050`、`T006208`），避免 `IMPORTDATA` 自動吃掉開頭的 `0`（例如把 `006208` 富邦台50 變成 `6208` 日揚）
- `data/tw-stocks.json` — JSON 格式（`{ updated, count, items }`），適合網頁或程式直接讀取

## 資料來源與授權

本專案程式碼採 MIT License；市場資料取自臺灣證券交易所（TWSE）與證券櫃檯買賣中心（TPEx）官方 OpenAPI，依「政府資料開放授權條款」標示出處：

- TWSE OpenAPI：`t187ap03_L`、`STOCK_DAY_ALL`
- TPEx OpenAPI：`mopsfin_t187ap03_O`、`tpex_mainboard_daily_close_quotes`、`mopsfin_t187ap03_R`、`tpex_esb_latest_statistics`

防呆與保留機制：
- 當日無成交（空值、`---`、`0`）自動沿用前一次收盤價與原本的股價日期。
- 若曾出現的標的日後下市或合併，自動保留原中英文名稱與最後收盤價，並將市場改標為 `已下市`；歷史已下市代號或自訂名稱可寫在 `overrides.json`。
- 每個市場皆有筆數、保留率與當日新價覆蓋率檢查，若官方 API 異常會拒絕覆蓋舊檔。

## Google Sheets 使用方式

### 方式一：獨立分頁（一次匯入 A:G 共 7 欄）

在 `A1` 貼上：

```excel
=LET(
  raw, IMPORTDATA("https://raw.githubusercontent.com/df910105/tw-stock-list/main/data/tw-stocks-sheets.csv"),
  c, INDEX(raw,,1),
  HSTACK(
    ARRAYFORMULA(IF(REGEXMATCH(c, "^T[0-9]"), MID(c, 2, 20), c)),
    CHOOSECOLS(raw, 2, 3, 4, 5, 6, 7)
  )
)
```

### 方式二：保留 D 欄為現價（適用於現有股票管理表）

若原本的試算表由 `D` 欄（`D3` 起）計算現價，可將匯入拆成 `A:C`（代號、名稱、英文名稱）與 `E:H`（市場、收盤價、股價日期、類型）：

- `A1`：
  ```excel
  =LET(
    raw, IMPORTDATA("https://raw.githubusercontent.com/df910105/tw-stock-list/main/data/tw-stocks-sheets.csv"),
    c, INDEX(raw,,1),
    HSTACK(
      ARRAYFORMULA(IF(REGEXMATCH(c, "^T[0-9]"), MID(c, 2, 20), c)),
      CHOOSECOLS(raw, 2, 3)
    )
  )
  ```
- `E1`：
  ```excel
  =CHOOSECOLS(IMPORTDATA("https://raw.githubusercontent.com/df910105/tw-stock-list/main/data/tw-stocks-sheets.csv"), 4, 5, 6, 7)
  ```
- `D3`（向下填滿：上市優先使用 `GOOGLEFINANCE` 並以收盤價為備用，上櫃／興櫃直接讀取收盤價）：
  ```excel
  =IF(E3="上市", IFERROR(GOOGLEFINANCE("TPE:"&A3, "price"), F3), F3)
  ```

注意事項：
- 請將「股價日期」欄（方式一為 `F` 欄、方式二為 `G` 欄）格式設為**日期**（`yyyy-mm-dd`），否則 Google Sheets 可能顯示為數字序號。
- `A` 欄代號一律為純文字（保留 `0050`、`006208` 等開頭 `0`）。若交易紀錄的代號欄存成數字，查表時請改用 `TO_TEXT(...)` 或將該欄設為純文字格式。

## 補充已下市股票或 ETF 英文名稱

- 點擊 GitHub 的 **Issues → New issue → 補充已下市股票或名稱**，填入代號、名稱與 `https://` 來源證明網址。
- 腳本驗證格式通過後會自動建立 Pull Request，維護者確認來源並合併後即會自動重建 CSV／JSON（注意：若送出者編輯 Issue，既有 PR 內容也會同步更新，合併前請重新確認 Files changed）。

## 本機執行與測試

```bash
node --test tests/*.test.mjs
node scripts/build.mjs
```

---

<a id="english"></a>

## English

Daily Taiwan stock list (TWSE 上市, TPEx 上櫃, and Emerging 興櫃 — including ETFs, ETNs, REITs, preferred shares, and TDRs; excluding warrants) with bilingual names, security types, and official daily closing prices. Built with zero third-party dependencies for Google Sheets `IMPORTDATA` and static JSON consumers.

### Outputs

- `data/tw-stocks.csv` — Standard UTF-8 CSV (`code,zh_name,en_name,market,close,price_date,type`)
- `data/tw-stocks-sheets.csv` — Google Sheets `IMPORTDATA`-safe CSV where every stock code is prefixed with `T` (e.g. `T0050`, `T006208`) so `IMPORTDATA` never strips leading zeros (preventing `006208` from turning into `6208`)
- `data/tw-stocks.json` — JSON object (`{ updated, count, items }`) containing all symbols

### Official Data Sources & Attribution

Code is licensed under MIT. Market data is fetched from the official public OpenAPIs of Taiwan Stock Exchange (TWSE) and Taipei Exchange (TPEx) under Taiwan's Open Government Data License (政府資料開放授權條款):

- TWSE OpenAPI: `t187ap03_L`, `STOCK_DAY_ALL`
- TPEx OpenAPI: `mopsfin_t187ap03_O`, `tpex_mainboard_daily_close_quotes`, `mopsfin_t187ap03_R`, `tpex_esb_latest_statistics`

Safeguards:
- When a symbol has no trades on a given day (empty, `---`, or `0`), the build carries forward the previous closing price and keeps its original `price_date`.
- Previously listed symbols that disappear from live APIs are preserved with `market: "已下市"` so historical lookups stay intact. Additional delisted symbols or custom names can be defined in `overrides.json`.
- Per-market minimum row counts, retention ratios, and fresh-price coverage checks prevent partial API outages from overwriting good data.

### Google Sheets Usage

#### Option 1: Standalone sheet (all 7 columns in `A:G`)

Paste into `A1`:

```excel
=LET(
  raw, IMPORTDATA("https://raw.githubusercontent.com/df910105/tw-stock-list/main/data/tw-stocks-sheets.csv"),
  c, INDEX(raw,,1),
  HSTACK(
    ARRAYFORMULA(IF(REGEXMATCH(c, "^T[0-9]"), MID(c, 2, 20), c)),
    CHOOSECOLS(raw, 2, 3, 4, 5, 6, 7)
  )
)
```

#### Option 2: Drop-in replacement keeping Column D for live prices

If your existing portfolio sheet reads live prices from Column D (`D3+`), split the import so `A:C` holds `代號, 名稱, 英文名稱` and `E:H` holds `市場, 收盤價, 股價日期, 類型`:

- In `A1`:
  ```excel
  =LET(
    raw, IMPORTDATA("https://raw.githubusercontent.com/df910105/tw-stock-list/main/data/tw-stocks-sheets.csv"),
    c, INDEX(raw,,1),
    HSTACK(
      ARRAYFORMULA(IF(REGEXMATCH(c, "^T[0-9]"), MID(c, 2, 20), c)),
      CHOOSECOLS(raw, 2, 3)
    )
  )
  ```
- In `E1`:
  ```excel
  =CHOOSECOLS(IMPORTDATA("https://raw.githubusercontent.com/df910105/tw-stock-list/main/data/tw-stocks-sheets.csv"), 4, 5, 6, 7)
  ```
- In `D3` (keep `GOOGLEFINANCE` for listed stocks with closing-price fallback; use official closing prices for OTC and Emerging):
  ```excel
  =IF(E3="上市", IFERROR(GOOGLEFINANCE("TPE:"&A3, "price"), F3), F3)
  ```

Notes:
- Format the `股價日期` column (`F` in Option 1, `G` in Option 2) as **Date** (`yyyy-mm-dd`), otherwise Google Sheets may display it as a serial number.
- Column A is always text (so `0050` and `006208` keep their leading zeros). If your transaction sheet stores numeric codes like `2330` as numbers, wrap the lookup key in `TO_TEXT(...)` or format the code column as Plain Text.

### Contributing Overrides

- Open **Issues → New issue → Add delisted stock or name override** and provide the stock code, name, and an `https://` source URL.
- Once format checks pass, GitHub Actions automatically opens a Pull Request updating `overrides.json`. Merging it triggers an automatic rebuild of `data/` (note: editing the issue updates the open PR, so always re-check Files changed before merging).

### Local Development

```bash
node --test tests/*.test.mjs
node scripts/build.mjs
```
