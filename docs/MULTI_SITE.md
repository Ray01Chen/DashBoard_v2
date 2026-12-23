# 多廠區、帳號與資料隔離

## 操作方式

1. **System Admin** 登入後從左側「管理」的懸浮子選單選擇「廠區管理」，輸入唯一代碼、名稱並儲存。編輯可更改代碼、名稱或啟用狀態；停用保留資料及授權紀錄。
2. 按「查看使用者」開啟該廠區名冊。在「管理」懸浮子選單的「使用者管理」新增帳號；新密碼至少 8 字元，帳號使用英數、`_ . @ -`。使用者預設只有查看權限，可另授予異常編輯或 CSV 匯出。
3. 編輯帳號的「廠區授權」，選擇廠區、Site Admin／User 與功能後儲存。若要把既有帳號加入另一廠區，先把名冊切為「全部使用者」再選帳號。同帳號在不同廠區可有不同角色。
4. **Site Admin** 須有「廠區使用者管理」才能建立目前廠區的一般使用者、調整其功能或撤銷權限，且不能授予自己未取得的功能；不能指派 Site Admin、變更全域帳號資料或重設既有帳號密碼，以免影響其他廠區。
5. **User** 依授權查看、編輯異常紀錄或匯出 CSV。廠區管理員可以獨立取得異常編輯、CSV 匯出、廠區設定或廠區使用者管理。系統管理員能進入各啟用廠區查看，其他業務功能須逐廠授權；全域管理不受廠區業務權限影響。

登入先驗證帳密，再顯示可選的已啟用廠區，避免匿名枚舉廠區。已有有效的上次廠區會自動使用；上次廠區停用或權限被撤銷時，必須重新選擇。頂部「目前廠區」可切換，側欄與全螢幕也顯示廠區名稱。未儲存設定會要求確認。

切換會清除舊廠區的畫面狀態並重新載入。其他分頁若仍持有舊廠區／版本，API 會拒絕並要求重新載入。設定草稿按 `user_id + site_id` 保存；舊版草稿只允許在原預設廠區讀取。視覺主題及語言仍是個人瀏覽器偏好。

一般登入為瀏覽器 Session Cookie，伺服器最長 8 小時；「記住我」為 30 天。密碼與登入 Token 不寫入 LocalStorage。登入帳號與生產現場的人員名冊是不同資料，建立帳號不會自動建立當班人員。

![廠區管理示例](./images/site-management.png)

![角色與功能授權示例](./images/user-site-access.png)

![驗證帳密後選擇廠區](./images/login-site-selection.png)

## 架構與權限

使用原生 Node.js HTTP、PostgreSQL、scrypt 密碼雜湊與資料庫 Session。SQLite 只供離線搬遷。

| 操作 | System Admin | Site Admin | User |
| --- | --- | --- | --- |
| 新增、修改、停用廠區 | 全部 | 不可 | 不可 |
| 全域帳號、密碼、System Admin 角色 | 全部；不能停用最後一位有效 System Admin | 不可 | 不可 |
| 廠區使用者授權 | 全域管理可跨廠；廠區模式需授權 | 有授權時，只管本廠一般使用者 | 不可 |
| 指派 Site Admin | 可以 | 不可 | 不可 |
| 廠區設定 | 所選廠區另有設定權限 | 所選廠區另有設定權限 | 不可 |
| 生產資料 | 可切換所有已啟用廠區 | 所選且授權的廠區 | 所選廠區及已勾選功能 |

授權在每個請求由伺服器重新查詢，並在交易內再次驗證，避免讀取 Request Body 期間遭撤權後仍能提交。即使沒有前端 Header，也會比對請求開始時的 Session 廠區與版本，禁止在 Body 串流期間把寫入改指向另一廠區。廠區、角色或密碼變動會使既有權限／Session 立即失效或更新；密碼重設、全域角色變更與停用帳號會撤銷該帳號全部 Session。

一般使用者的功能碼為 `production.read`、`issues.write`、`data.export`。查看是最低權限；編輯異常紀錄與 CSV 匯出各自授權。管理員另有 `settings.manage`（廠區設定與 MES 管理）和 `users.manage`（廠區使用者管理）。CSV 匯入未開放。

## 全域帳號與財務資格

系統管理員在使用者管理可切換「全域帳號」和「目前廠區使用者」。後者需當前廠區的使用者管理權，只能操作本廠一般帳號。新廠區不自動開啟各項業務權限；選擇系統管理員帳號後可逐廠授權。撤銷系統管理員的單廠授權會恢復唯讀，不影響全域角色。

財務頁、API 和資料尚未開發。獨立的財務資格預設關閉，不可從網站授予。受信任的部署維護人員可對已更換預設密碼的有效系統管理員執行：

~~~sh
node scripts/set-finance-access.mjs grant dedicated-account --schema SCHEMA
node scripts/set-finance-access.mjs revoke dedicated-account --schema SCHEMA
~~~

請依目標部署指定 schema。變更資格會撤銷該帳號現有 Session 並寫入稽核。受保護帳號的角色、密碼及啟用狀態不能在網站被修改。未來財務 API 須驗證獨立資格；廠區設定或全域管理權不可替代。

## 資料表與關聯

