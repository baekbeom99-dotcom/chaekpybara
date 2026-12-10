# 독서행사용 태블릿 웹앱 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 태블릿 가로 화면에서 전면 카메라 독서 인식, 마이크 소음 경고/퇴장, 붉은 테두리 알림, 포인트 산출, Google Sheets 자동 체크포인트 및 서명 QR 교사 정산을 지원하는 서버리스 웹앱을 구현한다.

**Architecture:** Vite + React + TypeScript 기반 정적 웹앱으로, 순수 도메인 로직(머리 각도 계산, 독서 상태 머신, 소음 판정기, HMAC 서명/검증, 오프라인 동기화 큐)을 UI·하드웨어 어댑터(MediaPipe FaceLandmarker, Web Audio AnalyserNode, IndexedDB)와 분리하여 단위 테스트 가능하게 설계한다. 교사 설정·Apps Script 가이드·QR 스캐너는 동일 앱 내 PIN 보호 모드로 통합 제공한다.

**Architecture Diagram:**
```mermaid
graph TD
    subgraph "Hardware Adapters (Browser)"
        CAM[useFaceReadingDetector<br/>MediaPipe FaceLandmarker]
        MIC[useNoiseMonitor<br/>Web Audio AnalyserNode]
        WL[useWakeLock]
    end
    subgraph "Pure Domain Core (Vitest Tested)"
        HP[headPose.ts<br/>Matrix -> Yaw/Pitch]
        SM[sessionMachine.ts<br/>Timer, Red Border, Points]
        ND[noiseDetector.ts<br/>Baseline, Warn, Exit+Peak]
        CR[qrReceipt.ts<br/>HMAC-SHA256 Sign/Verify]
        SQ[syncQueue.ts<br/>Idempotent Checkpoint Queue]
    end
    subgraph "Persistence & UI"
        IDB[storage.ts<br/>IndexedDB]
        GAS[gasClient.ts<br/>Apps Script Upsert]
        UI[StudentStage & TeacherConsole]
    end
    CAM --> HP --> SM
    MIC --> ND --> SM
    SM --> IDB
    SM --> SQ --> GAS
    SM --> CR --> UI
    WL --> UI
```

**Tech Stack:** React 19, TypeScript, Vite 6, Vitest, `@mediapipe/tasks-vision`, `qrcode`, `html5-qrcode`, `lucide-react`, `idb`.

