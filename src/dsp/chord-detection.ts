import { CHROMA_BIN_COUNT } from "./chroma.js";
import { keyScaleIntervals, type KeyEstimate } from "./key-detection.js";

const PITCH_CLASSES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const KEY_BONUS = 0.025;
const BASS_ROOT_BONUS = 0.04;
const MIN_CHORD_SIMILARITY = 0.68;
const MIN_CHORD_MARGIN = 0.01;
const HYSTERESIS_FRAMES = 3;

export type ChordQuality =
  | "major"
  | "minor"
  | "dominant7"
  | "major7"
  | "minor7"
  | "major6"
  | "minor6"
  | "sus2"
  | "sus4"
  | "diminished"
  | "augmented"
  | "halfDiminished7"
  | "diminished7"
  | "minorMajor7"
  | "dominant7sus4"
  | "dominant7Flat5"
  | "dominant7Sharp5"
  | "add9"
  | "minorAdd9"
  | "dominant9"
  | "major9"
  | "minor9";

export interface ChordEstimate {
  root: string;
  quality: ChordQuality;
  label: string;
  similarity: number;
  margin: number;
}

interface ChordTemplate {
  root: string;
  rootIndex: number;
  quality: ChordQuality;
  label: string;
  pitchClasses: number[];
  norm: number;
}

const CHORD_INTERVALS: ReadonlyArray<{ quality: ChordQuality; intervals: readonly number[] }> = [
  { quality: "major", intervals: [0, 4, 7] },
  { quality: "minor", intervals: [0, 3, 7] },
  { quality: "dominant7", intervals: [0, 4, 7, 10] },
  { quality: "major7", intervals: [0, 4, 7, 11] },
  { quality: "minor7", intervals: [0, 3, 7, 10] },
  { quality: "major6", intervals: [0, 4, 7, 9] },
  { quality: "minor6", intervals: [0, 3, 7, 9] },
  { quality: "sus2", intervals: [0, 2, 7] },
  { quality: "sus4", intervals: [0, 5, 7] },
  { quality: "diminished", intervals: [0, 3, 6] },
  { quality: "augmented", intervals: [0, 4, 8] },
  { quality: "halfDiminished7", intervals: [0, 3, 6, 10] },
  { quality: "diminished7", intervals: [0, 3, 6, 9] },
  { quality: "minorMajor7", intervals: [0, 3, 7, 11] },
  { quality: "dominant7sus4", intervals: [0, 5, 7, 10] },
  { quality: "dominant7Flat5", intervals: [0, 4, 6, 10] },
  { quality: "dominant7Sharp5", intervals: [0, 4, 8, 10] },
  { quality: "add9", intervals: [0, 2, 4, 7] },
  { quality: "minorAdd9", intervals: [0, 2, 3, 7] },
  { quality: "dominant9", intervals: [0, 2, 4, 7, 10] },
  { quality: "major9", intervals: [0, 2, 4, 7, 11] },
  { quality: "minor9", intervals: [0, 2, 3, 7, 10] },
];

const CHORD_TEMPLATES = buildChordTemplates();

export function estimateChord(chroma: readonly number[], key: KeyEstimate | null = null): ChordEstimate | null {
  if (
    chroma.length !== CHROMA_BIN_COUNT ||
    chroma.some((value) => !Number.isFinite(value) || value < 0)
  ) {
    throw new RangeError("Chroma must contain 12 finite, non-negative bins.");
  }

  const chromaNorm = Math.sqrt(chroma.reduce((sum, value) => sum + value * value, 0));
  if (chromaNorm === 0) {
    return null;
  }

  const bassPitchClass = getBassPitchClass(chroma);
  const candidates = CHORD_TEMPLATES.map((template) => {
    let dotProduct = 0;
    for (const pitchClass of template.pitchClasses) {
      dotProduct += chroma[pitchClass];
    }

    const similarity = dotProduct / (chromaNorm * template.norm);
    const score =
      similarity +
      (key && fitsKey(template, key) ? KEY_BONUS : 0) +
      (bassPitchClass === template.rootIndex ? BASS_ROOT_BONUS : 0);
    return {
      template,
      similarity,
      score,
    };
  }).sort((left, right) => right.score - left.score);

  const best = candidates[0];
  const margin = best.score - candidates[1].score;
  if (best.similarity < MIN_CHORD_SIMILARITY || margin < MIN_CHORD_MARGIN) {
    return null;
  }

  return {
    root: best.template.root,
    quality: best.template.quality,
    label: best.template.label,
    similarity: best.similarity,
    margin,
  };
}

