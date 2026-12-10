import { useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, CameraOff } from 'lucide-react';
import { captureVideoSnapshotBase64 } from '../services/driveSnapshotClient';

interface QrScannerPanelProps {
  onDecoded: (text: string, snapshotBase64?: string | null) => void;
  title?: string;
  placeholder?: string;
  autoStart?: boolean;
}

export function QrScannerPanel({
  onDecoded,
  title = 'QR 코드 스캔',
  placeholder = '카메라가 없을 경우 영수증/설정 JSON 코드를 여기에 붙여넣고 확인을 누르세요.',
  autoStart = false,
}: QrScannerPanelProps) {
  const reactId = useId().replace(/:/g, '');
  const elementId = `qr-reader-${reactId}`;
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const onDecodedRef = useRef(onDecoded);
  onDecodedRef.current = onDecoded;

  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [manualText, setManualText] = useState('');

  const stopScanner = async () => {
    const instance = scannerRef.current;
    if (instance) {
      try {
        if (instance.isScanning) {
          await instance.stop();
        }
        instance.clear();
      } catch {
        // Ignore teardown errors
      }
      scannerRef.current = null;
    }
    setScanning(false);
  };

  const startScanner = async () => {
    setError(null);
    await stopScanner();
    try {
      const scanner = new Html5Qrcode(elementId);
      scannerRef.current = scanner;

      const handleSuccess = (decodedText: string) => {
        const videoEl = document.getElementById(elementId)?.querySelector('video') ?? null;
        const snapshot = captureVideoSnapshotBase64(videoEl, 480, 360, 0.6);
        onDecodedRef.current(decodedText, snapshot);
      };

      try {
        await scanner.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 220, height: 220 } },
          handleSuccess,
          () => {}
        );
      } catch {
        // Fallback to front camera on kiosk tablets without rear camera
        await scanner.start(
          { facingMode: 'user' },
          { fps: 10, qrbox: { width: 220, height: 220 } },
          handleSuccess,
          () => {}
        );
      }
      setScanning(true);
    } catch (err) {
      setScanning(false);
      setError(
        err instanceof Error
          ? `카메라 스캐너 시작 실패: ${err.message}`
          : '카메라 권한이 없거나 카메라를 열 수 없습니다.'
      );
    }
  };

  useEffect(() => {
    if (autoStart && typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia)) {
      void startScanner();
    }
    return () => {
      void stopScanner();
    };
  }, [autoStart]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <strong style={{ fontSize: '0.96rem' }}>{title}</strong>
        {!scanning ? (
          <button type="button" className="pill-btn pill-btn--primary" onClick={() => void startScanner()}>
            <Camera size={16} /> 카메라 스캔 시작
          </button>
        ) : (
          <button type="button" className="pill-btn pill-btn--danger" onClick={() => void stopScanner()}>
            <CameraOff size={16} /> 스캔 중지
          </button>
        )}
      </div>

      <div
        id={elementId}
        style={{
          width: '100%',
          minHeight: scanning ? 240 : 0,
          borderRadius: 12,
          overflow: 'hidden',
          background: scanning ? '#131c17' : 'transparent',
        }}
      />

      {error && (
        <div style={{ color: '#dc2626', fontSize: '0.85rem', fontWeight: 700 }}>{error}</div>
      )}

      <div style={{ display: 'flex', gap: 8 }}>
        <input
          type="text"
          className="text-input"
          placeholder={placeholder}
          value={manualText}
          onChange={(e) => setManualText(e.target.value)}
        />
        <button
          type="button"
          className="pill-btn"
          style={{ whiteSpace: 'nowrap' }}
          onClick={() => {
            if (manualText.trim()) {
              onDecoded(manualText.trim(), null);
              setManualText('');
            }
          }}
        >
          코드 적용
        </button>
      </div>
    </div>
  );
}
