import { CHROMA_BIN_COUNT } from "./chroma.js";

const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const PITCH_CLASSES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];

export const KEY_WINDOW_MS = 20_000;
export const MIN_KEY_AUDIO_MS = 5_000;
export const MIN_KEY_CORRELATION = 0.4;
export const MIN_KEY_MARGIN = 0.02;

export interface KeyEstimate {
  tonic: string;
  mode: "major" | "minor";
  correlation: number;
  margin: number;
}

export function averageChroma(vectors: readonly (readonly number[])[]): number[] | null {
  if (vectors.length === 0) {
    return null;
  }

  const average = new Array<number>(CHROMA_BIN_COUNT).fill(0);
  for (const vector of vectors) {
    if (vector.length !== CHROMA_BIN_COUNT || vector.some((value) => !Number.isFinite(value) || value < 0)) {
      throw new RangeError("Each chroma vector must contain 12 finite, non-negative bins.");
    }

    vector.forEach((value, index) => {
      average[index] += value;
    });
  }

  const total = average.reduce((sum, value) => sum + value, 0);
  if (total === 0) {
    return null;
  }

  return average.map((value) => value / total);
}

export function estimateKey(chroma: readonly number[]): KeyEstimate {
  if (
    chroma.length !== CHROMA_BIN_COUNT ||
    chroma.some((value) => !Number.isFinite(value) || value < 0)
  ) {
    throw new RangeError("Chroma must contain 12 finite, non-negative bins.");
  }

  const candidates: KeyEstimate[] = [];
  for (let tonic = 0; tonic < CHROMA_BIN_COUNT; tonic += 1) {
    candidates.push({
      tonic: PITCH_CLASSES[tonic],
      mode: "major",
      correlation: pearsonCorrelation(chroma, rotateProfile(MAJOR_PROFILE, tonic)),
      margin: 0,
    });
    candidates.push({
      tonic: PITCH_CLASSES[tonic],
      mode: "minor",
      correlation: pearsonCorrelation(chroma, rotateProfile(MINOR_PROFILE, tonic)),
      margin: 0,
    });
  }

  candidates.sort((left, right) => right.correlation - left.correlation);
  const best = candidates[0];
  return {
    ...best,
    margin: best.correlation - candidates[1].correlation,
  };
}

export function isConfidentKey(estimate: KeyEstimate): boolean {
  return estimate.correlation >= MIN_KEY_CORRELATION && estimate.margin >= MIN_KEY_MARGIN;
}

function rotateProfile(profile: readonly number[], tonic: number): number[] {
  return profile.map((_value, pitchClass) => profile[(pitchClass - tonic + CHROMA_BIN_COUNT) % CHROMA_BIN_COUNT]);
}

function pearsonCorrelation(left: readonly number[], right: readonly number[]): number {
  const leftMean = left.reduce((sum, value) => sum + value, 0) / left.length;
  const rightMean = right.reduce((sum, value) => sum + value, 0) / right.length;
  let covariance = 0;
  let leftVariance = 0;
  let rightVariance = 0;

  for (let index = 0; index < left.length; index += 1) {
    const leftDelta = left[index] - leftMean;
    const rightDelta = right[index] - rightMean;
    covariance += leftDelta * rightDelta;
    leftVariance += leftDelta * leftDelta;
    rightVariance += rightDelta * rightDelta;
  }

  const denominator = Math.sqrt(leftVariance * rightVariance);
  return denominator === 0 ? 0 : covariance / denominator;
}
