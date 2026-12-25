# 沙盒：在本機試整個網站

```sh
yarn install
yarn --cwd functions install
yarn sandbox
```

需要 JDK 21 以上（Firebase 模擬器）。起來之後開 <http://localhost:9500>，按「登入」，在彈出的視窗挑一個帳號：

| 帳號                  | 身分           | 適合試                                             |
| --------------------- | -------------- | -------------------------------------------------- |
| speaker@example.test  | 議長           | 公文與法令編輯、發布、帳號管理、郵寄清單           |
| chairman@example.test | 主席           | 審查修正草案（班代大會以外的法律也由主席核可公布） |
| judge@example.test    | 評議委員會主委 | 評議委員會的文書、被指定閱覽的保密公文             |
| member@example.test   | 班代           | 以協作者身分編輯草稿                               |
| student@example.test  | 沒有職位       | 起草並送出修正草案、沒有權限時看到什麼             |

- 啟動時會放進幾份虛構公文、一部虛構法令〈沙盒委員會組織條例〉（`SC999`，有兩個版本可以比較）、一份待審的修正草案，以及目前公開法令的副本。
- 寄出的信不會寄出，存在 `sandbox/out/mail/`，一封一個 `.html` 和一個收件資訊 `.json`。審查信裡的連結指向正式站，把網域換成 `localhost:9500` 就能開。
- 上傳附件不會上傳到雲端硬碟，只會拿到一個 `example.test` 的假連結。
- 公報：以 chairman@example.test 開 `/manage/gazette`。模擬器不會自己跑排程，按「立即執行」就會彙整 2026 年 11 月號（裡面放了幾份那個月的虛構公文）。訂閱的確認信與測試信一樣寄到 `sandbox/out/mail/`。
- 資料只在模擬器裡，停掉（Ctrl+C）就沒了。模擬器介面在 <http://127.0.0.1:4000>。
- **例外：法令列表與全文搜尋仍讀正式的 Algolia 索引（唯讀）**，所以列表上不會出現虛構法令；請直接開 `/legislation/SC999` 或 `/manage/legislation/SC999`。
- `SANDBOX_OFFLINE=1` 不複製公開法令；`SANDBOX_PORT` 換開發伺服器的埠號。

## 它怎麼保證碰不到正式資料

- 專案名稱是 `demo-cksc-law`。`demo-` 開頭的專案沒有任何 Google 服務會回應，只有本機模擬器。
- 網頁端只有在開發伺服器且 `SANDBOX=1` 時才連模擬器（`quasar.config.ts` 的 `build.defineEnv`），正式建置裡沒有這段程式。
- Functions 端看的是模擬器自己設的 `FUNCTIONS_EMULATOR`：寄信、雲端硬碟、IndexNow、Sentry 在模擬器裡都是關的（`functions/src/emulator.ts`）。
