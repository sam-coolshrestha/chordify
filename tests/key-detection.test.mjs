import assert from "node:assert/strict";
import test from "node:test";
import { extractChroma } from "../.test-dist/dsp/chroma.js";
import {
  averageChroma,
  estimateKey,
  isConfidentKey,
} from "../.test-dist/dsp/key-detection.js";

const SAMPLE_RATE = 44100;
const FFT_SIZE = 8192;

function synthesizeNotes(midiNotes) {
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

function estimateFromNotes(midiNotes) {
  const chroma = averageChroma(midiNotes.map((midiNote) => synthesizeNotes([midiNote])));
  assert.ok(chroma);
  return estimateKey(chroma);
}

test("recognizes C major from a synthesized major scale with tonic emphasis", () => {
  const estimate = estimateFromNotes([60, 60, 62, 64, 65, 67, 67, 69, 71]);

  assert.equal(estimate.tonic, "C");
  assert.equal(estimate.mode, "major");
  assert.ok(isConfidentKey(estimate));
});

test("recognizes A minor from a synthesized natural minor scale with tonic emphasis", () => {
  const estimate = estimateFromNotes([57, 57, 59, 60, 62, 64, 65, 67, 64]);

  assert.equal(estimate.tonic, "A");
  assert.equal(estimate.mode, "minor");
  assert.ok(isConfidentKey(estimate));
});

test("recognizes F major across a synthesized I-IV-V-I progression", () => {
  const progression = [
    [53, 57, 60],
    [58, 62, 65],
    [48, 52, 55],
    [53, 57, 60],
  ];
  const chroma = averageChroma(progression.map((chord) => synthesizeNotes(chord)));
  assert.ok(chroma);
  const estimate = estimateKey(chroma);

  assert.equal(estimate.tonic, "F");
  assert.equal(estimate.mode, "major");
  assert.ok(isConfidentKey(estimate));
});

test("does not claim a confident key for a single sustained pitch", () => {
  const estimate = estimateFromNotes([69]);

  assert.equal(isConfidentKey(estimate), false);
});
