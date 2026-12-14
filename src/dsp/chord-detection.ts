import { CHROMA_BIN_COUNT } from "./chroma.js";
import type { KeyEstimate } from "./key-detection.js";

const PITCH_CLASSES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11];
const MINOR_SCALE = [0, 2, 3, 5, 7, 8, 10];
const KEY_BONUS = 0.025;
const MIN_CHORD_SIMILARITY = 0.68;
const MIN_CHORD_MARGIN = 0.035;
const HYSTERESIS_FRAMES = 3;

export type ChordQuality = "major" | "minor" | "dominant7" | "major7" | "minor7";

export interface ChordEstimate {
  root: string;
  quality: ChordQuality;
  label: string;
  similarity: number;
  margin: number;
}

interface ChordTemplate {
  root: string;
  quality: ChordQuality;
  label: string;
  pitchClasses: number[];
  norm: number;
}

const CHORD_INTERVALS: ReadonlyArray<{ quality: ChordQuality; intervals: number[] }> = [
  { quality: "major", intervals: [0, 4, 7] },
  { quality: "minor", intervals: [0, 3, 7] },
  { quality: "dominant7", intervals: [0, 4, 7, 10] },
  { quality: "major7", intervals: [0, 4, 7, 11] },
  { quality: "minor7", intervals: [0, 3, 7, 10] },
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

  const candidates = CHORD_TEMPLATES.map((template) => {
    let dotProduct = 0;
    for (const pitchClass of template.pitchClasses) {
      dotProduct += chroma[pitchClass];
    }

    const similarity = dotProduct / (chromaNorm * template.norm);
    return {
      template,
      similarity,
      score: similarity + (key && fitsKey(template, key) ? KEY_BONUS : 0),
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

function buildChordTemplates(): ChordTemplate[] {
  return PITCH_CLASSES.flatMap((root, rootIndex) =>
    CHORD_INTERVALS.map(({ quality, intervals }) => {
      const pitchClasses = intervals.map((interval) => (rootIndex + interval) % CHROMA_BIN_COUNT);
      return {
        root,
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
  }
}

function fitsKey(chord: ChordTemplate, key: KeyEstimate): boolean {
  const keyRoot = PITCH_CLASSES.indexOf(key.tonic);
  if (keyRoot < 0) {
    return false;
  }

  const scale = key.mode === "major" ? MAJOR_SCALE : MINOR_SCALE;
  return chord.pitchClasses.every((pitchClass) =>
    scale.includes((pitchClass - keyRoot + CHROMA_BIN_COUNT) % CHROMA_BIN_COUNT),
  );
}
