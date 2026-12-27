import assert from "node:assert/strict";
import test from "node:test";
import { extractChroma } from "../.test-dist/dsp/chroma.js";
import {
  ChordHysteresis,
  estimateChord,
} from "../.test-dist/dsp/chord-detection.js";

const SAMPLE_RATE = 44100;
const FFT_SIZE = 8192;

function synthesizeChord(midiNotes) {
  const frequencies = midiNotes.map((midiNote) => 440 * 2 ** ((midiNote - 69) / 12));
  const samples = new Float32Array(FFT_SIZE);
  for (let index = 0; index < samples.length; index += 1) {
    const time = index / SAMPLE_RATE;
    samples[index] = frequencies.reduce(
      (sum, frequency) => sum + (0.5 / frequencies.length) * Math.sin(2 * Math.PI * frequency * time),
      0,
    );
  }
  const chroma = extractChroma(samples, SAMPLE_RATE);
  assert.ok(chroma);
  return chroma;
}

test("matches each supported chord quality from synthesized notes", () => {
  const cases = [
    { notes: [48, 52, 55], label: "C" },
    { notes: [45, 48, 52], label: "Am" },
    { notes: [43, 47, 50, 53], label: "G7" },
    { notes: [48, 52, 55, 59], label: "Cmaj7" },
    { notes: [50, 53, 57, 60], label: "Dm7" },
    { notes: [45, 48, 52, 55], label: "Am7" },
    { notes: [48, 52, 55, 57], label: "C6" },
    { notes: [48, 51, 55, 57], label: "Cm6" },
    { notes: [48, 50, 55], label: "Csus2" },
    { notes: [48, 53, 55], label: "Csus4" },
    { notes: [48, 51, 54], label: "Cdim" },
    { notes: [48, 52, 56], label: "Caug" },
    { notes: [48, 51, 54, 58], label: "Cm7b5" },
    { notes: [48, 51, 54, 57], label: "Cdim7" },
    { notes: [48, 51, 55, 59], label: "CmMaj7" },
    { notes: [48, 53, 55, 58], label: "C7sus4" },
    { notes: [48, 52, 54, 58], label: "C7b5" },
    { notes: [48, 52, 56, 58], label: "C7#5" },
    { notes: [48, 50, 52, 55], label: "Cadd9" },
    { notes: [48, 50, 51, 55], label: "Cmadd9" },
    { notes: [48, 50, 52, 55, 58], label: "C9" },
    { notes: [48, 50, 52, 55, 59], label: "Cmaj9" },
    { notes: [48, 50, 51, 55, 58], label: "Cm9" },
    { notes: [53, 55, 60], label: "Fsus2" },
    { notes: [43, 48, 50], label: "Gsus4" },
  ];

  for (const { notes, label } of cases) {
    const estimate = estimateChord(synthesizeChord(notes));
    assert.equal(estimate?.label, label, `expected ${label}`);
  }
});

test("tracks common major-key progressions without blocking out-of-key chords", () => {
  const progressions = [
    {
      tonic: "C",
      chords: [
        { notes: [48, 52, 55, 60], label: "C" },
        { notes: [43, 47, 50, 59, 62, 67], label: "G" },
        { notes: [45, 48, 52, 57], label: "Am" },
        { notes: [41, 45, 48, 53], label: "F" },
      ],
    },
    {
      tonic: "G",
      chords: [
        { notes: [43, 47, 50, 59, 62, 67], label: "G" },
        { notes: [50, 54, 57, 62], label: "D" },
        { notes: [40, 43, 47, 52], label: "Em" },
        { notes: [48, 52, 55, 60], label: "C" },
      ],
    },
    {
      tonic: "D",
      chords: [
        { notes: [50, 54, 57, 62], label: "D" },
        { notes: [45, 49, 52, 57], label: "A" },
        { notes: [47, 50, 54, 59], label: "Bm" },
        { notes: [43, 47, 50, 59, 62, 67], label: "G" },
      ],
    },
  ];

  for (const progression of progressions) {
    const key = { tonic: progression.tonic, mode: "major", correlation: 0.8, margin: 0.1 };
    const smoother = new ChordHysteresis();
    for (const chord of progression.chords) {
      const chroma = synthesizeChord(chord.notes);
      let estimate = null;
      for (let frame = 0; frame < 3; frame += 1) {
        estimate = smoother.update(estimateChord(chroma, key));
      }
      assert.equal(estimate?.label, chord.label, `${progression.tonic} progression expected ${chord.label}`);
    }
  }

  const outOfKey = new Array(12).fill(0);
  for (const pitchClass of [1, 6, 10]) {
    outOfKey[pitchClass] = 1;
  }
  assert.equal(estimateChord(outOfKey, {
    tonic: "C",
    mode: "major",
    correlation: 0.8,
    margin: 0.1,
  })?.label, "F♯");
});

test("hysteresis delays chord changes and clears after sustained low confidence", () => {
  const smoother = new ChordHysteresis();
  const cMajor = estimateChord(synthesizeChord([48, 52, 55]));
  const gMajor = estimateChord(synthesizeChord([43, 47, 50]));
  assert.ok(cMajor);
  assert.ok(gMajor);

  assert.equal(smoother.update(cMajor), null);
  assert.equal(smoother.update(cMajor), null);
  assert.equal(smoother.update(cMajor)?.label, "C");
  assert.equal(smoother.update(gMajor)?.label, "C");
  assert.equal(smoother.update(gMajor)?.label, "C");
  assert.equal(smoother.update(gMajor)?.label, "G");
  assert.equal(smoother.update(null)?.label, "G");
  assert.equal(smoother.update(null)?.label, "G");
  assert.equal(smoother.update(null), null);
});

test("returns no chord for a low-confidence single note", () => {
  const singleNote = new Array(12).fill(0);
  singleNote[9] = 1;

  assert.equal(estimateChord(singleNote), null);
});
