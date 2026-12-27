# 車燈廠 會議室預約系統 — 架構

## 技術棧

- 前端：React 19 + Vite + Tailwind CSS 4 + shadcn/ui（Radix）+ tRPC React Query + sonner。
- 後端：Express + tRPC v11，入口 `server/_core/index.ts`。
- 資料：Manus 受管 MySQL，Drizzle ORM（schema `drizzle/schema.ts`，查詢 `server/db.ts`）。
- 共用邏輯：`shared/slots.ts` 定義時間規則（開放時間、午休、15 分鐘單位）、重疊判斷、區段與日期工具，前後端共用同一份規則。

## 資料模型

`bookings`

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| id | int PK | 流水號 |
| bookingDate | varchar(10) | `YYYY-MM-DD`，需落在後台設定的開放預約期間 |
| startTime | varchar(5) | `HH:MM`，自行設定 |
| endTime | varchar(5) | `HH:MM`，需晚於開始、至少 15 分鐘 |
| subject | varchar(200) | 會議主題 |
| booker | varchar(60) | 預約人 |
| bookerEmail | varchar(320) null | 預約人信箱（核准／退回／取消通知寄這裡） |
| status | enum(pending/approved/rejected) | 審核狀態，預設 approved（新預約一律 pending） |
| approvedAt | timestamp null | 核准時間 |
| attendees | int null | 與會人數 |
| notes | text null | 備註 |
| createdAt / updatedAt | timestamp | 稽核欄位 |

一般索引 `idx_bookings_date_start (bookingDate, startTime)` 用於當日與年度查詢排序。重疊不是資料庫唯一鍵能表達的規則（時間區間），因此由應用層在寫入前後各檢查一次；待審核（pending）同樣計入重疊，避免同一時段重複登記。

`rejected` 目前不落庫（退回即刪除，時段重新開放），保留在 enum 是為了日後若要留紀錄不必再遷移。

`settings` 另存 `bookingYear`／`openFrom`／`openTo`（開放預約期間，後台可改；`server/period.ts` 以 `normalizePeriod` 夾回年度內）、預約人 Email 寄件帳號 `smtp*` 與測試信收件信箱 `notifyEmails`，以及只供伺服器使用的 Web Push VAPID 金鑰。

`dateLocks`

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| id | int PK | 流水號 |
| lockDate | varchar(10) unique | 不開放預約的日期 |
| reason | varchar(120) null | 不開放原因（盤點、保養、教育訓練…） |
| createdAt | timestamp | 建立時間 |

鎖定只阻止新的登記與改期；既有預約仍保留並可修改內容。

`settings`（key/value，供後台調整的設定）

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| settingKey | varchar(64) PK | 設定名稱，目前有 `notifyEmails`、`notifyEnabled` |
| settingValue | text null | 設定值 |
| updatedAt | timestamp | 更新時間 |

收件信箱與寄件帳號都放資料庫 `settings` 表，讓課內人員可自行在後台增減與換帳號；環境變數只作為沒有在後台設定時的備援。

`pushSubscriptions`

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| endpointHash | char(64) PK | Web Push endpoint 的 SHA-256 雜湊，供去重與移除失效訂閱 |
| endpoint | text | 瀏覽器推播能力網址；只在伺服器端保存 |
| p256dh / auth | varchar | 每台裝置的 Web Push 加密資料 |
| userAgent | varchar null | 供維護辨識的瀏覽器資訊 |
| createdAt / updatedAt | timestamp | 稽核欄位 |

管理員只有在後台主動按「啟用此裝置的推播」後，瀏覽器才會建立訂閱。伺服器使用 `web-push`、VAPID 與此表推播；端點回傳 404／410 時自動移除。

### 遷移（0003_custom_booking_times）

