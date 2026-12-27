import { CHROMA_BIN_COUNT } from "./chroma.js";

const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const MAJOR_DEGREE_WEIGHTS = [6.35, 3.48, 4.38, 4.09, 5.19, 3.66, 2.88];
const MINOR_DEGREE_WEIGHTS = [6.33, 3.52, 5.38, 3.53, 4.75, 3.98, 3.34];
const PITCH_CLASSES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];

const MODE_INTERVALS = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  locrian: [0, 1, 3, 5, 6, 8, 10],
  "harmonic minor": [0, 2, 3, 5, 7, 8, 11],
  "melodic minor": [0, 2, 3, 5, 7, 9, 11],
} as const;

export type KeyMode = keyof typeof MODE_INTERVALS;

export const KEY_WINDOW_MS = 20_000;
export const MIN_KEY_AUDIO_MS = 5_000;
export const MIN_KEY_CORRELATION = 0.4;
export const MIN_KEY_MARGIN = 0.02;

export interface KeyEstimate {
  tonic: string;
  mode: KeyMode;
  correlation: number;
  margin: number;
}

interface ModeProfile {
  mode: KeyMode;
  profile: readonly number[];
}

const MODE_PROFILES: ReadonlyArray<ModeProfile> = [
  { mode: "major", profile: MAJOR_PROFILE },
  { mode: "minor", profile: MINOR_PROFILE },
  { mode: "dorian", profile: buildModalProfile(MODE_INTERVALS.dorian, MINOR_DEGREE_WEIGHTS) },
  { mode: "phrygian", profile: buildModalProfile(MODE_INTERVALS.phrygian, MINOR_DEGREE_WEIGHTS) },
  { mode: "lydian", profile: buildModalProfile(MODE_INTERVALS.lydian, MAJOR_DEGREE_WEIGHTS) },
  { mode: "mixolydian", profile: buildModalProfile(MODE_INTERVALS.mixolydian, MAJOR_DEGREE_WEIGHTS) },
  { mode: "locrian", profile: buildModalProfile(MODE_INTERVALS.locrian, MINOR_DEGREE_WEIGHTS) },
  { mode: "harmonic minor", profile: buildModalProfile(MODE_INTERVALS["harmonic minor"], MINOR_DEGREE_WEIGHTS) },
  { mode: "melodic minor", profile: buildModalProfile(MODE_INTERVALS["melodic minor"], MINOR_DEGREE_WEIGHTS) },
];

export function keyScaleIntervals(mode: KeyMode): readonly number[] {
  return MODE_INTERVALS[mode];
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
    for (const { mode, profile } of MODE_PROFILES) {
      candidates.push({
        tonic: PITCH_CLASSES[tonic],
        mode,
        correlation: pearsonCorrelation(chroma, rotateProfile(profile, tonic)),
        margin: 0,
      });
    }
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

function buildModalProfile(intervals: readonly number[], weights: readonly number[]): number[] {
  const profile = new Array<number>(CHROMA_BIN_COUNT).fill(2.5);
  intervals.forEach((interval, index) => {
    profile[interval] = weights[index];
  });
  return profile;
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
