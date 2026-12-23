# 程式維護導覽

MES 以 `mes-sync.mjs` 的 `tasks → reconcile → claim → execute` 排程 GROUPRECORD。工作只使用配置中已啟用的產線及勾選採集的工站（舊設定預設只採集產量來源），interval 只有 station；舊 line／mo 工作停用但歷史保留。`mes-adapter.mjs` 驗證完整時段並依來源身分去重，`payload.pages` 保存原回應，`effectivePages` 表示補齊後來源。每時段 `lastIncreaseAt` 保留來源增量時間供歷史用途；另以 `normalized.observations` 保存各機種成功採集的比較基準，只有近期時段正數或同時段增量才更新觀察時鐘。`stationObservationActivity` 供兩個投影共用，`monitor.js` 只對有效比較期間計算停滯秒數；失敗與過期不判作停產。`mes-refresh.mjs` 依配置順序排入指定曆日，重複點擊共用工作，429 與重啟保留待處理狀態。背景每分鐘限量補抓最近七個已結束曆日的一個來源。測試必須指定獨立 test_ 資料庫。同步 UI 與技術來源只在 MES 同步紀錄頁顯示，業務回應不附帶 mesStatus。

小時生產分析、來源追溯、跨日班次及版本化 SQL Migration 的維護入口見 [生產來源與計算](./PRODUCTION_ANALYSIS.md)。

目前版本使用 PostgreSQL 與獨立 MES 排程 worker，詳見 [操作與架構說明](./MES_POSTGRES.md)。`database.mjs`／`database-worker.mjs` 保留同步業務交易介面，`postgres-schema.sql` 管理資料表，`mes-sync.mjs`／`mes-adapter.mjs` 處理排程與已確認欄位，`mes-output.mjs` 投影唯讀時段資料。生產實績由現行報表讀取；異常紀錄可依獨立權限維護。

## 多廠區與 RBAC 入口

產線設定入口為 [line-configuration.js](../public/line-configuration.js)。站點新增、職務與排序的投影由 [設定儲存](../server.mjs) 及 [API 主資料更新](../mes-catalog.mjs) 共用，後續 API 機種沿用已設定的站點，沒有手動機種清單。[正規化](../public/mes-config.js) 保留 job、hasOutput、groupsConfigured 與 outputGroupId。

產線目標及人員分別使用 lineTargetOverrides、lineStaffingOverrides 明確覆寫目前讀取值，舊設定與歷史保留。[目標計算](../public/production-targets.js)、[來源分析](../mes-analysis.mjs) 及 [小時報表](../mes-hourly.mjs) 讓同線每個機種各自使用完整產線目標，新增有效機種也適用；產線參考目標不加總各機種目標。休息時段的 includeTarget 預設為 false，開啟後參與目標分配，仍保留休息類型及告警排除規則。已結束生產日依當時保存的計畫計算；缺乏可靠歷史計畫時不套用目前目標。資料仍使用版本化 site_settings JSON，沒有新增資料表或重寫 migration。驗證入口為 [產線設定測試](../tests/line-configuration.test.mjs)、[API 測試](../tests/mes-analysis-api.test.mjs) 與 [瀏覽器檢查](../scripts/group-record-browser.mjs)。

Phase 1 的 schema、API、Migration、權限與部署回復規則集中在 [MULTI_SITE](./MULTI_SITE.md)。先讀 `site-migration.mjs` → `site-access.mjs` → `auth.mjs` → `site-management.mjs` → `server.mjs`；前端由 `site-management.js` 與 app.js 整合。

新增業務 API 必須先經 Session 授權及廠區綁定，再用 `siteQuery` 將 SQL 顯式綁定 `:site_id`，不可從 Payload 選資料範圍。交易內重新驗權防止 await 期間撤權。設定保存在 AsyncLocalStorage 請求範圍，不能再建程序共用的 config。`site_settings` 是唯一正式設定來源；舊全域設定表只在升級／離線來源中處理。

`users.system_role` 是全域角色，`user_sites.role` 是各廠角色。System Admin 的全域管理 API 與一般廠區業務 API 分開。不同角色／同帳號多廠／失效 Session 的隔離測試在 `tests/multi-site.test.mjs`，真實 UI 在 `scripts/site-management-audit.mjs`。