舊版以 `slotCode`（AM1/AM2/PM1/PM2/EV）表示固定時段。遷移流程：新增 `startTime`／`endTime` → 依 `slotCode` 回填對應時間 → 改為 NOT NULL → 移除舊唯一索引 `uniq_bookings_date_slot` → 建立新索引 → 刪除 `slotCode`。舊資料因此完整保留，並在介面上仍以「上午一」等熟悉名稱顯示（`rangeName()` 比對 `LEGACY_SLOTS`）。

### 遷移（0005_booking_approval）

新增 `bookerEmail`、`status`、`approvedAt` 三個欄位，既有資料一律視為已核准（`status='approved'`、`approvedAt=createdAt`），因此升級後不會突然冒出一堆待審核。`bookerEmail` 允許 NULL，因為舊資料沒有信箱，新表單則強制填寫。

### 預約人 Email 通知（`server/notify.ts`）

- 觸發點：核准、退回、取消時通知預約人（`bookerEmail`）；核准／退回等待寄信結果，回傳 `notified` 讓後台顯示是否寄出。
- `settings.notifyEmails` 僅做後台測試信收件人；`parseEmails()` 支援逗號、分號、空白分隔並去重。
- 寄件來源優先序：後台儲存的 `smtpHost`／`smtpPort`／`smtpUser`／`smtpPass`／`notifyFrom` → 環境變數。密碼存資料庫但不回傳前端（只回 `hasPassword`），儲存時自動去除空白（Gmail 應用程式密碼常含空格）。
- 若設定了 `RESEND_API_KEY` 或 `BREVO_API_KEY`，改走 HTTPS 郵件 API（443 埠），不需要 SMTP 連線；適合雲端主機或公司郵件伺服器不接受外部連線的情況。
- 以下環境變數仍可用於部署時帶入：

| 變數 | 說明 |
| --- | --- |
| `SMTP_HOST` / `SMTP_PORT` | 郵件伺服器；未設定 `SMTP_HOST` 時通知功能自動停用（其餘功能照常） |
| `SMTP_SECURE` | `true` 走 SSL（465），其餘走 STARTTLS |
| `SMTP_USER` / `SMTP_PASS` | 寄件帳號 |
| `NOTIFY_FROM` | 寄件人位址（預設同 `SMTP_USER`） |
| `SMTP_ALLOW_SELF_SIGNED` | 內網自簽憑證時設 `true` |

未設定 `SMTP_HOST` 時，若 `SMTP_USER` 是 Gmail／Outlook／Yahoo 會自動帶入該服務的 SMTP 主機（gmail → smtp.gmail.com:587 等），因此只要填帳號與應用程式密碼即可。

- 結果紀錄：最近一次寄送（時間、成功與否、錯誤訊息）留在記憶體，由 `admin.notifySettings` 回傳給後台；重啟後清空。
- 開發驗證：`scripts/smtp-sink.mjs`（本機最小 SMTP 接收器）＋ `scripts/notify-smoke.ts` 可離線驗證整條寄送流程。

### 管理員即時推播（`server/push.ts`）

- `bookings.create` 成功後非同步呼叫 `sendAdminPush(buildPendingBookingPush(created))`；已核准預約改日期或時間而回到 pending 時，同樣推播「異動待審核」。預約存檔不因推播失敗而回滾。
- `web-push` 以伺服器端 VAPID 金鑰加密送往 `pushSubscriptions` 的每台裝置。公開 VAPID 金鑰只經 `admin.pushSettings` 回傳給已通過後台驗證的瀏覽器；私密金鑰不離開伺服器。
- `client/public/push-sw.js` 在背景顯示通知，點擊後開啟 `/admin`；`client/public/manifest.webmanifest` 讓 iPhone／iPad 可加入主畫面並依 Web Push 規則授權。

## 時間規則（`shared/slots.ts`）

