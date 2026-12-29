# tw-stock-list

Daily Taiwan stock list (TWSE 上市, TPEx 上櫃, and Emerging 興櫃 — including ETFs, excluding warrants) with bilingual names and official daily closing prices, built with zero third-party dependencies for Google Sheets `IMPORTDATA` and static JSON consumers.

## Outputs

- `data/tw-stocks.csv` — Standard UTF-8 CSV (`code,zh_name,en_name,market,close,price_date,type`)
- `data/tw-stocks-sheets.csv` — Google Sheets `IMPORTDATA`-safe CSV where every stock code is prefixed with `T` (e.g. `T0050`, `T006208`) so `IMPORTDATA` never strips leading zeros (preventing `006208` from turning into `6208`)
- `data/tw-stocks.json` — JSON object (`{ updated, count, items }`) containing all symbols

## Official Data Sources & Attribution

Data is fetched from the official public OpenAPIs of Taiwan Stock Exchange (TWSE) and Taipei Exchange (TPEx) under Taiwan's Open Government Data License (政府資料開放授權條款):

- TWSE OpenAPI: `t187ap03_L`, `STOCK_DAY_ALL`
- TPEx OpenAPI: `mopsfin_t187ap03_O`, `tpex_mainboard_daily_close_quotes`, `mopsfin_t187ap03_R`, `tpex_esb_latest_statistics`

When a symbol has no trades on a given day (empty, `---`, or `0`), the build carries forward the previous closing price and keeps its original `price_date`. Optional custom names can be added in `overrides.json`.

## Google Sheets Usage

### Option 1: Standalone sheet (all 7 columns in `A:G`)

Paste into `A1`:

```excel
=LET(
  raw, IMPORTDATA("https://raw.githubusercontent.com/<owner>/tw-stock-list/main/data/tw-stocks-sheets.csv"),
  c, INDEX(raw,,1),
  HSTACK(
    ARRAYFORMULA(IF(REGEXMATCH(c, "^T[0-9]"), MID(c, 2, 20), c)),
    CHOOSECOLS(raw, 2, 3, 4, 5, 6, 7)
  )
)
```

### Option 2: Drop-in replacement keeping Column D for live prices

If your existing portfolio sheet reads live prices from Column D (`D3+`), split the import so `A:C` holds `代號, 名稱, 英文名稱` and `E:H` holds `市場, 收盤價, 股價日期, 類型`:

- In `A1`:
  ```excel
  =LET(
    raw, IMPORTDATA("https://raw.githubusercontent.com/<owner>/tw-stock-list/main/data/tw-stocks-sheets.csv"),
    c, INDEX(raw,,1),
    HSTACK(
      ARRAYFORMULA(IF(REGEXMATCH(c, "^T[0-9]"), MID(c, 2, 20), c)),
      CHOOSECOLS(raw, 2, 3)
    )
  )
  ```
- In `E1`:
  ```excel
  =CHOOSECOLS(IMPORTDATA("https://raw.githubusercontent.com/<owner>/tw-stock-list/main/data/tw-stocks-sheets.csv"), 4, 5, 6, 7)
  ```
- In `D3` (keep `GOOGLEFINANCE` for listed stocks with closing-price fallback; use official closing prices for OTC and Emerging):
  ```excel
  =IF(E3="上市", IFERROR(GOOGLEFINANCE("TPE:"&A3, "price"), F3), F3)
  ```

Notes:
- Format the `股價日期` column (`F` in Option 1, `G` in Option 2) as **Date** (`YYYY-MM-DD`), otherwise Google Sheets may display it as a serial number.
- Column A is always text (so `0050` and `006208` keep their leading zeros). If your transaction sheet stores numeric codes like `2330` as numbers, wrap the lookup key in `TO_TEXT(...)` or format the code column as Plain Text.

## Local Development

```bash
node --test tests/build.test.mjs
node scripts/build.mjs
```