登入帳號 UUID 與 site ID 是授權與廠區範圍鍵；清單順序屬於共用廠區設定（基礎資料陣列順序），沒有個人排序。

## 從哪裡開始讀

先從 [README](../README.md) 啟動專案並完成一次設定、總覽及明細操作，再依功能往下追：

| 要理解的功能 | 建議閱讀順序 |
| --- | --- |
| 網址、頁殼及資料載入 | `public/pages.js` → `public/index.html` → `public/app.js` → `server.mjs` |
| 生產總覽 | `public/monitor.js` → `public/dashboard.js` → `public/monitor-ui.js` → `public/line-detail.js` |
| 告警 | `public/alerts.js` → `public/alert-display.js` → `tests/alerts.test.mjs` |
| 時段與計畫 UPH | `public/production-schedules.js`／`public/production-targets.js` → `schedule-config.mjs` |
| 版面、語言與教學 | `public/index.html` → 各 CSS／`design-system.css` → `public/i18n.js`／`public/help.js` |

典型資料流是 **瀏覽器操作 → 已登入 API → 驗證與版本檢查 → PostgreSQL 交易 → 回傳資料 → 共用業務模組 → UI**。`data/template.json` 是初始化來源，`temp.xlsx` 是原始解析測試樣本，兩者都不是生產資料庫的替代品。

`tests/*.test.mjs` 由 Node test runner 自動發現；瀏覽器驗證使用 `npm run test:browser`，並指定獨立測試資料庫。

## 模組責任

| 模組 | 責任 |
| --- | --- |
| `server.mjs`、`auth.mjs` | HTTP 路由、權限、PostgreSQL 儲存、版本檢查與稽核 |
| `production-defaults.mjs`、`public/production-targets.js` | 伺服器預設、人員快照與兩班日目標分配 |
| `public/production-schedules.js`、`schedule-config.mjs` | 多份範本／產線班表解析、日期投影、時段 ID 保留及跨班重疊驗證 |
| `public/production-models.js` | Line／Model 識別、站點順序與人員名稱解析 |
| `public/app.js` | 頁面切換、資料載入、範圍篩選與共用確認視窗 |
| `public/monitor.js`、`public/dashboard.js`、`public/line-detail.js` | 來源站計量、看板圖表與全螢幕明細 |
| `public/monitor-ui.js`、`public/board-display.js` | 卡片呈現、展開及瀏覽器顯示偏好；全部卡片依序捲動 |
| `public/list-order.js`、`public/line-picker.js` | 個人顯示順序與可搜尋分組選線，不改流程設定 |
| `public/*-settings.js`、`public/issue-presets.js` | 設定草稿、資料清單與英文異常快捷文字 |
| `public/i18n.js`、`public/help.js` | 共用翻譯與依角色顯示的教學 |

## 修改時保留的行為

- `monitor.js` 的 `overviewMetrics` 統一計算目前時段及累計值，依曼谷生產日期、原始班表起點處理跨午夜。累計包含目前時段的完整目標，排除尚未開始的時段。總覽及缺口警示共用 `cumulativeGap`；已移除舊式只比較已填時段的差額計算。
- `app.js` 在總覽／明細載入雙班資料，以提供不隨班別篩選改變的全日目標與實績。`overviewMetricsMarkup` 依傳入鍵值呈現三項時段或每日數字；明細預設保留六項完整數字。`metricScope` 只改呈現，不改班別範圍、來源站或警示，定時更新只更換數值，不重建已開啟明細或破壞其捲動位置。

- 全天報表是兩班的唯讀合併結果，不能把合併版本當作任一班的寫入版本。
- 班表存於 `schedules`（預設）、`scheduleTemplates[]`（具名範本）與 `lineSchedules[line]`（套用後的獨立複本）。範本修改不隱式套用；編輯預設時先保留既有沿用線體的原班表。明確套用後才取代所選線體，刪除範本不刪線體複本。
- `normalizeSchedules` 共用跨班重疊驗證；未改時段先沿用原 ID，同次儲存範本與多線體時，經已驗證範本映射共用新 ID，避免同一時段在分組圖變成多個時間點。這是設定複本的身份維護，不改寫歷史紀錄。
- `reportSchedule` 統一目前／未來只顯示 CONFIG、已結束歷史日讀已存時段的規則；夜班跨午夜未結束時仍屬目前生產日。報表只過濾顯示欄位及合計，不刪歷史資料。CSV 與總覽共用相同來源計算。
- `monitor.js` 在每條線內建立生產 windows，休息判定、停滯計時與目前目標各自計算。範本變動不改自訂線或歷史快照；產線改名、刪除同步維護 override。
- 缺值 `null` 與明確的 `0` 不同。Excel 空白保留舊值，畫面明確套用空白則清除該欄。
- `spreadsheet.mjs` 僅讀取 MES 產線／站點對應檔。CSV 報表由後端直接產生。
- 歷史快照、舊資料轉換及已刪站點識別仍用於讀取既有報表，不能僅因目前設定沒有該站而移除相關邏輯。