| 常數／函式 | 說明 |
| --- | --- |
| `DAY_START` / `DAY_END` | 08:00 / 20:00 開放時間 |
| `BREAK_START` / `BREAK_END` | 12:00 / 13:00 午休 |
| `TIME_STEP_MINUTES` / `MIN_DURATION_MINUTES` | 15 / 15 分鐘 |
| `PERIOD_WINDOWS` | 上午 08–12、下午 13–17、晚間 17–20 |
| `validateTimeRange(start, end)` | 回傳 `TimeIssue \| null`，涵蓋格式、單位、順序、長度、開放時間與午休 |
| `rangesOverlap(a, b)` | 區間重疊（首尾相接不算） |
| `durationMinutes` / `formatDuration` | 分鐘數與「1 小時 30 分」字串 |
| `periodsOf` / `formatPeriods` | 一筆預約涵蓋的區段 |

## 後端介面（tRPC `bookings`）

| 程序 | 型別 | 說明 |
| --- | --- | --- |
| `bookings.listRange` | query | 依起訖日期取回預約，依日期與開始時間排序 |
| `bookings.byDay` | query | 取回單日預約，依開始時間排序 |
| `bookings.search` | query | 主題／預約人／日期區間／區段搜尋（區段以開始時間落入 `PERIOD_WINDOWS` 篩選） |
| `bookings.create` | mutation | 驗證時間 → 檢查鎖定 → 檢查重疊 → 寫入 → 再檢查重疊（撤回自己） |
| `bookings.update` | mutation | 改日期或時間時檢查鎖定與重疊；寫入後若仍重疊則回復原時間 |
| `bookings.remove` | mutation | 取消預約；以 Email 通知預約人 |
| `admin.approveBooking` | mutation | 需權杖；核准待審核預約、寫入 `approvedAt`，回傳是否寄出通知 |
| `admin.rejectBooking` | mutation | 需權杖；退回（刪除）並寄未核准通知，可附原因 |

其餘程序：

| 程序 | 型別 | 說明 |
| --- | --- | --- |
| `locks.list` | query | 公開查詢所有鎖定日期（前台月曆需要） |
| `admin.unlock` | mutation | 以 `ADMIN_PASSCODE` 換取簽章權杖 |
| `admin.lockDates` | mutation | 需權杖；批次鎖定日期並寫入原因 |
| `admin.removeLocks` | mutation | 需權杖；解除指定鎖定 |
| `admin.notifySettings` | query | 需權杖；回傳收件信箱、開關、寄件伺服器／帳號／來源、是否已有密碼與最近寄送結果 |
| `admin.saveSmtpSettings` | mutation | 需權杖；儲存寄件帳號（密碼留空＝沿用），清空伺服器或帳號時一併清除密碼 |
| `admin.saveNotifySettings` | mutation | 需權杖；儲存收件信箱與通知開關 |
| `admin.sendTestNotification` | mutation | 需權杖；寄一封測試信 |
| `admin.pushSettings` | query | 需權杖；回傳訂閱所需的公開 VAPID 金鑰與已啟用裝置數 |
| `admin.subscribePush` / `admin.unsubscribePush` | mutation | 需權杖；新增或移除目前瀏覽器的 Web Push 訂閱 |
| `admin.sendTestPush` | mutation | 需權杖；推送測試通知至所有已啟用管理裝置 |

後台驗證見 `server/admin-auth.ts`：密碼以 SHA-256 定時比較，權杖為 HMAC（以 `MANUS_JWT_SECRET` 為密鑰），密碼變更後舊權杖立即失效。

所有程序皆為公開程序（課內共用、無登入）。輸入以 zod 驗證日期格式、實際存在的日期、時間格式與欄位長度；時間規則錯誤回 `BAD_REQUEST`、重疊回 `CONFLICT`、鎖定日期回 `PRECONDITION_FAILED`。

## 前端結構