export class ChordHysteresis {
  private current: ChordEstimate | null = null;
  private pendingLabel: string | null = null;
  private pendingFrames = 0;
  private lowConfidenceFrames = 0;

  update(candidate: ChordEstimate | null): ChordEstimate | null {
    if (!candidate) {
      this.pendingLabel = null;
      this.pendingFrames = 0;
      this.lowConfidenceFrames += 1;
      if (this.lowConfidenceFrames >= HYSTERESIS_FRAMES) {
        this.current = null;
      }
      return this.current;
    }

    this.lowConfidenceFrames = 0;
    if (candidate.label === this.current?.label) {
      this.current = candidate;
      this.pendingLabel = null;
      this.pendingFrames = 0;
      return this.current;
    }

    if (candidate.label === this.pendingLabel) {
      this.pendingFrames += 1;
    } else {
      this.pendingLabel = candidate.label;
      this.pendingFrames = 1;
    }

    if (this.pendingFrames >= HYSTERESIS_FRAMES) {
      this.current = candidate;
      this.pendingLabel = null;
      this.pendingFrames = 0;
    }
    return this.current;
  }

  reset(): void {
    this.current = null;
    this.pendingLabel = null;
    this.pendingFrames = 0;
    this.lowConfidenceFrames = 0;
  }
}

function getBassPitchClass(chroma: readonly number[]): number | null {
  const value = (chroma as readonly number[] & { readonly bassPitchClass?: number | null }).bassPitchClass;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value >= CHROMA_BIN_COUNT) {
    return null;
  }
  return value;
}

function buildChordTemplates(): ChordTemplate[] {
  return PITCH_CLASSES.flatMap((root, rootIndex) =>
    CHORD_INTERVALS.map(({ quality, intervals }) => {
      const pitchClasses = intervals.map((interval) => (rootIndex + interval) % CHROMA_BIN_COUNT);
      return {
        root,
        rootIndex,
        quality,
        label: chordLabel(root, quality),
        pitchClasses,
        norm: Math.sqrt(pitchClasses.length),
      };
    }),
  );
}

function chordLabel(root: string, quality: ChordQuality): string {
  switch (quality) {
    case "major":
      return root;
    case "minor":
      return `${root}m`;
    case "dominant7":
      return `${root}7`;
    case "major7":
      return `${root}maj7`;
    case "minor7":
      return `${root}m7`;
    case "major6":
      return `${root}6`;
    case "minor6":
      return `${root}m6`;
    case "sus2":
      return `${root}sus2`;
    case "sus4":
      return `${root}sus4`;
    case "diminished":
      return `${root}dim`;
    case "augmented":
      return `${root}aug`;
    case "halfDiminished7":
      return `${root}m7b5`;
    case "diminished7":
      return `${root}dim7`;
    case "minorMajor7":
      return `${root}mMaj7`;
    case "dominant7sus4":
      return `${root}7sus4`;
    case "dominant7Flat5":
      return `${root}7b5`;
    case "dominant7Sharp5":
      return `${root}7#5`;
    case "add9":
      return `${root}add9`;
    case "minorAdd9":
      return `${root}madd9`;
    case "dominant9":
      return `${root}9`;
    case "major9":
      return `${root}maj9`;
    case "minor9":
      return `${root}m9`;
  }
}

function fitsKey(chord: ChordTemplate, key: KeyEstimate): boolean {
  const keyRoot = PITCH_CLASSES.indexOf(key.tonic);
  if (keyRoot < 0) {
    return false;
  }

  const scale = keyScaleIntervals(key.mode);
  return chord.pitchClasses.every((pitchClass) =>
    scale.includes((pitchClass - keyRoot + CHROMA_BIN_COUNT) % CHROMA_BIN_COUNT),
  );
}