## 寫法與驗證

一般總覽直接渲染全部 cards，依基礎資料產線順序（`byProduction(units, config.lines)`），今天沒有產量的排在最後，不按狀態移動產線。全螢幕卡片容器可垂直捲動；桌面使用兩欄，手機使用單欄。字體、數字及曲線按容器排版，不縮放整張卡片。`setMonitorNumber` 與 `fitMonitorNumbers` 沿用原本數字量測及完整 title。

已移除分頁狀態、輪播計時及舊 pageRotateSeconds 設定。ResizeObserver 只依實際容器尺寸更新曲線；一般刷新保留頁面及圖表節點。展開與明細仍使用既有處理。實際 Chromium 測試 [group-record-browser.mjs](../scripts/group-record-browser.mjs) 以模擬 GROUPRECORD 檢查站點自動建立、產線配置多選來源的儲存、總覽加總與生產細節的站點標示（1920／1366／390 截圖）。

`renderTrend` 共用於產線、分組及明細圖，從 CSS 容器量測像素尺寸。產線曲線不再使用固定 310×82 viewBox，也不再擠進 90px 欄。`trendSvg` 的完整時間軸每個標籤至少保留 48px；密集時段只在圖內捲動。ResizeObserver 處理側欄／視窗／全螢幕變更，用尺寸鍵避免重畫迴圈；明細關閉時解除觀察。保留圖表捲動位置。

圖表使用 SVG `width` 屬性及共用 CSS 的最小寬度，不能在產生的 HTML 內加入 `style` 屬性；頁面的 CSP 不接受行內樣式。瀏覽器驗證須量測實際文字邊界，僅測 SVG 字串的座標不足以發現文字被縮小的問題。

函式名稱描述使用者操作或資料轉換；DOM 的 `data-*` 操作名稱、事件分派及測試選擇器須同步。翻譯字典維持三語對應。註解說明日期／版本／歷史相容等限制及原因，避免逐行重述程式。

移除函式、匯出、翻譯或樣式前，搜尋呼叫處、動態鍵值、HTML 產生器及測試。通用輔助函式只有在多處需要同一語意時才抽出。

基礎版面在 `public/style.css`，目前共用卡片與響應式規則集中在最後載入的 `public/design-system.css`，主題透過既有 `--primary`、`--soft`、`--tint` 等變數傳遞，不另建立按主題分岔的版面。`public/delta-logo.svg` 為依提供畫面重繪的本地向量識別，以 SVG view 分別顯示圖標及字標，可在此集中替換品牌標準素材；品牌藍不隨主題改色。教學截圖說明改以圖片名稱作鍵，避免增刪圖片時錯配另一張圖的文字。

執行 `npm test`，以及 `BP_BROWSER_PATH=/usr/bin/chromium npm run test:browser`。瀏覽器測試使用隔離資料庫；`--screenshots` 更新教學圖。瀏覽器路徑可依本機安裝調整，Playwright 設定見腳本開頭。

正式工具設定在 `eslint.config.mjs`、`.prettierrc.json`、`.prettierignore` 與 `.editorconfig`，版本由 `package-lock.json` 固定。先 `npm ci`，再 `npm run check`；它包含 Git 檔案規則、ESLint、格式、語法及自動測試。ESLint 額外檢查未宣告識別字，Node 與前端分開使用對應全域變數；瀏覽器測試允許頁面 evaluate 內的 DOM 全域。格式為兩空格、單引號、96 欄、LF，由 Prettier 統一；Windows 啟動器維持四空格。

