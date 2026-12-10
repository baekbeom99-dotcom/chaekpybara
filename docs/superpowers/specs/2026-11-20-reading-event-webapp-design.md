# 독서행사용 태블릿 웹앱 설계 명세서

**날짜:** 2026-11-20  
**대상 기기:** 태블릿 가로 화면 (iPad Safari / Android Chrome, PWA 지원)  
**효과음:** 없음 (마이크 입력 전용 Web Audio API 사용, 스피커 출력 및 오디오 파일 없음)

---

## 1. 시스템 개요 및 아키텍처

행사장 내 공용 또는 학생별 태블릿에서 전면 카메라(독서 자세/착석 감지)와 마이크(주변 소음 측정)를 이용해 **실제 독서 시간**을 측정하고, 이에 비례하여 **행사 화폐용 포인트**를 지급하는 서버리스 웹앱입니다.  
로컬 브라우저 종료·배터리 방전 등에 의한 데이터 유실과 부정 적립을 막기 위해 **IndexedDB 매초 저장 + 30초 주기 Google Sheets 자동 체크포인트 + HMAC-SHA256 서명 QR 영수증**의 이중 안전장치를 사용합니다.

```mermaid
graph LR
    Cam[전면 카메라] -->|MediaPipe FaceLandmarker| Motion[모션/자세 판정기]
    Mic[마이크] -->|Web Audio AnalyserNode| Noise[소음/퇴장 판정기]
    Motion --> Engine[독서 세션 상태 머신]
    Noise --> Engine
    Engine -->|1초마다 로컬 저장| IDB[(IndexedDB)]
    Engine -->|30초/상태전환 체크포인트| Sync[오프라인 재전송 큐]
    Sync -->|HTTPS POST| GAS[Google Apps Script -> Google Sheets]
    Engine -->|종료/퇴장 시 생성| QR[HMAC 서명 QR 영수증]
    QR -->|교사 스캐너| Teacher[교사 정산/설정 모드]
    Teacher -->|부스 정산/화폐 차감| GAS
```

---

## 2. 핵심 기능 명세

### 2.1 태블릿 가로 화면 UI 및 상태 흐름
- **세로 화면 차단:** 뷰포트가 세로(`height > width`)일 경우 `"태블릿을 가로로 돌려주세요"` 전체 오버레이를 표시하고 측정/입장을 안내합니다.
- **화면 절전 방지:** 세션 시작 버튼 클릭 시 `navigator.wakeLock.request('screen')`을 요청하고, `visibilitychange` 시 자동 재획득합니다.
- **4가지 주요 화면 상태:**
  1. **입장/준비(`SETUP`)**: 학생 이름·번호(또는 좌석번호) 입력, `[권한 확인 및 주변 소음 3초 측정 후 시작]` 버튼. 우측 상단 교사 메뉴(PIN 보호) 제공.
  2. **독서 측정(`READING` / `PAUSED_AWAY` / `PAUSED_MANUAL`)**:
     - 좌측(64%): 대형 `MM:SS` 실제 독서 시간(tabular-nums), 실시간 포인트, 현재 상태 배지, 소음 경고 배너.
     - 우측(36%): 소형 전면 카메라 미러 프리뷰(얼굴 가이드 프레임 + 고개 각도 상태), 실시간 소음 게이지(평균선·경고선·퇴장선 표시), `[독서 종료 및 정산]` 버튼.
     - **시간 제외 시 붉은 테두리:** `PAUSED_AWAY` 상태 진입 시 화면 전체 바깥 테두리에 선명한 붉은색(`14px` border + red inner glow)을 표시하고 독서 시간 증가를 즉시 멈춥니다.
  3. **소음 퇴장 잠금(`NOISE_EXIT`)**:
     - 기준치 이상 소음이 지속되면 화면을 잠그고 **최고 소음 수치**와 **발생 시각**을 기록·표시합니다.
     - 현장 직원이 `[직원 확인(PIN)]`을 눌러 ① 독서 재개 ② 현재 포인트 보존 정산 ③ 포인트 몰수 초기화를 판단합니다.
  4. **정산 및 QR 영수증(`FINISHED`)**:
     - 최종 인정 독서 시간, 획득 포인트, Google Sheets 전송 상태, 위변조 방지 QR 영수증을 표시합니다.

