import { useCallback, useEffect, useRef, useState } from 'react';
import {
  calibrateBaseline,
  computeNoiseLevelFromFloatSamples,
  createNoiseMonitorState,
  stepNoiseMonitor,
  type NoiseMonitorState,
} from '../core/noiseDetector';
import type { AppSettings, NoiseSampleResult } from '../types/reading';

const INITIAL_NOISE: NoiseSampleResult = {
  level: 0,
  baselineAverage: 30,
  warningThreshold: 42,
  exitThreshold: 72,
  severity: 'QUIET',
  peakNoise: 0,
  peakNoiseTime: null,
};

export function useNoiseMonitor(
  settings: Pick<
    AppSettings,
    'noiseWarningOffset' | 'noiseExitThreshold' | 'noiseExitHoldMs'
  >
) {
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const bufferRef = useRef<Float32Array<ArrayBuffer> | null>(null);
  const timerRef = useRef<number | null>(null);
  const monitorStateRef = useRef<NoiseMonitorState>(createNoiseMonitorState(30));
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const [isMonitoring, setIsMonitoring] = useState(false);
  const [isCalibrating, setIsCalibrating] = useState(false);
  const [calibrationProgress, setCalibrationProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [noise, setNoise] = useState<NoiseSampleResult>(INITIAL_NOISE);

  const stop = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
    setIsMonitoring(false);
    setIsCalibrating(false);
    setCalibrationProgress(0);
  }, []);

  const readInstantLevel = useCallback((): number => {
    const analyser = analyserRef.current;
    const buffer = bufferRef.current;
    if (!analyser || !buffer) return 0;
    analyser.getFloatTimeDomainData(buffer);
    return computeNoiseLevelFromFloatSamples(buffer);
  }, []);

  /**
   * Opens microphone input ONLY (never connects to audioCtx.destination,
   * guaranteeing zero speaker output / zero sound effects), calibrates ambient
   * room baseline for 3 seconds, then starts continuous 100ms noise monitoring.
   */
  const calibrateAndStart = useCallback(async (): Promise<number | null> => {
    setError(null);
    stop();

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('이 브라우저는 마이크 API를 지원하지 않습니다.');
      }

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          },
          video: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      }
      streamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      audioCtxRef.current = ctx;

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      // Intentionally NOT connecting analyser to ctx.destination (no sound output)

      analyserRef.current = analyser;
      bufferRef.current = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));

      setIsCalibrating(true);
      const samples: number[] = [];
      const calibrationTotalMs = 3000;
      const stepMs = 100;

      const baseline = await new Promise<number>((resolve) => {
        let elapsed = 0;
        const calTimer = window.setInterval(() => {
          elapsed += stepMs;
          const level = readInstantLevel();
          samples.push(level);
          setCalibrationProgress(Math.min(100, Math.round((elapsed / calibrationTotalMs) * 100)));
          setNoise((prev) => ({ ...prev, level }));

          if (elapsed >= calibrationTotalMs) {
            window.clearInterval(calTimer);
            resolve(calibrateBaseline(samples));
          }
        }, stepMs);
      });

      setIsCalibrating(false);
      monitorStateRef.current = createNoiseMonitorState(baseline);

      timerRef.current = window.setInterval(() => {
        const level = readInstantLevel();
        const { state, result } = stepNoiseMonitor(
          monitorStateRef.current,
          level,
          250,
          new Date().toISOString(),
          settingsRef.current
        );
        monitorStateRef.current = state;
        setNoise((prev) => {
          if (
            prev.severity === result.severity &&
            prev.peakNoise === result.peakNoise &&
            Math.abs(prev.level - result.level) < 2
          ) {
            return prev;
          }
          return result;
        });
      }, 250);

      setIsMonitoring(true);
      return baseline;
    } catch (err) {
      stop();
      setError(
        err instanceof Error
          ? err.message
          : '마이크를 시작할 수 없습니다. 마이크 권한을 확인해 주세요.'
      );
      return null;
    }
  }, [readInstantLevel, stop]);

  const resetExitHold = useCallback(() => {
    monitorStateRef.current = {
      ...monitorStateRef.current,
      exitHoldMs: 0,
    };
  }, []);

  useEffect(() => {
    return () => {
      stop();
    };
  }, [stop]);

  return {
    calibrateAndStart,
    stop,
    resetExitHold,
    isMonitoring,
    isCalibrating,
    calibrationProgress,
    error,
    noise,
  };
}
