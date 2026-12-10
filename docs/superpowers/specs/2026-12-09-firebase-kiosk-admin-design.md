# Firebase 기반 3-모드(학생 · 키오스크 · 관리자) 독서행사 웹앱 설계 명세서

**날짜:** 2026-12-09  
**목표:** 기존 Google Sheets 연동을 **Cloud Firestore(Firebase)** 기반으로 전환하여 트래픽을 최소화하면서 학생별 독서 시간·누적 포인트를 중앙 관리하고, 상품 메뉴판·장바구니·QR 결제가 가능한 **키오스크 모드**와 **관리자 모드**를 제공한다.

---

## 1. 트래픽 최소화 원칙 (Firestore 무료 티어 최적화)
1. **실시간 리스너(`onSnapshot`) 미사용:** 상시 구독을 열지 않고, 필요한 시점에만 단건 읽기(`getDoc`/`getDocs`)를 수행합니다.
2. **학생 모드 최소 쓰기(Delta Sync):**
   - 로컬 `IndexedDB`는 1초마다 저장하여 브라우저 새로고침·방전 시에도 데이터를 보존합니다.
   - Firestore 전송은 **세션 종료(`FINISHED`)**, **소음 퇴장(`NOISE_EXIT`)**, 그리고 **안전 체크포인트(`120초` 주기, 단 직전 동기화 대비 `activeReadingSec`가 실제로 증가한 경우에만)** 실행합니다.
   - `claimedSessions[sessionId]`에 직전 반영된 `sec`/`pts`를 기록하여 **증분(delta)만 누적**하므로 중복·누락 없이 1세션당 보통 1~3회 쓰기로 동작합니다.
3. **상품 카탈로그 단일 문서화:**
   - 모든 상품을 `events/{eventId}/meta/catalog` **1개 문서**에 배열로 저장하여, 키오스크·관리자 로딩 시 상품 수와 무관하게 **단 1회 읽기**만 소비합니다.
4. **관리자 모드 온디맨드 조회:**
   - 관리자 모드 진입 시 1회 조회 + `[새로고침]` 버튼 클릭 시에만 재조회합니다.

---

## 2. Firestore 데이터 모델
* **학생 문서 (`events/{eventId}/students/{studentKey}`)**
  - `studentName`: 학생 이름
  - `earnedPoints`: 누적 적립 포인트
  - `spentPoints`: 누적 사용 포인트
  - `activeReadingSec`: 누적 실제 독서 시간(초)
  - `peakNoise`: 최고 소음 수치
  - `claimedSessions`: `{ [sessionId]: { sec, pts, peak, updatedAt } }`
  - `spendHistory`: `[{ id, amount, itemsSummary, items, spentAt }]`
  - `updatedAt`: ISO 타임스탬프
* **상품 카탈로그 문서 (`events/{eventId}/meta/catalog`)**
  - `items`: `[{ id, name, price, stock, emoji, enabled }]`
  - `updatedAt`: ISO 타임스탬프

---

## 3. 3개 모드 기능 명세

### 3.1 학생 모드 (`STUDENT`)
- 이름 단일 입력 → 카메라/마이크 3초 소음 측정 → 대형 카메라(좌) + 포인트/시간/소음(우) → 자리 이탈 시 화면 붉은 테두리 → 종료 시 서명 QR 영수증 발급 및 Firebase 증분 동기화.

### 3.2 키오스크 모드 (`KIOSK`)
- **메뉴판(좌측):** 상품명, 이모지, 포인트 가격(`P`), 남은 재고 수량(`stock`) 표시. 품절(`stock <= 0`) 또는 비활성 상품 선택 제한.
- **장바구니 & 결제(우측):** 담은 상품 수량 `+`/`-`, 합계 포인트 계산, `[QR 스캔하고 결제하기]` 버튼.
- **QR 결제 트랜잭션:**
  1. 카메라(`QrScannerPanel`)로 학생 영수증 QR을 스캔하고 HMAC 서명을 검증합니다.
  2. 단일 Firestore 트랜잭션으로 ① 아직 미반영된 QR 포인트가 있으면 `claimedSessions`를 확인해 자동 적립(이중 적립 방지), ② `잔액 >= 합계` 및 상품별 `재고 >= 주문수량` 검증, ③ `spentPoints` 차감 + `spendHistory` 기록 + 상품 `stock` 차감을 원자적으로 처리합니다.
  3. Firebase 미설정 상태에서는 로컬 `IndexedDB` 지갑/카탈로그로 동일 로직을 시뮬레이션합니다.

### 3.3 관리자 모드 (`ADMIN`, PIN 보호)
- **학생 데이터 관리:** 학생별 누적 독서 시간(`MM:SS`), 적립·사용·잔액 조회, 학생 터치 시 **독서 시간·누적 포인트 직접 수정(가감/직접 입력)**, 구매/차감 내역 확인, 학생 추가/삭제, CSV 내보내기.
- **상품 관리:** 키오스크 메뉴판 상품 추가·수정·삭제(상품명, 가격, 재고, 이모지, 판매 여부).
- **Firebase 설정 & 태블릿 공유:** Firebase Web Config JSON 붙여넣기 또는 개별 입력, 연결 테스트, Firestore 보안 규칙 안내, **태블릿 일괄 설정 QR** 생성(학생/키오스크 태블릿이 스캔 한 번으로 Firebase 설정과 비밀키 공유).