```
client/src/
  pages/Home.tsx                 版面組合、月份與選取日期狀態、帶入空檔時間
  components/booking/
    BookingCalendar.tsx          月曆格線與日期格（時間條、筆數、空檔段數）
    YearRail.tsx                 12 個月導覽與每月預約數
    DayPanel.tsx                 當日時間軸、預約與空檔清單（桌機側欄／手機底部面板）
    BookingDialog.tsx            新增／修改／取消預約對話框（自訂開始與結束時間）
    MonthStats.tsx               月度時數統計與區段分布
    SearchPanel.tsx              搜尋與篩選結果清單（區段篩選）
    slot-ui.tsx                  時間條、指示燈等共用小元件
    BrandMark.tsx                品牌標誌（前台與後台共用）
  lib/booking-utils.ts           分組、重疊查詢、空檔計算、月度統計、時間顯示名稱
  pages/Admin.tsx                後台入口：密碼解鎖、頁籤切換
  components/admin/
    AdminOverview.tsx            年度彙整報表、逐月表、區段分布、預約人排行、CSV
    AdminBookings.tsx            全預約篩選、修改、代客新增、CSV
    AdminLocks.tsx               月曆多選批次鎖定、當月鎖定清單與解除
    AdminPush.tsx                管理員裝置的瀏覽器推播啟用、停用與測試
    AdminNotify.tsx              預約人 Email 開關、測試信收件信箱、寄件帳號表單與測試寄信
  lib/admin.ts                   權杖儲存（sessionStorage）與 CSV 匯出
```

狀態由 `useState` 管理（目前月份、選取日期、檢視模式、對話框初始時間），年度與開放期間來自 `period.get`（`useBookingPeriod` hook），資料以 tRPC query 取得；mutation 成功後 invalidate `bookings`、`period` 相關 query。

統計規則：`computeMonthStats()` 以實際分鐘數計算使用率（當月天數 × 600 分鐘為分母），並以 `PERIOD_WINDOWS` 彙整上午／下午／晚間三個區段的筆數、時數與最忙區段。

## 設計

三種候選風格（機率為隨機取樣的低機率分佈）：

- 工業儀表風：像產線看板與量測儀器（0.62）
- 日式文具風：紙張、格線與印章（0.27）
- 科技深色風：霓虹線條與玻璃面板（0.11）

採用 **工業儀表風（Industrial Instrument）**：

- **設計流派**：日本汽車零件廠的產線管理看板（Toyota 看板、安燈系統）與精密量測儀器面板。
- **核心原則**：資訊密度高但秩序分明；狀態一眼可辨（空／已佔用）；觸控與滑鼠皆易操作；不用裝飾性插圖，讓數字與時間成為主角。
- **色彩哲學**：以廠房水泥灰綠為底（紙張感），深墨藍作文字；品牌色「車燈琥珀」代表光與可預約的空檔，已預約時間則用深墨藍實心，形成明暗對比——就像車燈亮與不亮。
- **版面範式**：三欄不對稱工作台——左側月份軌道、中央月曆矩陣、右側當日明細；統計條橫跨月曆下方，像儀表板下緣的讀數列。
- **識別元素**：① 每個日期格內的當日時間條（琥珀＝空、墨藍＝已預約）；② 等寬字體的日期與時間讀數；③ 髮絲線邊框與 2px 琥珀色上緣線。
- **互動哲學**：點一下就選取，再點空檔就帶入時間；所有變更即時反映在月曆上，不需重新整理。
- **動畫**：選取日期以琥珀色外框淡入（150ms）；對話框以 180ms 縮放淡入；時間條與指示燈狀態變化以背景色過渡；重新載入月曆時僅淡入，不做位移特效。
- **字體系統**：標題與數字用 JetBrains Mono（讀數感），中文內文用 Noto Sans TC；層級以字重與字距區分，日期數字大一級。
- **品牌本質**：給車燈廠的會議室排程儀表；沉穩、精確、可靠。
- **品牌語調**：短句、動詞開頭、直接講結果。例：「點日期，看空檔。」「這個時間已經有人了。」
- **字標與標誌**：方形墨藍底加上一道向右上的琥珀色光束切角，象徵車燈投射；字標「車燈廠 · 會議室」以等寬字緊排。
- **品牌色**：車燈琥珀 `#E4A33C`。