`npm run format` 只處理支援的原始碼／設定與 README，操作文件、seed 資料及 SVG 保持人工維護。瀏覽器驗證使用 `npm run test:browser`，可加 `-- --screenshots` 更新截圖。服務以 pg 作為 PostgreSQL 執行期依賴，ESLint／Prettier／globals 都是 devDependencies；不要把 node_modules 或 .runtime 提交。

靜態檢查不等於證明沒有未用的跨模組匯出、動態 CSS 或邏輯問題。`app.js`、`server.mjs` 仍較大，`style.css` 有歷史疊加樣式；未來修改相關功能時逐步拆分或整理，不為了格式檢查大規模改動業務流程。移除前仍須追蹤呼叫、動態識別與歷史用途。

教學採每項操作一張圖、依步驟展開。`screenshot` 測試輔助函式會固定寬度、關閉並還原臨時選單、重置並還原內部捲動、移開滑鼠，再以同源 CSS 排除畫面外的固定導覽。不可為截圖關掉 CSP，也不可直接拍長篇 `#settings-body` 作為班表說明。範本區域使用 `#structure-schedule`；總覽使用 `#line-dashboard`，一般總覽截圖擷取前三張作閱讀示例；全螢幕截圖使用實際 viewport，禁止 fullPage 掩蓋垂直溢出。圖片與程式一併由 `--screenshots` 更新。

## 統一告警與時段預覽

- `public/alerts.js` 是純計算：接收已組好的來源站 series、有效生產 windows、現在時間、門檻及產能基準；回傳 severity 與 translation key/params，不操作 DOM。NULL 與 0、連續回報 cutoff、休息排除及 STALE 都集中在此。
- `public/alert-display.js` 管理原因翻譯、每組線體的五秒輪播及 DOM 更新。輪播狀態只因原因識別／嚴重度改變而重設，不隨每秒的實際數字重設；總燈號與輪播無關。
- `monitoring.unified` 儲存三項門檻。`production-targets.js` 的 `plannedProduction` 沿用日目標整數分配，回傳對應範圍的 target、hours、uph；設定預覽與告警共用計算，派生值不另存。`monitor.js` 負責選當日 CONFIG 或歷史 productionDay 快照，並取最後生產段結束作截止。
- 舊 `monitoring.capacity` 在啟動時只清理該設定鍵並更新設定版本，正常儲存也不接收舊鍵。保留生產記錄、目標、實績、快照與其他告警設定。
- `public/schedule-preview.js` 只顯示既有班表的視覺化與目標分配，不建立另一份排程；伺服器 `schedule-config.mjs` 仍是儲存驗證的權威。時間軸 SVG 使用屬性而非行內 style，符合既有 CSP。
- `tests/alerts.test.mjs` 覆蓋門檻邊界、未填與 0、連續回報缺口、截止、休息、無基準、三語與輪播。API 測試驗證非法設定不寫入與重啟後保存；Chromium 實際驗證設定及不同告警狀態。

## 共用設計系統與監控呈現

- `design-system.css` 最後載入，以現有 Theme Variables 推導共用表面、字色、圓角、間距與陰影；固定語意色只用於告警及班表狀態。桌面橫向七區卡片、短螢幕全螢幕與手機堆疊均在此維護，避免再於各功能樣式末端追加不同版本。
- `monitor-ui.js` 專責卡片標記、達成率類型與數值、當班職務人員及暫時展開狀態。數值仍由 `monitor.js` 提供，告警仍由 `alerts.js` 計算，展開狀態不寫入 CONFIG。
- `dashboard.js` 保留卡片節點，只有範圍、語言或成員變更才重建；背景刷新更新值及圖表，避免燈號重啟、焦點及展開內容丟失。`alert-display.js` 的手動切換重設五秒停留，燈號仍由固定最高嚴重程度控制。顯示參數最多兩位小數，不改原始計算精度。
- `body[data-page]` 用於頁面樣式；不得使用 `data-view`，後者是現有導覽查詢與事件的識別屬性。

## 導覽、排序與選線面板

