import assert from "node:assert/strict";
import test from "node:test";
import { extractChroma } from "../.test-dist/dsp/chroma.js";

const SAMPLE_RATE = 44100;
const FFT_SIZE = 8192;
const PITCH_CLASSES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

function synthesizeNotes(frequencies, amplitude = 0.5) {
  const samples = new Float32Array(FFT_SIZE);
  for (let index = 0; index < samples.length; index += 1) {
    const time = index / SAMPLE_RATE;
    samples[index] = frequencies.reduce(
      (sum, frequency) => sum + (amplitude / frequencies.length) * Math.sin(2 * Math.PI * frequency * time),
      0,
    );
  }
  return samples;
}

function noteFrequency(midiNote) {
  return 440 * 2 ** ((midiNote - 69) / 12);
}

test("extracts a normalized chroma vector with the right pitch class for a synthesized note", () => {
  const chroma = extractChroma(synthesizeNotes([noteFrequency(45)]), SAMPLE_RATE);

  assert.ok(chroma);
  assert.equal(chroma.length, 12);
  assert.ok(Math.abs(chroma.reduce((sum, value) => sum + value, 0) - 1) < 1e-12);
  assert.equal(PITCH_CLASSES[chroma.indexOf(Math.max(...chroma))], "A");
  assert.equal(chroma.bassPitchClass, 9);
  assert.equal(Object.keys(chroma).includes("bassPitchClass"), false);
});

test("registers the notes in a synthesized E major chord", () => {
  const chroma = extractChroma(
    synthesizeNotes([noteFrequency(40), noteFrequency(44), noteFrequency(47), noteFrequency(52)]),
    SAMPLE_RATE,
  );

  assert.ok(chroma);
  for (const pitchClass of ["E", "G#", "B"]) {
    assert.ok(chroma[PITCH_CLASSES.indexOf(pitchClass)] > 0.05, `${pitchClass} should have chroma energy`);
  }
});

test("ignores near-silent frames", () => {
  assert.equal(extractChroma(synthesizeNotes([noteFrequency(69)], 0.001), SAMPLE_RATE), null);
});
