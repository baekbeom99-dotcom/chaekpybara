# Firebase 기반 3-모드 독서행사 웹앱 Implementation Plan

**Goal:** Google Sheets 연동을 제거하고 최소 트래픽 Cloud Firestore 동기화, 학생 독서시간·포인트 관리자 모드, 상품 메뉴판·장바구니·QR 결제 키오스크 모드를 구현한다.

**Tech Stack:** React 19, TypeScript, Vite 6, Firebase (`firebase/app`, `firebase/firestore`), Vitest, `idb`, `qrcode`, `html5-qrcode`.

---

### Task 1: 타입·설정·기본 상품 카탈로그 & 순수 도메인 로직 (TDD)
- Update `src/types/reading.ts` (`FirebaseConfig`, `KioskProduct`, `CartItem`, `StudentRecord`, `AppMode`, updated `AppSettings`).
- Create `src/core/studentLedger.ts` + `src/core/studentLedger.test.ts`:
  - `applySessionDeltaToStudent()` (idempotent delta update using `claimedSessions[sid]`)
  - `executeKioskPurchase()` (verifies QR claim if needed + checks balance & product stocks + deducts points & stock + records itemized `spendHistory`)
  - `adjustStudentStats()` (admin adjustment of `activeReadingSec` & `earnedPoints` / `spentPoints`)
- Run `vitest run` to verify TDD pass.

### Task 2: Firebase Firestore 최소 트래픽 클라이언트 & IndexedDB 로컬 폴백
- Create `src/services/firebaseClient.ts` (lazy app initialization per config, `syncSessionDeltaToFirestore`, `fetchAllStudentsFromFirestore`, `adminUpdateStudentInFirestore`, `adminDeleteStudentInFirestore`, `fetchCatalogFromFirestore`, `saveCatalogToFirestore`, `checkoutCartInFirestoreTransaction`, `testFirebaseConnection`).
- Update `src/services/storage.ts` & `src/core/configQr.ts` (local IndexedDB fallback for students/catalog + Firebase config sharing via QR).
- Remove obsolete `src/services/gasClient.ts` and `src/constants/appsScriptTemplate.ts`.

### Task 3: 학생 모드 최소 트래픽 동기화 & 상단 모드 전환 UI
- Update `src/components/StudentKiosk.tsx` (sync delta ONLY on `FINISHED` / `NOISE_EXIT` / `120s` interval when `activeReadingSec` actually grew; clean header actions for `키오스크 모드` and `관리자 모드`).
- Update `src/components/ReceiptScreen.tsx` (show Firebase sync status instead of Google Sheets).

### Task 4: 키오스크 모드 (`src/components/KioskStorefront.tsx` + `src/components/KioskStorefront.test.tsx`)
- Menu board grid (emoji, name, price P, remaining stock) + Cart dock (`+`/`-`, remove, total P) + `[QR 스캔하고 결제하기]` → camera QR scan + HMAC verification + atomic checkout + completion banner.
- TDD test covering cart add/increment, insufficient balance rejection, and successful QR checkout updating balance & stock.

### Task 5: 관리자 모드 (`src/components/AdminConsole.tsx` + `src/components/AdminConsole.test.tsx`)
- Tab 1 (`학생 데이터 관리`): on-demand `[새로고침]`, student search, per-student reading time & points cards, tap student to edit reading time (`분`/`초` or `±1분`), adjust accumulated points (`±10P` or exact), view itemized purchase history, add/delete student, CSV export.
- Tab 2 (`키오스크 상품 관리`): CRUD for products (`emoji`, `name`, `price`, `stock`, `enabled`).
- Tab 3 (`Firebase & 기준 설정`): paste Firebase config JSON or form fields, connection test, Firestore setup guide, Config QR sharing, reading/noise thresholds.

### Task 6: 통합 (`src/App.tsx`, `src/index.css`) 및 전체 검증
- Wire 3 modes (`STUDENT` / `KIOSK` / `ADMIN`) in `src/App.tsx` with PIN guard for `ADMIN` (and convenient switch back).
- Add cute pastel-neumorphic styles for Kiosk menu cards, Cart dock, and Admin editor controls in `src/index.css`.
- Run `npx.cmd tsc -b --noEmit`, `npx.cmd vitest run`, `npm.cmd run build`, and verify live on `http://localhost:5199/` via browser subagent.
