# PostgreSQL 與 MES 自動同步

正式資料庫為 PostgreSQL，預設 `127.0.0.1:5432/postgres`、schema `temp`。服務啟動後不再讀寫 SQLite。舊 SQLite 僅用於一次性遷移與離線備份工具。

## 啟動與遷移

1. 安裝 Node.js 24.11+，執行 `npm ci`。
2. 將 [.env.example](../.env.example) 複製為 `.env`，填入 PostgreSQL 密碼。程式會自動載入專案根目錄 `.env`，已存在的環境變數優先。
3. 有舊資料時，停止舊服務，再執行 `npm run db:migrate -- data/production.sqlite`，最後 `npm start`。全新空資料庫可直接 `npm start`。
4. 正式連線使用 `PGHOST`、`PGPORT`、`PGDATABASE`、`PGUSER`、`PGPASSWORD`、`PGSCHEMA`；`DB_PATH` 不再控制服務資料庫。

遷移先建立包含 WAL 已提交資料的一致性備份，再於 staging 副本升級舊 schema。目標非空且沒有本次遷移標記時拒絕覆寫。帳號、現行設定、生產資料及稽核在同一 PostgreSQL 交易匯入，逐表驗證筆數與 SHA-256 內容，保留帳號雜湊、ID、Session、歷史、權限與稽核。相同來源重跑會回報已遷移，不重複匯入。原始檔及備份保留於本機。

目前設定以 PostgreSQL `site_settings` 為權威；舊全域設定已併入 `site_settings`；封存的舊設定與匯入預覽表由 `011_drop_unused_tables.sql` 刪除。舊 SQLite 原檔及備份不變。權限拆分遷移會把舊管理員原本隱含的功能轉為既有廠區的明確授權，不開放 CSV 匯入或自動授權財務；新一般帳號預設唯讀。升級將舊寫入授權轉成 `issues.write`、撤除已停用的匯入授權，再移除冗餘的 `users.role` 欄位；帳號、廠區角色、有效 Session 與歷史保留。舊每日目標與人員對照在讀取時轉成機種配置或廠區的產線覆寫值；不再提供舊設定欄位的寫入介面。

## 採集與更新時間

唯一業務來源是 `GROUPRECORD`。StationRecord、產線資訊與工單資訊的請求及資料已移除（`010_station_api_only.sql`、`012_group_record.sql`）；OAuth 取 token 保留。

1. 到「設定 → 產線配置」選線，在「來源站點」多選要加總的站點後按「儲存設定」。站點清單只來自 API 的 GROUP_NAME，不能手動新增、刪除或複製；都不勾選代表「未配置」。也可在「基礎資料與班別時間」設定預設產量來源字段，每天 08:00 為未配置的產線自動帶入符合的站點（`mes.sourceKeywords.output`，套用紀錄在 `mes.keywordsApplied`）；預設生產細節站別字段（`mes.sourceKeywords.detail`）寫入各線 `detailGroupIds`。
2. 每條已啟用產線一個工作，每 5 分鐘讀一次目前泰國時間的整點區間（例如 08:20 讀 08:00–09:00）：`mes.factory` → `:MES_FACTORY`；該線 `mesName` → `:LINE_NAME`；不帶 group。每小時前 10 分鐘會再讀上一小時；啟動或中斷後，每次最多補抓 3 個已結束但未在結束 10 分鐘後成功讀過的小時（24 小時內）。手動重新整理只補該日尚未定案的小時。回應中的每個 GROUP_NAME 都保存為站點並顯示在生產細節；`outputGroupIds` 選的站點加總成產線產量。
3. 到「設定 → MES 同步紀錄」（`/settings/mes-sync`），在「API 自動更新間隔（秒）」輸入 1–86400 整數秒，新設定預設 300，按「儲存更新間隔」。讀取需 production.read，修改需 settings.manage 及目前廠區授權；同交易保存設定與 audit。