| 資料表 | 重要欄位／用途 |
| --- | --- |
| `sites` | `id`、唯一且不分大小寫的 `site_code`、`site_name`、`is_active`、`created_at`、`updated_at` |
| `users` | 保留原 username 主鍵、雜湊及 legacy role；新增唯一 UUID `id`、`system_role`、`display_name`、`is_active`、`last_site_id`、時間戳記 |
| `user_sites` | `user_id → users.id`、`site_id → sites.id`、`role`、JSON `permissions`、時間戳記；複合主鍵 `(user_id, site_id)` |
| `sessions` | 保留雜湊 Token、username、到期時間；新增 `site_id`、`site_version`、`remember_me` |
| `site_settings` | 正式廠區設定來源；`site_id` 為非空主鍵及 FK，`value` 保存該廠區 JSON |
| `site_rows` | 全域唯一站點 ID 及所屬廠區；FK／索引與寫入 Trigger 阻止站點歸屬不一致 |
| `security_audit` | 具 FK 的操作者／廠區、操作、無密碼的 JSON 摘要、時間 |
| `schema_migrations` | 版本、遷移時間、前後筆數及備份位置 |

`production_records`、`record_revisions`、`production_activity` 與 `audit_log` 保留原有資料並綁定廠區；生產、版本及活動查詢以 `(site_id, date, shift, row_id)` 索引分隔。

**沒有刪除或重建既有生產資料表。** 舊主鍵 `(date, shift, row_id)` 保留，因此站點 ID 必須全域唯一，由 `site_rows` 在交易內配置。相同廠區代碼／站點名稱可出現在不同廠區設定，實際站點 ID 仍不同；原有站點 ID、快照及關聯不變。

權限依 `users.system_role` 與 `user_sites.role` 判斷；登入 API 回傳 `systemRole` 與 `siteRole`。

清單順序屬於廠區共用設定（基礎資料陣列順序）；個人排序資料與 API 已移除。

## API

| API | 權限／用途 |
| --- | --- |
| `POST /api/auth/login` | `{username,password,rememberMe?,siteId?}`；驗證後回傳使用者及 Cookie；沒有有效預選廠區時回傳 `needsSiteSelection` |
| `GET /api/auth/me` | 目前角色、廠區、可用廠區、功能與 Session 到期時間，不回傳密碼或 Token |
| `POST /api/auth/site` | `{siteId}`；查驗授權及啟用狀態後更新 Session、遞增廠區版本並記住選擇 |
| `POST /api/auth/logout` | 刪除目前 Session、清除 Cookie |
| `GET /api/sites` | 只列本帳號可進入的已啟用廠區及各自角色 |
| `GET /api/admin/sites` | System Admin；包含停用廠區及名冊數量 |
| `POST /api/admin/sites` | System Admin；`site_code`、`site_name`、可選 `is_active` |
| `PATCH /api/admin/sites/:id` | System Admin；修改代碼、名稱或啟用狀態 |
| `GET /api/admin/users?site_id=` | System Admin 可查全部／篩選名冊及完整授權；Site Admin 只可查目前廠區，回傳授權也限於該廠區 |
| `POST /api/admin/users` | 新增帳號；System Admin 可指定全域角色及廠區角色，Site Admin 僅可建立目前廠區的普通帳號 |
| `PATCH /api/admin/users/:userId` | System Admin；顯示名稱、全域角色、啟用狀態或密碼。username 不改名，保留歷史身份 |
| `PUT /api/admin/users/:userId/sites/:siteId` | 設角色／功能；Site Admin 不可操作其他廠區、管理員或非本廠區的既有帳號 |
| `DELETE /api/admin/users/:userId/sites/:siteId` | 撤銷授權，不刪生產歷史；相同權限限制 |

現行業務 API 包含 `/api/config`、`/api/defaults`、`/api/records`、`/api/export`、MES 查詢與異常紀錄，全部依 Session 綁定廠區。

後端從 Session 及當下授權決定廠區；Payload、Query 或 Header 不能自行選資料範圍。普通資料 API 中出現不一致的 `site_id`／`siteId` 會拒絕。前端傳送 `X-Site-ID`／`X-Site-Version` 只是防止舊分頁誤提交的斷言，不能用來授予權限；沒有 Header 的舊客戶端仍受 Session 廠區限制。

## 遷移、備份與回復

以 [PostgreSQL 與 MES 操作說明](./MES_POSTGRES.md) 為準。使用 `npm run db:backup`／`db:verify` 備份與驗證目前的 PostgreSQL schema。舊 SQLite 只能用 `npm run db:migrate -- <原始檔>` 離線遷移，原始檔與其備份不由新版服務讀寫。

若來源尚未升級為多廠區，遷移工具會在副本建立預設廠區並保留帳號與歷史。非標準的舊管理員帳號可由 `BP_SYSTEM_ADMIN_USERNAME` 明確指定。正式回復前須停止所有服務程序，保留救援備份並配合對應的程式版本。

正式 HTTPS 部署請在可信任反向代理後設定 `BP_TRUST_PROXY=true`、`BP_COOKIE_SECURE=true`，代理須保留原 Host 並清除偽造的 forwarded headers。Cookie 為 HttpOnly／SameSite=Strict；TLS 或上述設定下加 Secure。本機 HTTP 開發保留可用性。
