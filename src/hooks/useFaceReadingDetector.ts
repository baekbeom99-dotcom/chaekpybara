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
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const [isReady, setIsReady] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pose, setPose] = useState<HeadPoseResult>(INITIAL_POSE);

  const stop = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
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
          width: { ideal: 640 },
          height: { ideal: 480 },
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
        offscreen.width = 480;
        offscreen.height = 360;
        canvasRef.current = offscreen;
      }

      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
      }

      timerRef.current = window.setInterval(() => {
        const video = videoRef.current;
        const landmarker = landmarkerRef.current;
        const canvas = canvasRef.current;
        if (!video || !landmarker || !canvas || video.readyState < 2) {
          return;
        }
        if (video.currentTime === lastVideoTimeRef.current) {
          return;
        }
        lastVideoTimeRef.current = video.currentTime;

        const vw = video.videoWidth || 480;
        const vh = video.videoHeight || 360;
        const scale = Math.min(1, 480 / Math.max(vw, vh));
        const targetW = Math.max(160, Math.round(vw * scale));
        const targetH = Math.max(160, Math.round(vh * scale));
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

        const detection = landmarker.detectForVideo(canvas, performance.now());
        const matrix = detection.facialTransformationMatrixes?.[0]?.data ?? null;
        const nextPose = evaluateHeadPose(matrix, settingsRef.current);
        setPose(nextPose);
      }, 100);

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
    return captureVideoSnapshotBase64(videoRef.current, 480, 360, 0.6);
  }, []);

  return {
    attachVideoElement,
    captureSnapshot,
    start,
    stop,
    isReady,
    isLoading,
    error,
    pose,
  };
}