API 更新設定位於「MES 同步紀錄」最上方，分開顯示已儲存值與未儲存輸入；一般使用者只能查看。正常採集以下次執行時間＝上次成功完成＋已儲存秒數計算。儲存新值會重新計算既有正常工作的時間，已到期者排入執行；執行中的工作完成後使用最新值。手動更新、失敗重試與 429／Retry-After 時間保留，不因修改間隔而延後手動工作或繞過冷卻。排程器每秒掃描，請求另有逐線間隔，因此不是所有產線同秒呼叫；短間隔仍受整輪排隊、逐線間距與回應時間限制。歷史補抓使用獨立的限量流程。畫面刷新秒數獨立保存。

間隔欄位為 `mes.intervals.station`，API 與儲存設定均以 `mes.intervalUnit: "seconds"` 明確標記。PUT 設定若缺少秒數標記、使用舊分鐘單位或輸入非整數，一律拒絕；舊頁面應重新整理取得最新版本。新增的 [003_mes_interval_seconds.sql](../migrations/003_mes_interval_seconds.sql) 只轉換舊分鐘設定、增加設定版本並寫入 audit，不改變既有排程到期時間、業務資料或畫面刷新秒數；既有秒數不再換算。未生產觀察有效期為兩個採集間隔加 20 秒，其他限流及重試時間不變。部署前依既有程序備份，停止舊服務後再啟動新版；不可讓舊版以分鐘讀取已轉換設定，也不可刪除已套用 migration 紀錄來回復。

4. 「重新獲取資料」依配置線序及工站順序排入所選泰國曆日。每條線每個尚未定案的小時一次請求，回傳所有站點；同一小時重讀時整段替換，其他小時保留。重複點擊合併同輪工作，限流、租約及 429 冷卻不繞過。
5. 「更新清單」、一般使用者的更新畫面及頁面自動刷新只讀 DB，不向上游發請求。同步結果、查詢歷史、原始產量和技術明細都集中在同步紀錄頁，可搜尋、多選產線、篩選狀態及點欄位排序。

每 5 分鐘對每條線送一次 GROUPRECORD（`/{MES_FACTORY}/GROUPRECORD/LINE_NAME/{LINE_NAME}/START_TIME/{START_TIME}/END_TIME/{END_TIME}`，時間為泰國時間 `YYYY-MM-DD HH:00`），範圍是目前整點小時（08:20 → 08:00–09:00），回傳該線所有站點（GROUP_NAME）。每小時前 10 分鐘也重抓上一小時；重啟或斷線後，當天（泰國日期）所有尚未在結束 10 分鐘後成功讀取的小時於同一輪全部補抓，更早的 24 小時內小時每輪最多補 3 個。每次讀取後，產線只保留 API 回報過的站點（GROUP_NAME）。每個站點每天一份快照（`mes_snapshots`，identity 為站點 ID）。站點清單只來自 API 回傳的 GROUP_NAME；總覽以勾選的產量來源站點加總，生產細節列出所有站點。

總覽每條線的展開區另有「重新採集本線資料」，會送出 `{date,line,shift}`。後端從本廠區配置解析該線的 MES 名稱，依既有生產日歸屬取得必要曆日；相同範圍重複點擊共用工作，不跨廠區或擴大到其他線。沿用既有 `mes_sync_jobs`，新增的 [004_mes_line_refresh.sql](../migrations/004_mes_line_refresh.sql) 僅增加 `refresh_dates`、`refresh_failed` 兩欄及陣列型別約束，不改既有快照或設定。每讀完一個小時即保存，重啟後只讀尚未定案的小時；任一小時失敗會標示本次重新整理失敗，已保存的小時保留。單線操作寫入既有 audit，詳細執行訊息仍集中在 MES 同步紀錄。

部署前使用 `npm run db:backup` 保存 PostgreSQL schema，再依原程序重啟或執行 migration；已套用的舊 migration 不重寫。如需回復程式，可使用前一版並保留這兩個新增欄位，不必刪欄或刪歷史。需還原資料時先停所有 worker，再按本文件原有備份／還原程序操作。

``
GET /DET_HP/GROUPRECORD/LINE_NAME/CDS3-01/START_TIME/2026-12-21%2008%3A00/END_TIME/2026-12-21%2009%3A00
``

