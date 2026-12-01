# 代購與分攤手帳

GitHub Pages 提供公開的靜態程式。帳目使用 Firebase Authentication 的 Google 登入與 Cloud Firestore 儲存；不同帳號各有自己的帳本，不會互相共用。

**部署前須完成以下 Firebase 設定與規則測試。設定未完成時，網站只會顯示登入設定未完成的提示，不會開放帳本。** 網站原始碼仍是公開的；請勿把真實帳目、備份檔或服務帳戶金鑰放進儲存庫。

## 建立 Firebase 專案

1. 在 [Firebase console](https://console.firebase.google.com/) 建立或選取自己的專案，註冊 Web 應用程式，取得 Firebase Web 設定物件。
2. 開啟 Authentication，在 Sign-in method 啟用 Google 登入並選擇專案支援電子郵件。
3. 在 Authentication 的 Settings → Authorized domains 加入 GitHub Pages 的網域，例如 `example.github.io`（只填網域，不含 `https://` 或路徑）。也要保留 Firebase 設定中的 `authDomain`。
4. 建立 Cloud Firestore 資料庫，初始選擇鎖定／正式模式。**在輸入真實資料之前**，到 Rules 編輯器貼上本專案 `firestore.rules` 的全部內容並發布。規則只允許登入的使用者存取 `/users/{自己的 UID}/ledger/current`；其他路徑一律拒絕。
5. 將 `firebase-config.js` 的 `null` 替換為 Firebase 主控台提供的 Web 設定物件，例如：

   ```js
   window.LEDGER_FIREBASE_CONFIG = {
     apiKey: "你的 Web API key",
     authDomain: "你的專案.firebaseapp.com",
     projectId: "你的專案 ID",
     appId: "你的 Web app ID"
   };
   ```

   Firebase Web 設定中的 API key 是公開識別資訊，不是資料庫密碼。存取保護依靠已部署的 Firestore Security Rules。**不要提交服務帳戶 JSON、私密金鑰或實際備份。** 若 Firebase 主控台提供其他 Web 設定欄位，可一併加入。
6. 將這些檔案提交至 GitHub Pages 的發布分支。確認載入網站後可用 Google 登入、寫入及重新載入，登出後看不到帳目。使用另一個 Google 帳號確認只看到空白帳本，並以 Firestore Rules Playground 或 Emulator 測試跨 UID 讀寫都遭拒絕。上述測試完成前，不要輸入真實資料。

## 使用與轉移

首次登入的帳本是空白的。Google 登入後，帳目只寫進該 Google 帳號對應的雲端文件；同一帳號可在其他裝置登入讀取。Firebase SDK 的本機帳目離線快取未啟用。網頁必須能連到雲端才能讀寫；儲存失敗會提示且不會當作成功。

舊網站和新網站使用不同網址，資料不會自動搬移。先在舊網站「匯出備份」，登入新網站後選「匯入備份」。匯入將取代該帳號目前的雲端帳本，請先備份。備份是未加密的完整帳目檔案，請妥善保存。

多個裝置同時編輯時，若另一裝置先完成儲存，較舊版本的寫入會被拒絕，避免覆蓋；請先保留尚未儲存的文字，重新整理後再操作。每個帳本目前使用一個 Firestore 文件，資料接近單筆文件大小上限時會拒絕儲存並提示先備份、精簡。Firebase 服務額度、成本與設定由專案擁有者管理。

相關文件：[Google 登入](https://firebase.google.com/docs/auth/web/google-signin)、[Firestore 規則](https://firebase.google.com/docs/firestore/security/rules-conditions)、[Firebase Web 設定](https://firebase.google.com/docs/web/setup)。
