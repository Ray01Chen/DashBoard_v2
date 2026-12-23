# 生產資料、來源追溯與開發

## 實際架構

本專案是 Node.js HTTP server、ES modules JavaScript 前端與 PostgreSQL，沒有 Next.js、React、TypeScript、Swagger 或 OpenAPI 設定。本次不新增框架、ORM 或圖表套件。安裝、啟動及既有 RBAC 見 [README](../README.md)、[多廠區操作](./MULTI_SITE.md)。

資料流程：MES OAuth → 獨立同步 worker → 原始快照／版本／嘗試紀錄 → 共用分析 read model → 小時表格、看板、匯出及生產細節圖表。頁面不直接請求外部 MES。API 回應先驗證，失敗不清空前次快照。

## 設定與操作

- **主資料與班別時間**：維護產線、職務及班表。站點清單唯讀，列出 API 回報的所有 GROUP_NAME（`config.stations` 由伺服器依 `mes.lines[].groups` 產生），可排序及捲動。預設產量來源與生產細節站別字段（`mes.sourceKeywords`）一次新增一個，最多 50 個、每個 60 字。沒有 Model 清單或手動配對，機種使用 API 資料。
- **產線排序**：產線順序以「系統設定 → 基礎資料 → 產線清單」為準：拖曳 ⠿ 或按 A–Z／Z–A 調整後按「儲存設定」，全站共用。生產總覽依此順序排列，今天（08:00 起）沒有產量的產線排在最後；不再有個人「清單排序」。
- **MES 同步紀錄**（設定選單，`/settings/mes-sync`）：集中顯示清單、時間、結果摘要、篩選排序、分頁歷史與來源明細。「更新清單」只讀 DB；管理員可調整唯一的 GROUPRECORD 間隔，並按「重新獲取資料」依配置順序重抓所選來源曆日。一般使用者唯讀；寫入沿用原有權限、交易、audit、租約及限流。操作見 [更新時間與手動重抓](./MES_POSTGRES.md#調整更新時間與手動重抓)。
- **產線日目標**：整併到產線配置，目標只由手動輸入。`lineTargetOverrides` 保存明確的手動目標；留空為未配置，0 有效，舊值衝突不自動加總或選第一個值。預覽全日／早晚班的目標、計畫 UPH 和有效工時。同線每個機種都各自使用完整產線目標；例如產線 400，兩個機種都各是 400。手動目標按生產分鐘及已勾選「計入目標」的休息分鐘分配；未勾選的休息目標為 0，全天目標總額不變。休息仍不計入有效生產工時及停滯告警計時。產線參考虛線不要求每機種都有獨立目標。
- **產線配置**：依序為產線選擇、每日目標、來源站點（`outputGroupIds` 多選）、人員顯示，下方列出該線 API 站點並標示計入產量與細節預設。不設定站點排序與職務。人員只透過 `staffingFor` 讀取本線現有配置，既有人員配置頁是唯一修改入口。
- **站點來源**：產線站點只來自 GROUPRECORD 的 GROUP_NAME，不能手動新增、刪除或複製；`mes.lines[].outputGroupIds` 保存要加總的產量來源站點。
- **字段套用**：背景同步在生產日（08:00 起）第一次執行或字段變更時呼叫 `applySourceKeywords`：產量來源只填入 `outputGroupIds` 為空的線並記錄 `outputPreset`；細節預設 `detailGroupIds` 每次重算。手動改選來源會清除 `outputPreset`。比對用 `foldKeyword`（NFKC、小寫、去除空白與 `-_./`）後做子字串比對。
- **儲存**：前端直接 PUT 草稿並使用回應作為已儲存設定；`errConfigConflict` 時讀取最新設定合併重試三次。`mergeMesSettings` 只接受可編輯欄位（啟用、間隔、字段及各線名稱／來源），站點群組與套用紀錄由伺服器保存。設定不再保存刪除墓碑；2,000 筆限制作用於現行配置，歷史紀錄靠 `row_snapshot` 保留。
- **產線人員**：分配頁只選產線，包含尚無 Model 的產線。`lineStaffingOverrides` 保存明確選定的產線人員，優先於舊 Model 配置；新機種同樣套用。舊配置有差異時要求管理員明確選擇，原始配置及歷史快照保留。
- **生產細節**：從生產總攬點擊各線進入（無獨立選單），預設顯示該線 `detailGroupIds` 的站點，沒有預設時不顯示站點數據。在既有明細表下方查看每小時產量、趨勢與工單資訊。共用日期、產線、工單、機種、工站與小時篩選；保留缺值與目標說明。原始 API 紀錄、同步異常與來源追溯集中在 MES 同步紀錄的「來源資料與技術明細」，原始紀錄每頁最多 200 筆。

- **整線採集**：GROUPRECORD 一次回傳整條線所有站點（GROUP_NAME），所以每個啟用且有效的站點都會採集（`collectionGroups`）；沒有逐站採集開關。站點由 API 自動新增，API 不再回報的站點在有資料的產線上會被移除。
- **工站明細**：`productionAnalysis` 預設列出所有站點，計入產量的站點（`outputGroupIds`）標示「計入產量」；產線總量只加總這些站點，不勾選即「未配置」，不再以名稱猜測 Packing 站。匯出維持只列計入產量的站點。

前端人工填報及匯入仍關閉；歷史相容的後端 API 保留。同步異常集中在 MES 同步紀錄，生產細節保留業務資料狀態，沒有新增品質分析或全域告警。

### 匯入產線／站點對應

隨附 `data/mes-routing.csv` 從 Distinct_Result.xlsx 保留原始 LINE_NAME／MES_GROUP，共 17 條產線、46 種站點、339 筆對應。原始 XLSX 或此 CSV 均可匯入；不依賴開發者的 Downloads 路徑。檔案沒有廠別欄位，必須先確認明確的 Site ID，不能跨廠猜測產線。

若只要補齊站點主清單與候選來源，使用 `--catalog-only`。它保留所有現有產線、配置群組、職務、站點順序、產量來源與業務資料；不自動將 339 組來源對應設為啟用的產線配置。候選來源存於 `mesCatalog.stationRoutes`，提供完整站點清單及尚未發現站點產線的複製來源，後續同步會保留。

```powershell
node scripts/import-mes-routing.mjs 1 data/mes-routing.csv --catalog-only
# 先備份並停止服務，核對目標廠區及預覽後套用；完成後重啟服務。
node scripts/import-mes-routing.mjs 1 data/mes-routing.csv --catalog-only --apply
```

```powershell
# 先預覽；1 僅為 Site ID 範例，請換成確認過的目標廠區。
node scripts/import-mes-routing.mjs 1 data/mes-routing.csv
# 如預覽指出缺少產線，明確加上 --create-lines 可新增。
# 確認預覽後，停止服務，再套用並重新啟動。
node scripts/import-mes-routing.mjs 1 data/mes-routing.csv --apply
```

命令在同一交易中保存原 config 至 `mes_configuration_backups`、更新版本並寫入 `security_audit`。未列入的站點及所有生產歷史均保留；重複匯入相同對應不新增資料。若需回復，停止服務，依目標 Site 的備份核對當前版本與後續設定變更，由管理員回復 config 並增加版本後重新啟動；不要直接覆蓋後續修改。匯入新增產線不會自動建立虛構 Model 或生產資料。

生產總覽的數字模式可選「時段／每日／目前累計」。目前累計使用所選生產日白班加晚班截至目前已開始小時的目標與實績，即使上方切到單一班次也保留完整生產日累計；跨午夜接續，不在 00:00 歸零。各產線依自己的班表決定時段。每日顯示完整兩班目標，目前累計排除未來時段；當前小時目標採該小時完整目標。選擇歷史日期則累計至該生產日結束，未來日期保持缺值。

## 實際欄位與限制

唯一上游業務端點為 GROUPRECORD：每條線、每個泰國時間整點小時一次請求，回傳所有站點（GROUP_NAME）；保存時記錄 WORK_DATE（泰國曆日）與 SECTION（小時區間），PASS_QTY 為實績；FAIL_QTY／REPASS_QTY／REFAIL_QTY 分別保存，MO_NUMBER／MODEL_NAME 提供身分。LASTDATE 不用來移動整段數量。LINE_NAME／GROUP_NAME 須與配置路由一致。沒有工單或產線補充查詢、母工單／流程／說明欄位或 API 目標。

## 共用計算

### 異常清單與總覽篩選

「設定 → 基礎資料」的「異常清單」只提供圖片上傳與名稱輸入，以及新增／刪除／儲存。上傳 PNG、JPG、WebP（上限 2 MB），立即預覽後按「儲存設定」保存；尚未上傳時顯示中性空白佔位，不提供內建圖示選單。上傳圖片轉成 96 × 96 PNG 縮圖，各使用位置統一以 24 × 24 顯示，保持原比例、不拉伸。名稱依管理員輸入，不必填翻譯。既有圖示、翻譯與事件快照保留供歷史查閱；已發生事件不因清單移除而遺失文字。

產量依既有 MES 整理與計算流程取得；總覽、細節、每小時／累計圖表、數字表及匯出均不接受或計入手動增減量。缺資料補零、目標、時段歸屬、去重與告警規則維持原有邏輯。歷史調整資料表及紀錄保留，不再讀入計算或顯示。

「異常紀錄」獨立提供異常新增與歷史查閱。上方「新增異常」將記錄對象、日期／時段、選擇異常排在同一欄位列；異常可多選，先儲存即可，不要求說明。下方直接列出每筆紀錄，可在各自的「異常說明」單行欄位輸入，並按右側「儲存」；多選異常各自一筆、說明不共用。保存後同步更新總覽產線下拉、每小時／累計產量表等對應事件，不需重新採集。說明採樂觀鎖，若其他人已修改則拒絕覆寫並保留輸入。表格仍列出對象、時段、圖示／名稱、建立人與時間及撤銷操作。區塊保留足夠內距與欄位間距，窄螢幕在表格內捲動；背景刷新保留未送出的輸入、勾選與捲動位置。撤銷後保留原列、撤銷人與時間，後端同步寫入 audit。撤銷事件不再顯示於產量表、總覽 ICON 或有效異常篩選。總覽圖示排列在值班人員之前，與人員名稱間距 14 px，依發生時間排序；懸停或聚焦查看時間與文字，點選展開完整說明，無人員時仍顯示圖示。

生產總覽的非產線資訊集中在「分組總覽」一列：標題旁緊接累計目標／實績／差額（無框，細線分隔），接著日期、今天、全天／早班／晚班、時段／每日／目前累計（及數量／金額）、產線分組，最右側為自動刷新秒數、「選項」與「匯出報表」；寬度不足才換行，按鈕仍在右下。「選項」內含旋轉畫面、全螢幕、異常／告警篩選與顯示區塊開關。總覽不再提供「重新獲取資料」與「清除篩選」；手動採集只在「設定 → MES 同步紀錄」。一般、全螢幕與轉向畫面共用同一個框；窄螢幕時各區自動換行。

「產量趨勢圖」的異常多選先依所選廠區、生產日期及權限找出有任一所選有效異常的產線，再套用班別、產線、機種、工單及多選工站；不只保留異常發生的小時。圖表、數字表、逐站摘要、原始明細及紀錄沿用同一範圍。每小時／累計切換不清除篩選；沒有符合產線時維持空結果，不擴大到全部產線。

總覽的產線分組、異常與告警放在同一分類區；異常與告警可多選，同類別為 OR，類別之間為 AND。異常篩選整條線，不把同線不同機種重複計算為事件。白色代表已知未生產／休息；綠色代表有生產且沒有告警，資料未知或過期不直接判為綠色。其他顏色沿用告警設定。產線順序來自基礎資料，機種維持同線內的設定順序。

分組總覽右下顯示真正的畫面刷新倒數，到期只讀取資料庫，與 MES 採集間隔分開。「選項」可獨立隱藏倒數，仍持續刷新；關閉分組總覽只隱藏統計格。偏好依帳號與廠區保存在此瀏覽器，一般、全螢幕及旋轉皆生效。

異常清單維護需 settings.manage；事件新增／修改／撤銷需 issues.write。所有權限與廠區由後端重新驗證。唯讀使用者仍可查閱有權限的資料，沒有寫入入口。

舊的 production_adjustments 表已由 `011_drop_unused_tables.sql` 刪除。只有 production_issues 繼續提供操作；request_id 防止重複提交，新增、修改及撤銷與 security_audit 在同一交易內完成。

API：POST `/api/production/issues` 新增，POST `/api/production/issues/{id}/void` 撤銷，POST `/api/production/issues/{id}/edit` 修改說明（description、expectedDescription）。已移除的產量調整路由回應 404。production 分析接受 `issues=["equipment","material"]`，回應包含有效 issues 與含撤銷資料的 issueHistory；圖與數字表共用 stationSeries，不再提供調整欄位或調整專用目標清單。

### 生產細節的共用篩選與圖表

圖下「每小時產量表」每列為已開始的時段（只顯示時段），其後為共用目標與各工站數字；累計模式改用累計值。表格與圖表使用同一個 stationSeries 回應與相同篩選。沒收到資料顯示 N/A；多站時表內捲動，表頭及時段欄固定。生產明細表已移除。

總覽各產線卡片與群組趨勢也將已開始但缺資料的時段補 0 連線，以空心圓標示；確實收到的零產量用實心方形，未來實績不畫點、不連線。一般、全螢幕及旋轉畫面共用此呈現規則。補零只作用於繪圖副本，總覽指標、來源紀錄、匯出與依有效採集結果比較的告警不因此改寫。

生產細節頂部只有「返回」（產線／機種已在篩選列，不再重複標題）；篩選列的產線、機種由總覽帶入且唯讀，可再選工單、工站與異常；接著是「產量趨勢圖」（每小時／累計），有異常紀錄時，該線（或該工站）對應時段的點直接換成閃爍的紅色星形，懸浮或聚焦顯示該時段所有異常；再來是只顯示時段與數字的「每小時產量表」，右上角為「匯出報表」，最後一列為合計（每小時模式加總，N/A 不計；累計模式為最後時段累計值），沒收到資料顯示 N/A；異常紀錄之後才是告警訊息與早晚班人員。已移除：頁內日期／班別／時段／產線分組／產線選擇、重新獲取資料、清除篩選、各工站產量與目標、生產明細。

日期、班別沿用總覽選擇；產線、機種由總覽帶入且唯讀。工單、工站與異常可搜尋，所有圖表和表格一同更新。業務回應只含 stationSeries、hours、cumulative、issues，不再回傳 records、pagination、workOrders、models、stations；`lineGroup` 參數已移除。篩選只讀 PostgreSQL，不觸發 MES 採集。

頁首產線群組同樣限制整個分析範圍。查詢可帶 `lineGroup=群組ID`，後端依目前廠區已配置的群組限制產線；未知群組回 400，與群組不符的產線回傳空範圍。

每站各自使用整條線在所選日期／班別的完整手動目標；多機種沿用每機種完整目標的既有規則，選擇工站或工單不取消目標。同線工站共用相同目標虛線，不分攤、不跨站加總。差額＝各站已記錄產量－完整範圍目標，達成率＝各站已記錄產量÷目標×100%；目標為 0 時保留差額並說明不計達成率，未設定目標另行標明。

此分析畫面對缺漏與未到時段以 0 計算。每小時／累計的實際產量曲線只畫到當前小時；未到時段不畫點、不連線、不標示缺漏，目標虛線與時間軸保留完整日期／班別範圍。已開始的時段逐小時連線：實心圓代表已收到資料、實心方形代表已收到的零產量、空心圓代表未收到資料。當前小時採已收到的數量，不等時段結束；資料刷新後圖表、逐站摘要及已開啟的全螢幕分析一起更新。累計模式按生產日順序累加，跨午夜延續；缺漏／未到時段在計算中增加 0。補 0 只在呈現與計算，不寫回原始資料，不改變生產總覽、告警、匯出或 MES 技術查核的原有缺值規則。

分析 API 可用 `presentation=production&groups=["PACKING CDBU","TEST"]`（groups 使用 URL 編碼的 JSON 字串陣列）；回傳獨立的 `stationSeries`，每站有 hours、cumulative、actual、target、gap、achievement，以及每小時 received／state。`groups=[]` 明確表示不選工站；未傳 groups 預設產量來源站，舊的單選 group 仍相容。拒絕未知工站、重複值、錯誤格式及跨廠查詢。多站不回傳容易誤用的跨站合計 hours；明細只有實際有效紀錄，沒有虛構補零列。

API 執行狀態、採集失敗、重試、原始回應與來源技術欄位只在「MES 同步紀錄」。生產頁面及產線彈窗不顯示同步提示或採集狀態通知，重新採集操作仍保留。

`mes-analysis.mjs` 提供唯一的生產分析 read model。API 主資料模式下 `mes-hourly.mjs` 也使用其工站／機種／小時結果，既有看板和報表匯出沿用同一實績。`mes-identities.mjs` 共用型號辨識。舊資料模式仍保留原相容路徑。

| 指標 | 定義 |
| --- | --- |
| 唯一原始紀錄 | LINE_NAME、GROUP_NAME、MO_NUMBER、MODEL_NAME、WORK_DATE、SECTION 的組合 |
| 工站小時實績 | 同一工站／機種／工單在 `[hour, hour+1)` 的唯一 PASS_QTY 總和 |
| 產線實績 | 每機種選定的單一產出工站實績加總；使用明確配置；未配置時不猜測 PACKING 或其他站點 |
| 每日實績 | 從所選日期早班開始小時至隔天同一小時，合併該生產日早班及晚班；缺少必要來源時保留不完整狀態 |
| 累計 | 按所選班次／生產日時間順序累加；跨午夜後繼續累加，不從 00:00 重新開始；未知時段不補零，`knownActual` 另保留已取得小計 |
| 差額 | 同日、同範圍且已知的 Actual − Target |
| 達成率 | 同日、同範圍且目標大於零、資料完整時 Actual ÷ Target × 100% |

來源有明確 `PASS_QTY=0` 才是零產出。空陣列、錯誤、未驗證回應、衝突、先前紀錄消失不會補零。重複來源排除；相同識別數量衝突時維持缺值。工站間的數量可比較，但不相加成產線總產量，也不把低產量工站直接判定為瓶頸。

六種圖表為小時產量、累計產量、工單產量、機種產量、工站獨立產量及小時目標差額。缺少可靠目標時目標線與達成率不顯示虛構數字；缺少實績時不畫成零。

晚班按開始日歸屬。例如預設開始時間為 07:40／19:40，因採整點小時，11/26 早班顯示 11/26 07:00–19:00，11/26 晚班顯示 11/26 19:00 至 11/27 07:00。11/26 凌晨的實績只能出現在 11/25 晚班；11/26 晚班尚未開始時保持缺值。目標仍依原設定的有效生產分鐘計算，沒有把 07:40 改成實際完整生產一小時。正常採集查泰國當天，另限量補抓最近七個已結束曆日，報表從 DB 合併相鄰日期；原始欄位 WORK_DATE 不修改。每個小時附實際 calendarDate、startAt、endAt；明細顯示完整日期，匯出的隔日小時標示 (+1)。

## 異常與追溯

原始欄位僅回傳白名單中的生產欄位；OAuth token、Authorization、Cookie、Client Secret 不回傳前端。每筆來源提供 source hash、快照版本 ID（有版本資料時）、來源時間、同步時間、是否納入及排除原因。來源表只顯示 GROUPRECORD 生產欄位。

生產細節區分：正常、明確零產出、無資料／無法確認、尚未到時段、資料異常、欄位缺失及進行中部分資料。同步失敗或過期以最後成功時間及錯誤輔助顯示。目標資料異常在同一區塊列出。沒有完整資料時不產生虛假正式達成率。

新版本開始保存同步版本；過去已被覆寫且未備份的 API 回應無法還原。Migration 只將當前已保存快照建立為第一版，不製造不存在的歷史。

## Database 與 Migration

既有 PostgreSQL `schema_migrations` 記錄版本，`database-migrations.mjs` 依序執行 `migrations/*.sql`，每版以交易、writer lock 及 SHA-256 checksum 保護。重跑已執行版本不重複新增；變更已套用 SQL 的 checksum 會拒絕啟動。失敗回滾後不寫已執行紀錄。新增版本，請使用新的編號檔案，不能修改已套用版本。

執行 `npm run db:migrate:schema`；一般初始化也套用相同非破壞性 Migration。沒有在啟動時刪除資料或重建使用者配置。

`001_mes_traceability.sql` 新增：

| Table | 用途／索引與約束 |
| --- | --- |
| mes_snapshot_history | 已由 `013_lean_settings.sql` 移除 |
| mes_sync_attempts | 每次成功或失敗嘗試、查詢範圍、安全錯誤及驗證失敗來源；bigserial PK；site/date/kind/identity/time 索引 |
| mes_configuration_backups | 明確重建前的整份設定備份及原因；bigserial PK |

三表都有 site_id 外鍵。未修改、移除既有生產資料欄位、帳號資料、工單表、MES 原始快照或個人排序表。

配置重建僅透過明確 API 或 CLI：先執行 `npm run db:backup`，停止服務，再執行 `node scripts/rebuild-mes-configuration.mjs 1`，其中 1 是明確廠區 ID。CLI 在交易內備份舊配置、檢查來源、建立 API 配置，並對帳號、session、生產紀錄／修訂／活動、MES 快照及工單關聯做數量與內容 hash 比對；不相同便回滾。舊映射在設定內退役，歷史與 site_rows 身分保留。其他設定、班表、人員、權限不重設。

## HTTP API

沿用 session cookie、CSRF／Origin 檢查（如適用）、廠區 session 綁定與既有權限。所有新 API 均需登入。沒有安裝 Swagger UI。

| Method / Endpoint | Parameters / body | Permission / response |
| --- | --- | --- |
| GET /api/production/analysis | date=YYYY-MM-DD（班次開始日）；可選 shift=day/night/all（預設 all）、line、mo、model、group、hour=0..23、offset、limit（最多 200）、sort、direction、presentation=production/technical | production.read；production 回傳 hours、cumulative、workOrders、models、stations、records、pagination、available；不含技術資訊。預設 technical 相容回傳 period、stationHours、hourlyOrders、traces、anomalies、targetReasons、definitions 等既有欄位 |
| GET /api/mes/status | 可選 `date=YYYY-MM-DD` | production.read；GROUPRECORD 任務識別、產線／來源站點、狀態、時間；帶日期時附曆日來源數量 |
| GET /api/mes/history | `kind=station`、`identity`、可選 `offset`、`from`、`to` | production.read；目前廠區歷史，每頁 20 筆；日期為 YYYY-MM-DD，按曼谷時間包含起迄日，只回傳時間、結果與固定錯誤碼 |
| POST /api/mes/sync | `{}`、`{date:"2026-12-01"}`，或 `{date:"2026-12-01",line:"SNT17",shift:"all"}` | settings.manage；不傳 line 時依來源曆日逐線採集；傳 line 時依該線生產日期／班別取所需曆日，shift 可為 day、night、all。202 回傳 `{queued,id,date,status}`，單線另帶 line、shift；保留 429 冷卻與鎖。相同範圍共用工作，重疊但不同日期回 409 |
| GET /api/mes/refresh | `id`，可加 `line` | production.read；回目前廠區該輪工作的 total、pending、failed，line 可限制到指定產線；不包含技術回應或憑證 |
| POST /api/mes/configuration/rebuild | `{version:目前設定版本}` | settings.manage；交易內備份與重建；200：完整設定；409：版本衝突 |
| PUT /api/config | 原有完整設定 body；mes.intervalUnit 為 seconds，mes.intervals 只包含 station（1–86400 整數秒），目標只支援手動 | settings.manage；保留版本檢查；API 主資料只可排序，不可手動新增／修改；拒絕不存在於本線的有效工站配置 |

錯誤沿用既有 `{error: code, ...}` 回應：401 未登入、403 無權限／跨廠區、400 無效日期／篩選／配置、409 設定或排序版本衝突。新讀取端點不會執行外部 MES 請求，不提供可任意指定 URL 的代理。

查詢例：`GET /api/production/analysis?date=2026-11-26&shift=night&line=CD3-04&hour=0&limit=100`。回傳 `hours` 依班次時間排序，請以 `hour` 欄位查找，勿將陣列位置視為鐘點。此例的凌晨 00:00 是 11/27；`hourlyOrders` 拆分該小時工單／機種／工站，`traces` 是來源頁。`period` 回傳實際範圍、Asia/Bangkok 及 shift_start_date 歸屬規則。先不指定 hour 可取得整個班次摘要。

## 開發與測試入口

- 增加 API：先在 `mes-adapter.mjs` 定義並驗證實際欄位，新增保存及排程規則，再擴充 `mes-analysis.mjs`；不要在前端自行猜欄位。
- 更改來源欄位：先驗證 GROUPRECORD 真實回應，再改白名單、映射、測試及細節 UI。
- 修改公式：集中修改 `mes-analysis.mjs`／`mes-identities.mjs`，同時測試主報表、匯出、來源合計和圖表。
- 增加圖表：消費同一份分析 response，延用現有主題 CSS 變數與可展開明細。
- 主要檢查是 `npm run check`；包含 lint、format、syntax、repository 檢查及測試。瀏覽器使用 `npm run test:browser`。專案沒有 `check:config`、TypeScript typecheck 或 build 指令，不宣稱執行這些不存在的指令。
- 新測試涵蓋多工單／多站、重複、明確零、空來源、缺欄位、來源消失、跨線隔離、每機種完整手動目標、真正增產與停滯基準、分頁、安全來源白名單、配置重建與 migration 重跑／失敗回滾。測試先設定獨立 test_ PostgreSQL 資料庫，再以隔離 schema 使用合成 fixture，不寫入應用資料庫。

## 保留與清理

API 主資料模式關閉機種／工站手動維護及手動 line/model 配對入口；欄位與相容後端仍保留供歷史使用。小時計算和型號辨識已集中至共用模組。沒有因 UI 關閉而刪除人工報表、匯入、歷史 API，也沒有移除仍用於測試或相容資料的相依套件。