沒有額外維護一份採集線清單。顯示名稱與明確 MES 查詢名稱分開，不能用同名猜路由；排程執行前再次核對目前配置。

HTTP 400 仍視為請求失敗，不能直接當成零產量或查無資料。相同產線、站點查前一天成功而當天回 400，並不足以證明 API 的無資料契約；需要上游確認。MES 同步紀錄的結果摘要直接列出安全的 HTTP 狀態碼，細節保留查詢與歷史。總覽的已配置來源來自已儲存設定，即使當天尚無快照或採集失敗，也不能誤顯示為未配置；失敗不會產生零產量或未生產告警。

## OAuth 2.0 與環境變數

認證保存在環境或既有本機設定，前端不填 Token／Secret。既有有效設定不需重新產生。

```dotenv
MES_BASE_URL=https://mfg-apim-gateway-th.deltaww.com/DETMFGAPI/BP3_AE/v1/api
MES_OAUTH_TOKEN_URL=<實際 token URL>
MES_OAUTH_CLIENT_ID=<實際 client ID>
MES_OAUTH_CLIENT_SECRET=<實際 client secret>
MES_OAUTH_SCOPE=<供應商要求的 scope；不需要則留空>
MES_OAUTH_CLIENT_AUTH=client_secret_basic
MES_MIN_REQUEST_INTERVAL_MS=6500
```

`MES_OAUTH_CLIENT_AUTH` 使用 `client_secret_basic`（預設）或 `client_secret_post`（表單），須與供應商或 Postman 一致。快到期會更新 token；401 後重取並重試一次，失敗停止該請求。TLS 驗證、逾時、回應大小及分頁上限照常保留。Secret、Authorization 和 token 不寫入 DB、畫面或紀錄；更改環境設定後重啟服務。

回應格式固定為 `{ RESULT: "OK", MESSAGE: [...] }`，欄位 LINE_NAME、GROUP_NAME、MO_NUMBER、MODEL_NAME、PASS_QTY、FAIL_QTY、REPASS_QTY、REFAIL_QTY、LASTDATE；不再讀取 `MES_MAPPING_JSON`。

```json
{
  "station": {
    "confirmed": true,
    "recordsPath": "$",
    "datePath": "WORK_DATE",
    "sectionPath": "SECTION",
    "timestampPath": "LASTDATE",
    "timestampTimeZone": "Asia/Bangkok",
    "mode": "section-quantity",
    "quantityPath": "PASS_QTY",
    "failPath": "FAIL_QTY",
    "repassPath": "REPASS_QTY",
    "refailPath": "REFAIL_QTY",
    "moPath": "MO_NUMBER",
    "modelPath": "MODEL_NAME",
    "linePath": "LINE_NAME",
    "groupPath": "GROUP_NAME",
    "pagination": false
  }
}
```

實際環境變數是單行 JSON。回應有分頁時必須依實際契約設定 pageParam、nextPagePath 等欄位，不能因未知分頁而宣稱資料完整；完整驗證後才取代有效來源。

## 數量、手動目標與告警

唯一時段識別為日期／產線／站點／工單／機種／SECTION。相同鍵重抓不重複累加，數量更正會更新，缺少舊時段仍保留並註記來源狀態。同批相同鍵數值衝突時拒絕採用衝突值。

實績只加 PASS_QTY；不良、重工合格及重工不良分開保存。半小時時段按 SECTION 合併成整點小時，不把整段數量搬到 LASTDATE 所在小時。空陣列、HTTP 失敗與缺欄位不等於零。

每日目標只由「產線配置」手動輸入，空白為未配置，0 有效。有效生產分鐘分配目標，排除休息。每個機種獨立套用完整產線手動目標並顯示虛線；例如產線 400，兩個機種各 400，彙總為 800。各機種不跨站重複加總目標。舊 API 來源旗標不再阻擋手動值。

