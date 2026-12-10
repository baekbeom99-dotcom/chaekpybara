import type { AppSettings, HeadPoseResult } from '../types/reading';

const RAD_TO_DEG = 180 / Math.PI;

export interface EulerAngles {
  yawDeg: number;
  pitchDeg: number;
  rollDeg: number;
}

/**
 * Extracts yaw, pitch, and roll (in degrees) from a 4x4 column-major
 * facial transformation matrix returned by MediaPipe FaceLandmarker.
 */
export function extractEulerAnglesFromMatrix(matrix: readonly number[]): EulerAngles {
  if (matrix.length < 11) {
    return { yawDeg: 0, pitchDeg: 0, rollDeg: 0 };
  }

  // Column-major indices: col0=(0,1,2), col1=(4,5,6), col2=(8,9,10)
  const m00 = matrix[0];
  const m10 = matrix[1];
  const m11 = matrix[5];
  const m02 = matrix[8];
  const m12 = matrix[9];
  const m22 = matrix[10];

  const pitchRad = Math.asin(Math.max(-1, Math.min(1, -m12)));
  const cosPitch = Math.cos(pitchRad);

  let yawRad: number;
  let rollRad: number;

  if (Math.abs(cosPitch) > 1e-4) {
    yawRad = Math.atan2(m02, m22);
    rollRad = Math.atan2(m10, m11);
  } else {
    yawRad = 0;
    rollRad = Math.atan2(-matrix[4], m00);
  }

  return {
    yawDeg: yawRad * RAD_TO_DEG,
    pitchDeg: pitchRad * RAD_TO_DEG,
    rollDeg: rollRad * RAD_TO_DEG,
  };
}

/**
 * Evaluates whether a detected face transformation matrix represents
 * an active reading posture within configured head-angle tolerances.
 */
export function evaluateHeadPose(
  matrix: readonly number[] | null | undefined,
  settings: Pick<AppSettings, 'maxYawDeg' | 'minPitchDeg' | 'maxPitchDeg'>
): HeadPoseResult {
  if (!matrix || matrix.length < 11) {
    return {
      hasFace: false,
      yawDeg: 0,
      pitchDeg: 0,
      rollDeg: 0,
      isReadingPosture: false,
    };
  }

  const { yawDeg, pitchDeg, rollDeg } = extractEulerAnglesFromMatrix(matrix);
  const withinYaw = Math.abs(yawDeg) <= settings.maxYawDeg;
  const withinPitch = pitchDeg >= settings.minPitchDeg && pitchDeg <= settings.maxPitchDeg;

  return {
    hasFace: true,
    yawDeg,
    pitchDeg,
    rollDeg,
    isReadingPosture: withinYaw && withinPitch,
  };
}