**Spec:** [2026-11-20-reading-event-webapp-design.md](file:///c:/Antigravity/book/docs/superpowers/specs/2026-11-20-reading-event-webapp-design.md)

## Global Constraints
- 태블릿 가로 화면(Landscape) 최적화 및 세로 화면 안내 오버레이 필수
- 효과음 일절 없음 (스피커 출력, `<audio>`, `AudioContext.destination` 연결 금지)
- 시간 제외(`PAUSED_AWAY`) 시 화면 바깥 테두리에 붉은색(`14px`) 즉시 표시
- 소음 기준치 초과 퇴장 시 최고 소음 수치와 발생 시각을 기록하고 현장 직원(PIN) 판단에 따름
- 모든 도메인 로직은 Vitest TDD로 검증 후 UI 통합 및 `tsc` + `vite build` 통과 필수

---

### Task 1: Vite + React + TypeScript + Vitest 프로젝트 초기화
**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/types/reading.ts`, `src/main.tsx`, `src/App.tsx`, `src/index.css`
- [ ] Vite React-TS 프로젝트 구성 및 의존성 설치 (`@mediapipe/tasks-vision`, `qrcode`, `@types/qrcode`, `html5-qrcode`, `lucide-react`, `idb`, `vitest`, `@testing-library/react`, `jsdom`)
- [ ] `src/types/reading.ts`에 공통 세션·설정·체크포인트·소음·QR 타입 정의
- [ ] `npm.cmd run build` 및 `npx.cmd vitest run` 기본 동작 확인

### Task 2: 머리 각도 계산 및 독서 자세 판정기 (`src/core/headPose.ts`)
**Files:**
- Create: `src/core/headPose.ts`, `src/core/headPose.test.ts`
- [ ] TDD: 4x4 변환 행렬에서 `yaw`, `pitch` 추출 및 독서 허용 각도(`|yaw| <= maxYaw`, `minPitch <= pitch <= maxPitch`) 판정 실패 테스트 작성
- [ ] 구현: 행렬 분해 및 `isReadingPosture()` 함수 작성
- [ ] Vitest 실행 및 통과 확인

### Task 3: 마이크 소음 판정 및 최고치·시각 기록기 (`src/core/noiseDetector.ts`)
**Files:**
- Create: `src/core/noiseDetector.ts`, `src/core/noiseDetector.test.ts`
- [ ] TDD: RMS/dBFS 정규화, 초기 3초 캘리브레이션 평균 산출, 평균 초과 경고 상태, 기준치 이상 지속 시 `NOISE_EXIT` 판정 및 `peakNoise`/`peakNoiseTime` 갱신 테스트 작성
- [ ] 구현: `calculateNoiseLevel()`, `NoiseMonitorState`, `stepNoiseSample()` 순수 함수 구현
- [ ] Vitest 실행 및 통과 확인

### Task 4: 독서 세션 상태 머신 & 포인트 계산 (`src/core/sessionMachine.ts`)
**Files:**
- Create: `src/core/sessionMachine.ts`, `src/core/sessionMachine.test.ts`
- [ ] TDD: `READING` <-> `PAUSED_AWAY`(1.5초 유예, 붉은 테두리 플래그), `NOISE_EXIT` 잠금 및 직원 판단 3종 액션(`RESUME`, `FINISH_KEEP_POINTS`, `FORFEIT_RESET`), 포인트 산출 테스트 작성
- [ ] 구현: 불변 상태 전이 함수 `tickSession()`, `applyNoiseEvent()`, `resolveNoiseExit()`, `calculatePoints()` 작성
- [ ] Vitest 실행 및 통과 확인

### Task 5: HMAC-SHA256 서명 QR 영수증 & Google Apps Script 동기화 큐 (`src/core/qrReceipt.ts`, `src/core/syncQueue.ts`, `src/services/gasClient.ts`, `src/services/storage.ts`)
**Files:**
- Create: `src/core/qrReceipt.ts`, `src/core/qrReceipt.test.ts`, `src/core/syncQueue.ts`, `src/core/syncQueue.test.ts`, `src/services/gasClient.ts`, `src/services/storage.ts`, `src/constants/appsScriptTemplate.ts`
- [ ] TDD: QR 페이로드 직렬화·HMAC 서명 생성 및 변조 시 검증 실패 테스트, 오프라인 체크포인트 큐 중복 병합(동일 `sessionId` 최신화) 테스트 작성
- [ ] 구현: Web Crypto API 기반 서명/검증, `IndexedDB` 영속화, `Apps Script` POST 클라이언트 및 복사 가능한 `Code.gs` 템플릿 작성
- [ ] Vitest 실행 및 통과 확인

### Task 6: 브라우저 하드웨어 훅 (`src/hooks/useFaceReadingDetector.ts`, `src/hooks/useNoiseMonitor.ts`, `src/hooks/useWakeLock.ts`)
**Files:**
- Create: `src/hooks/useFaceReadingDetector.ts`, `src/hooks/useNoiseMonitor.ts`, `src/hooks/useWakeLock.ts`
- [ ] MediaPipe `FaceLandmarker` GPU 초기화 + `480x360` 다운스케일 추론 + 에러/권한 거부 처리 구현
- [ ] Web Audio `AnalyserNode` 입력 전용(출력 0) 실시간 RMS 측정 + 3초 캘리브레이션 구현
- [ ] `navigator.wakeLock` + `visibilitychange` 재획득 구현

### Task 7: 태블릿 가로 화면 학생 UI & 붉은 테두리 / 퇴장 잠금 / QR 영수증 (`src/components/StudentKiosk.tsx`, `src/components/ReadingStage.tsx`, `src/components/NoiseExitModal.tsx`, `src/components/ReceiptScreen.tsx`, `src/components/LandscapeGuard.tsx`)
**Files:**
- Create: `src/components/LandscapeGuard.tsx`, `src/components/StudentKiosk.tsx`, `src/components/ReadingStage.tsx`, `src/components/NoiseExitModal.tsx`, `src/components/ReceiptScreen.tsx`, `src/index.css`
- [ ] 가로 전용 2단 레이아웃, 초대형 `tabular-nums` 타이머, 붉은 테두리(`PAUSED_AWAY`), 소음 게이지(평균선·퇴장선), 퇴장 잠금(최고 소음·시각 표시 + 교사 PIN 해제), QR 영수증 및 전송 상태 표시 구현

### Task 8: 교사용 콘솔(Apps Script 3분 가이드, 설정 QR 공유, QR 스캐너 & 부스 화폐 정산) (`src/components/TeacherConsole.tsx`, `src/components/QrScannerPanel.tsx`)
**Files:**
- Create: `src/components/TeacherConsole.tsx`, `src/components/QrScannerPanel.tsx`
- [ ] 교사 PIN 인증, Google Apps Script 3분 설치 가이드(`Code.gs` 원클릭 복사 + 연결 테스트), 태블릿 일괄 설정용 Config QR 생성·스캔 구현
- [ ] 부스 화폐 정산용 QR 스캐너(서명 검증, 중복 사용 방지, 포인트 적립/차감 장부, CSV 내보내기) 구현

### Task 9: 전체 검증 (타입 체크, 단위 테스트, 프로덕션 빌드, 브라우저 UI 검증)
- [ ] `npx.cmd tsc --noEmit` 실행 및 오류 0건 확인
- [ ] `npx.cmd vitest run` 전체 테스트 통과 확인
- [ ] `npm.cmd run build` 프로덕션 번들 빌드 성공 확인
- [ ] 개발 서버 실행 후 `browser` 서브에이전트로 가로/세로 뷰포트, 입장→측정→붉은 테두리/소음 설정 UI 시각 검증