停滯告警比較前後兩筆有效且成功保存的數量。每機種 observations 保存 observationStartedAt、lastIncreaseAt、comparedAt、observedAt、expiresAt；第一筆 comparedAt 為空，不告警，第二筆起才確認比較。原有時段增加（包含結束後更新）或近期新增時段有產量，以本次成功採集時間重置未生產秒數；相同數量、只有 LASTDATE 改變及減量更正不重置。第一次補回已結束舊時段不代表目前增產。持續無增量才依既有門檻與閃爍設定判斷；增量只清除停滯告警，其他告警獨立判斷。每時段 lastIncreaseAt 仍保留來源事實時間供歷史使用，不能代替採集比較時鐘。空回應不更新觀察時間，失敗時停用停滯判斷；失敗後恢復或超過兩個採集間隔加 20 秒的容限時重新建立基準，不把中斷算作停產。重啟延續資料庫中的有效比較基準，舊快照缺少 comparedAt 時等待新採集完成比較。休息不計秒數；尚未生產、停用或班次結束不觸發生產告警；設定未完成不另外告警。

## 保存與安全

- mes_sync_jobs：只允許 station 類型；舊 line／mo 工作與資料已由 `010_station_api_only.sql` 刪除。
- mes_snapshots、mes_sync_attempts：保留來源曆日、最新版本、完整時段、成功／失敗及安全錯誤碼。`mes_snapshot_history` 已由 `013_lean_settings.sql` 移除（只寫不讀、佔用最大）；同一 migration 清除設定中的刪除墓碑、未引用的 `site_rows` 與 8 天前的同步嘗試紀錄，並新增 `site_settings.revision`，伺服器只在 revision 改變時才重新讀取設定。
- 已刪除不再使用的表（`011_drop_unused_tables.sql`）：`archived_app_settings`、`archived_import_previews`、`mes_line_orders`、`mes_station_orders`、`production_adjustments`、`record_revisions`。
- site_settings：設定權威，唯一更新間隔為 mes.intervals.station（整數秒），mes.intervalUnit 為 seconds；手動數值、站點、路由及人員保留。
- GET /api/records、GET /api/export、GET /api/production/analysis：從 DB 讀取同一份來源計算，不觸發外部請求。
- POST /api/mes/sync：經權限檢查排入工作；GET /api/mes/refresh 查詢同廠區進度。
- GET /api/mes/status、GET /api/mes/history：只回傳現行 GROUPRECORD 清單及歷史，不回傳憑證或任意錯誤內文。

本次不新增資料表、不改已套用 migration、不刪除歷史。啟動時移除退役設定旗標及舊更新間隔；保留現有手動值與帳號設定。停止／重新啟動方式見 [README](../README.md)。

## 備份、驗證與測試

需要清除指定廠區的目前產線人員分配時，先停止服務，使用 `node scripts/reset-line-staffing.mjs SITE_ID` 預覽，再加 `--apply` 明確套用。工具只清空該廠區的早班、晚班、負責人與舊版分配來源，保留名冊、配置及歷史報表。在同一交易內備份原設定、提高設定版本並寫入稽核；舊草稿不能重新帶回清除前的分配。

套用結果會回傳備份 ID。停機後以 `node scripts/reset-line-staffing.mjs SITE_ID --restore BACKUP_ID` 預覽還原，再加 `--apply`。還原只恢復分配，版本持續增加；若產線、名冊或 API 身分已變更，工具拒絕自動還原，需先核對備份。還原前也會備份當前設定。

```sh
npm run db:verify
npm run db:backup
npm run db:restore -- data/backups/指定備份.dump --offline
npm run check
npm run test:browser
```

備份為 `pg_dump` custom 格式，只包含設定 schema。還原前必須停止所有服務；工具會先備份現有 schema，再以單一交易還原。可用 `PG_BIN` 指定 `pg_dump`／`pg_restore` 所在目錄；Windows 亦會搜尋 PostgreSQL 安裝目錄。

測試必須先指定獨立的 `test_` 資料庫，內部再建立並清理 `bp_test_*` schema；不得使用應用資料庫。舊 SQLite migration 測試仍驗證離線相容流程；正式程式不載入該引擎。PostgreSQL 相容介面將原有同步交易交由 pg worker 執行，保留既有版本檢查與原子寫入；這個相容介面仍會阻塞 HTTP 主執行緒，並非完整非同步改寫。MES 使用獨立 worker／連線池，避免排程與既有同步交易互相等待。
