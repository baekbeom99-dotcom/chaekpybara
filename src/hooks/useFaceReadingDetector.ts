import { useCallback, useEffect, useRef, useState } from 'react';
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import { evaluateHeadPose } from '../core/headPose';
import { captureVideoSnapshotBase64 } from '../services/driveSnapshotClient';
import type { AppSettings, HeadPoseResult } from '../types/reading';

const BASE = import.meta.env.BASE_URL;
const LOCAL_WASM_URL = `${BASE}mediapipe/wasm`;
const LOCAL_MODEL_URL = `${BASE}mediapipe/face_landmarker.task`;
const CDN_WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm';
const CDN_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

const INITIAL_POSE: HeadPoseResult = {
  hasFace: false,
  yawDeg: 0,
  pitchDeg: 0,
  rollDeg: 0,
  isReadingPosture: false,
};

export function useFaceReadingDetector(
  settings: Pick<AppSettings, 'maxYawDeg' | 'minPitchDeg' | 'maxPitchDeg'>
) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<FaceLandmarker | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const lastVideoTimeRef = useRef<number>(-1);
  const avgInferenceMsRef = useRef<number>(0);
  const consecutiveNoFaceRef = useRef<number>(0);
  const lastEmittedPoseRef = useRef<HeadPoseResult>(INITIAL_POSE);
  const runningRef = useRef<boolean>(false);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const [isReady, setIsReady] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [lowPowerMode, setLowPowerMode] = useState<boolean>(
    () => typeof navigator !== 'undefined' && (navigator.hardwareConcurrency ?? 8) <= 4
  );
  const [error, setError] = useState<string | null>(null);
  const [pose, setPose] = useState<HeadPoseResult>(INITIAL_POSE);

  const stop = useCallback(() => {
    runningRef.current = false;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    avgInferenceMsRef.current = 0;
    consecutiveNoFaceRef.current = 0;
    lastEmittedPoseRef.current = INITIAL_POSE;
    setIsReady(false);
    setPose(INITIAL_POSE);
  }, []);

  const ensureLandmarker = useCallback(async (): Promise<FaceLandmarker> => {
    if (landmarkerRef.current) return landmarkerRef.current;

    const createWithSource = async (wasmUrl: string, modelUrl: string) => {
      const vision = await FilesetResolver.forVisionTasks(wasmUrl);
      try {
        return await FaceLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: modelUrl, delegate: 'GPU' },
          runningMode: 'VIDEO',
          numFaces: 1,
          outputFacialTransformationMatrixes: true,
        });
      } catch {
        return await FaceLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: modelUrl, delegate: 'CPU' },
          runningMode: 'VIDEO',
          numFaces: 1,
          outputFacialTransformationMatrixes: true,
        });
      }
    };

    try {
      const localLandmarker = await createWithSource(LOCAL_WASM_URL, LOCAL_MODEL_URL);
      landmarkerRef.current = localLandmarker;
      return localLandmarker;
    } catch {
      const cdnLandmarker = await createWithSource(CDN_WASM_URL, CDN_MODEL_URL);
      landmarkerRef.current = cdnLandmarker;
      return cdnLandmarker;
    }
  }, []);

  const start = useCallback(async (): Promise<boolean> => {
    setError(null);
    setIsLoading(true);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('이 브라우저는 카메라 API를 지원하지 않습니다 (HTTPS 환경 필요).');
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 480 },
          height: { ideal: 360 },
          frameRate: { ideal: 15, max: 24 },
        },
        audio: false,
      });
      streamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      await ensureLandmarker();

      if (!canvasRef.current) {
        const offscreen = document.createElement('canvas');
        offscreen.width = 256;
        offscreen.height = 192;
        canvasRef.current = offscreen;
      }

      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      runningRef.current = true;

      const scheduleNext = (delayMs: number) => {
        if (!runningRef.current) return;
        timerRef.current = window.setTimeout(runDetectionStep, delayMs);
      };

      const runDetectionStep = () => {
        if (!runningRef.current) return;

        const video = videoRef.current;
        const landmarker = landmarkerRef.current;
        const canvas = canvasRef.current;
        if (!video || !landmarker || !canvas || video.readyState < 2) {
          scheduleNext(200);
          return;
        }
        if (video.currentTime === lastVideoTimeRef.current) {
          scheduleNext(180);
          return;
        }
        lastVideoTimeRef.current = video.currentTime;

        const vw = video.videoWidth || 480;
        const vh = video.videoHeight || 360;
        // 256px max side reduces pixel upload & inference cost by ~72% on low-spec tablets
        const scale = Math.min(1, 256 / Math.max(vw, vh));
        const targetW = Math.max(128, Math.round(vw * scale));
        const targetH = Math.max(128, Math.round(vh * scale));
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }

        const ctx = canvas.getContext('2d', { alpha: false });
        if (!ctx) {
          scheduleNext(250);
          return;
        }
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

        const t0 = performance.now();
        const detection = landmarker.detectForVideo(canvas, t0);
        const inferenceMs = performance.now() - t0;

        avgInferenceMsRef.current =
          avgInferenceMsRef.current === 0
            ? inferenceMs
            : avgInferenceMsRef.current * 0.7 + inferenceMs * 0.3;

        const isSlowDevice =
          avgInferenceMsRef.current > 70 ||
          (typeof navigator !== 'undefined' && (navigator.hardwareConcurrency ?? 8) <= 4);
        setLowPowerMode((prev) => (prev === isSlowDevice ? prev : isSlowDevice));

        const matrix = detection.facialTransformationMatrixes?.[0]?.data ?? null;
        let nextPose = evaluateHeadPose(matrix, settingsRef.current);

        // Ignore a single transient dropped-face frame on slow cameras; head turn with a face is never ignored
        if (!nextPose.hasFace && lastEmittedPoseRef.current.hasFace && consecutiveNoFaceRef.current < 1) {
          consecutiveNoFaceRef.current += 1;
          nextPose = lastEmittedPoseRef.current;
        } else {
          consecutiveNoFaceRef.current = nextPose.hasFace ? 0 : consecutiveNoFaceRef.current + 1;
        }

        const prev = lastEmittedPoseRef.current;
        const shouldEmit =
          nextPose.hasFace !== prev.hasFace ||
          nextPose.isReadingPosture !== prev.isReadingPosture ||
          Math.abs(Math.round(nextPose.yawDeg) - Math.round(prev.yawDeg)) >= 2 ||
          Math.abs(Math.round(nextPose.pitchDeg) - Math.round(prev.pitchDeg)) >= 2;

        if (shouldEmit) {
          lastEmittedPoseRef.current = nextPose;
          setPose(nextPose);
        }

        const adaptiveDelay = isSlowDevice
          ? Math.max(380, Math.min(900, Math.round(avgInferenceMsRef.current * 2.5)))
          : 240;
        scheduleNext(adaptiveDelay);
      };

      scheduleNext(150);

      setIsReady(true);
      setIsLoading(false);
      return true;
    } catch (err) {
      stop();
      setIsLoading(false);
      setError(
        err instanceof Error
          ? err.message
          : '전면 카메라를 시작할 수 없습니다. 카메라 권한을 확인해 주세요.'
      );
      return false;
    }
  }, [ensureLandmarker, stop]);

  const attachVideoElement = useCallback((el: HTMLVideoElement | null) => {
    videoRef.current = el;
    if (el && streamRef.current && el.srcObject !== streamRef.current) {
      el.srcObject = streamRef.current;
      void el.play().catch(() => {});
    }
  }, []);

  useEffect(() => {
    return () => {
      stop();
      landmarkerRef.current?.close();
      landmarkerRef.current = null;
    };
  }, [stop]);

  const captureSnapshot = useCallback(() => {
    // Use compact JPEG size on low-spec tablets for fast CPU encoding & reliable Wi-Fi upload
    return lowPowerMode
      ? captureVideoSnapshotBase64(videoRef.current, 320, 240, 0.5)
      : captureVideoSnapshotBase64(videoRef.current, 400, 300, 0.55);
  }, [lowPowerMode]);

  return {
    attachVideoElement,
    captureSnapshot,
    start,
    stop,
    isReady,
    isLoading,
    lowPowerMode,
    error,
    pose,
  };
}
