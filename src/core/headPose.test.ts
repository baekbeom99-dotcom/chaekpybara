import { describe, expect, it } from 'vitest';
import { DEFAULT_APP_SETTINGS } from '../types/reading';
import { evaluateHeadPose, extractEulerAnglesFromMatrix } from './headPose';

function makeColumnMajorRotationMatrix(yawDeg: number, pitchDeg: number, rollDeg = 0): number[] {
  const y = (yawDeg * Math.PI) / 180;
  const p = (pitchDeg * Math.PI) / 180;
  const r = (rollDeg * Math.PI) / 180;

  const cy = Math.cos(y);
  const sy = Math.sin(y);
  const cp = Math.cos(p);
  const sp = Math.sin(p);
  const cr = Math.cos(r);
  const sr = Math.sin(r);

  // R = Ry(yaw) * Rx(pitch) * Rz(roll) in column-major 4x4 layout
  const m00 = cy * cr + sy * sp * sr;
  const m10 = cp * sr;
  const m20 = -sy * cr + cy * sp * sr;

  const m01 = -cy * sr + sy * sp * cr;
  const m11 = cp * cr;
  const m21 = sy * sr + cy * sp * cr;

  const m02 = sy * cp;
  const m12 = -sp;
  const m22 = cy * cp;

  return [
    m00, m10, m20, 0,
    m01, m11, m21, 0,
    m02, m12, m22, 0,
    0, 0, 0, 1,
  ];
}

describe('headPose', () => {
  it('extracts near-zero angles for identity matrix', () => {
    const identity = [
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ];
    const angles = extractEulerAnglesFromMatrix(identity);
    expect(angles.yawDeg).toBeCloseTo(0, 2);
    expect(angles.pitchDeg).toBeCloseTo(0, 2);
    expect(angles.rollDeg).toBeCloseTo(0, 2);
  });

  it('extracts yaw and pitch accurately from column-major rotation matrix', () => {
    const matrix = makeColumnMajorRotationMatrix(25, -18, 5);
    const angles = extractEulerAnglesFromMatrix(matrix);
    expect(angles.yawDeg).toBeCloseTo(25, 1);
    expect(angles.pitchDeg).toBeCloseTo(-18, 1);
    expect(angles.rollDeg).toBeCloseTo(5, 1);
  });

  it('marks straight or book-tilted posture as reading posture', () => {
    const readingMatrix = makeColumnMajorRotationMatrix(12, -22, 0);
    const result = evaluateHeadPose(readingMatrix, DEFAULT_APP_SETTINGS);
    expect(result.hasFace).toBe(true);
    expect(result.isReadingPosture).toBe(true);
  });

  it('marks looking sideways (left or right beyond maxYawDeg) as non-reading posture', () => {
    const turnedRight = makeColumnMajorRotationMatrix(25, 0, 0);
    const rightResult = evaluateHeadPose(turnedRight, DEFAULT_APP_SETTINGS);
    expect(rightResult.hasFace).toBe(true);
    expect(rightResult.isReadingPosture).toBe(false);

    const turnedLeft = makeColumnMajorRotationMatrix(-25, 0, 0);
    const leftResult = evaluateHeadPose(turnedLeft, DEFAULT_APP_SETTINGS);
    expect(leftResult.hasFace).toBe(true);
    expect(leftResult.isReadingPosture).toBe(false);
  });

  it('marks missing face matrix as non-reading posture', () => {
    const result = evaluateHeadPose(null, DEFAULT_APP_SETTINGS);
    expect(result.hasFace).toBe(false);
    expect(result.isReadingPosture).toBe(false);
  });
});