- `list-order.js`：`listOrder` 保留來源與明確設定順序（displayOrder／sequence／configOrder／order）；`byProduction` 依基礎資料產線索引排序；`sortByName` 只供基礎資料 A–Z／Z–A 按鈕改寫草稿陣列。拖曳使用 `catalog-settings.js` 的 `moveCatalogItem`，順序隨「儲存設定」寫入 CONFIG。
- `line-picker.js` 由目前草稿的線體、既有分組產生搜尋面板；搜尋及勾選只更新 UI，不寫設定。群組可包含重疊線體，選取以 Set 去重；全選／取消作用於全部線體，搜尋不丟掉隱藏選擇。套用與保存仍走原有確認、版本檢查及 API。
- 所有原路由及權限保留於分組 Sidebar；桌面 `bp-collapsed` 儲存圖示模式。`overlayNavigation` 於小螢幕或全螢幕開 Drawer，關閉時 inert 排除鍵盤焦點；Escape／遮罩關閉並返回按鈕，Tab 在 Drawer 內循環，不寫桌面收合偏好。
- `design-system.css` 共用同一份資訊順序及 Grid 元件；桌面使用緊湊橫列，行動寬度才調整排列；來源及下一時段保留。卡片從清單繼承同一份 `--monitor-card-columns`；不得按單條資料新增可變欄寬。數值用四欄或一致的 2×2 Grid，22px 與 tabular-nums 不因資料變長而縮小；曲線 track 不借給數值欄。停留與明細保留精確值；額外圖表排在卡片之後，不再以短螢幕字級縮小維持版面。
- `alertReasonText` 的 `compact` 只選用本地化摘要鍵；完整原因及原始計算精度保留。整體嚴重程度、輪播及資料來源仍由既有告警模組管理。

## 回報告警時間相容

`monitoring.unified.reporting.redAfterMinutes` 是時段結束後的總分鐘數，須大於等於 `graceMinutes`。計算層只比較 `endAt + redAfterMinutes`，不再把寬限加第二次。`alertConfig` 在讀取／保存時將舊 `redMinutes`（額外等待）轉為 `graceMinutes + redMinutes` 並刪舊鍵；以 own-property 判斷新格式，確保重複正規化不累加。舊欄缺省的額外等待仍為 30，避免更動既有門檻。新設定預設寬限 10／總共 40；升紅燈使用嚴格超過。UI 即時顯示共同起點及舊設定換算提示。`reporting-time.test.mjs` 與實際 API／瀏覽器驗證涵蓋 CD303 的 30／45、舊 30＋45＝75、跨日、45／75 分鐘時段及已提交零產出解除。

## 全螢幕顯示偏好

`board-display.js` 集中預設及白名單正規化。`bp-board-display` 僅保存布林顯示偏好，讀取時忽略非法／未知欄位並相容舊 `bp-board-trend`／`bp-board-share`；不寫 CONFIG 或 API。`applyBoardDisplay` 以 body data attributes 控制全螢幕區塊，一般模式不受影響；既有 ResizeObserver 重算曲線尺寸。顯示選單與離開全螢幕始終位於保留的 actions 區。Esc 優先關閉顯示選單，避免使用鍵盤調整時意外退出看板。

## 清單順序

- 個人排序（`personal-lists.mjs`、`public/personal-lists.js`、`personal-order-ui.js`、`/api/preferences/lists`）已移除；`postgres-schema.sql` 不再建立 `user_list_orders`。既有資料庫中的舊表不再被讀寫，可由 DBA 視需要刪除。
- `monitor-ui.js` 的一般展開只呈現已觸發的告警及該單位儲存的異常說明；沒有合成發生時間或重複顯示數據。編輯與查看互斥，全螢幕展開時聚焦目前線體並在區域內捲動，關閉後恢復分頁。
- `navigation-flyouts.js` 使用原生 Popover top layer，讓懸浮子選單離開側欄捲動裁切；宣告式 `popovertarget` 保留原生點擊關聯，Hover／Focus／鍵盤／觸控共用同一批既有路由連結。只有連結使用 `data-view`，分類使用 `data-nav-group`。
- 工具列只保留一組日期、班別及時段／每日控制；唯一匯出按鈕依畫面搬至總覽第二排或其他報表工具列，避免重複 State／ID／事件。
- 測試：`tests/overview-editor.test.mjs`、既有原子批次／隔離測試、`scripts/overview-interaction-audit.mjs`，均接入原有檢查命令。新增 UI 沒有依賴套件或資料庫欄位。