### 2.2 전면 카메라 모션 인식 (안정성 최우선)
- `@mediapipe/tasks-vision` `FaceLandmarker` (`GPU` delegate, `VIDEO` mode)를 사용하며, 태블릿 발열·배터리 절감을 위해 `480x360` 오프스크린 캔버스에 약 10 FPS로 추론합니다.
- 4x4 `facialTransformationMatrixes`에서 오일러 각(`yaw`, `pitch`)을 추출합니다.
- **독서 인정 조건:** 얼굴 1개 이상 감지 AND `|yaw| <= 32°` AND `-40° <= pitch <= 25°` (정면 또는 아래 책 방향 응시).
- **디바운싱:** 깜빡임·책장 넘김 등 순간 이탈을 무시하기 위해 `1.5초` 유예 후 `PAUSED_AWAY`로 전환합니다. 복귀 시 `0.4초` 유지 후 `READING`으로 재개합니다.

### 2.3 마이크 소음 측정 및 퇴장 규칙
- `navigator.mediaDevices.getUserMedia({ audio: true })` → `AudioContext` → `AnalyserNode` (단, `audioCtx.destination`에는 연결하지 않아 스피커 출력 0).
- 프레임별 RMS 에너지를 `0 ~ 100` 지각 스케일(dBFS 매핑)로 변환합니다.
- **시작 전 3초 캘리브레이션:** 행사장 주변 소음을 3초간 측정해 `baselineAverage`를 산출하며, 교사 설정에서 오프셋/배수를 조정할 수 있습니다.
- **경고 및 퇴장:**
  - `level > averageNoise + warningMargin` (초기 3초 평균 또는 이동 평균 대비 초과): 주황색 경고 배너 표시 + `warningCount` 누적.
  - `level >= exitThreshold` 상태가 `400ms` 이상 지속: 해당 구간의 **최고 소음 수치(`peakNoise`)**와 **발생 시각(`peakNoiseTime`)**을 확정 기록하고 `NOISE_EXIT` 상태로 전환, 즉시 체크포인트 전송.

### 2.4 포인트 지급 및 교사 전달(Google Sheets + QR 영수증)
- **포인트 산출:** 기본 `1분 = 10P` (`6초 = 1P`, 교사 설정에서 변경 가능). `Math.floor((activeReadingSeconds * pointsPerMinute) / 60)`.
- **Google Sheets 자동 체크포인트:**
  - `sessionId`를 멱등키(Idempotency Key)로 사용하여 Google Apps Script 웹앱으로 `POST` (`text/plain` JSON으로 CORS preflight 회피).
  - 동일 `sessionId` 행이 있으면 최신 시간·포인트·소음 로그로 덮어쓰기(Upsert)하므로 30초마다 보내도 중복 적립되지 않습니다.
  - 오프라인 시 `IndexedDB`의 `syncQueue`에 적재 후 네트워크 복구 시 자동 재전송합니다.
- **교사용 모드 (`/teacher` 또는 PIN 메뉴):**
  1. **실시간 현황 / Apps Script 3분 설정 가이드:** 복사 가능한 `Code.gs` 스크립트, 웹앱 URL 테스트, 태블릿 일괄 등록용 **설정 공유 QR** 생성.
  2. **부스 QR 스캐너 & 화폐 정산:** 학생 QR 영수증 스캔 → `HMAC-SHA256` 서명 검증 → 중복 스캔 방지(`redeemedSessions`) → 포인트 합산/차감(행사 화폐 사용) 및 시트 기록.
