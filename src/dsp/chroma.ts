export const CHROMA_BIN_COUNT = 12;
export const MIN_FREQUENCY_HZ = 55;
export const MAX_FREQUENCY_HZ = 2000;
export const MIN_FRAME_RMS = 0.008;
const BASS_MAX_FREQUENCY_HZ = 520;
const BASS_PEAK_THRESHOLD = 0.5;
const SPECTRAL_PEAK_FLOOR = 0.005;

export type ChromaVector = number[] & { readonly bassPitchClass?: number | null };

interface SpectralPeak {
  frequency: number;
  pitchClass: number;
  magnitude: number;
}

export function rootMeanSquare(samples: Float32Array): number {
  if (samples.length === 0) {
    return 0;
  }

  let sumSquares = 0;
  for (const sample of samples) {
    sumSquares += sample * sample;
  }
  return Math.sqrt(sumSquares / samples.length);
}

export function extractChroma(samples: Float32Array, sampleRate: number): ChromaVector | null {
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
    throw new RangeError("Sample rate must be a positive finite number.");
  }
  if (samples.length < 2 || (samples.length & (samples.length - 1)) !== 0) {
    throw new RangeError("FFT frame length must be a power of two greater than one.");
  }
  if (rootMeanSquare(samples) < MIN_FRAME_RMS) {
    return null;
  }

  const real = new Float64Array(samples.length);
  const imaginary = new Float64Array(samples.length);
  for (let index = 0; index < samples.length; index += 1) {
    const window = 0.5 * (1 - Math.cos((2 * Math.PI * index) / (samples.length - 1)));
    real[index] = samples[index] * window;
  }

  fftInPlace(real, imaginary);

  const chroma = new Array<number>(CHROMA_BIN_COUNT).fill(0);
  const binWidth = sampleRate / samples.length;
  const firstBin = Math.ceil(MIN_FREQUENCY_HZ / binWidth);
  const lastBin = Math.min(Math.floor(MAX_FREQUENCY_HZ / binWidth), samples.length / 2);
  const peaks = findSpectralPeaks(real, imaginary, binWidth, firstBin, lastBin);

  for (const peak of peaks) {
    chroma[peak.pitchClass] += peak.magnitude;
  }

  const totalMagnitude = chroma.reduce((sum, magnitude) => sum + magnitude, 0);
  if (totalMagnitude === 0) {
    return null;
  }

  const vector: ChromaVector = chroma.map((magnitude) => magnitude / totalMagnitude);
  Object.defineProperty(vector, "bassPitchClass", {
    value: findBassPitchClass(peaks),
    enumerable: false,
  });
  return vector;
}

function findSpectralPeaks(
  real: Float64Array,
  imaginary: Float64Array,
  binWidth: number,
  firstBin: number,
  lastBin: number,
): SpectralPeak[] {
  if (lastBin < firstBin) {
    return [];
  }

  const magnitudes = new Float64Array(lastBin + 2);
  let loudest = 0;
  for (let bin = Math.max(1, firstBin - 1); bin <= Math.min(real.length / 2, lastBin + 1); bin += 1) {
    const magnitude = Math.hypot(real[bin], imaginary[bin]);
    magnitudes[bin] = magnitude;
    if (bin >= firstBin && bin <= lastBin && magnitude > loudest) {
      loudest = magnitude;
    }
  }
  if (loudest === 0) {
    return [];
  }

  const threshold = loudest * SPECTRAL_PEAK_FLOOR;
  const peaks: SpectralPeak[] = [];
  for (let bin = firstBin; bin <= lastBin; bin += 1) {
    const magnitude = magnitudes[bin];
    if (magnitude < threshold || magnitude <= 0) {
      continue;
    }
    if (magnitude < magnitudes[bin - 1] || magnitude <= magnitudes[bin + 1]) {
      continue;
    }

    const left = magnitudes[bin - 1];
    const right = magnitudes[bin + 1];
    const denominator = left - 2 * magnitude + right;
    const offset = Math.abs(denominator) > 1e-12
      ? clamp(0.5 * (left - right) / denominator, -0.5, 0.5)
      : 0;
    const frequency = (bin + offset) * binWidth;
    if (frequency < MIN_FREQUENCY_HZ || frequency > MAX_FREQUENCY_HZ) {
      continue;
    }
    const midiNote = 69 + 12 * Math.log2(frequency / 440);
    const lowerMidi = Math.floor(midiNote);
    const fraction = midiNote - lowerMidi;
    if (fraction > 0.34 && fraction < 0.66) {
      const lowerPitchClass =
        ((lowerMidi % CHROMA_BIN_COUNT) + CHROMA_BIN_COUNT) % CHROMA_BIN_COUNT;
      const upperPitchClass = (lowerPitchClass + 1) % CHROMA_BIN_COUNT;
      peaks.push({ frequency, pitchClass: lowerPitchClass, magnitude: magnitude * 0.5 });
      peaks.push({ frequency, pitchClass: upperPitchClass, magnitude: magnitude * 0.5 });
      continue;
    }
    const pitchClass =
      ((Math.round(midiNote) % CHROMA_BIN_COUNT) + CHROMA_BIN_COUNT) % CHROMA_BIN_COUNT;
    peaks.push({ frequency, pitchClass, magnitude });
  }
  return peaks;
}

function findBassPitchClass(peaks: readonly SpectralPeak[]): number | null {
  const lowPeaks = peaks.filter((peak) => peak.frequency <= BASS_MAX_FREQUENCY_HZ);
  if (lowPeaks.length === 0) {
    return null;
  }

  const loudestLow = Math.max(...lowPeaks.map((peak) => peak.magnitude));
  const threshold = loudestLow * BASS_PEAK_THRESHOLD;
  let bass: SpectralPeak | null = null;
  for (const peak of lowPeaks) {
    if (peak.magnitude < threshold) {
      continue;
    }
    if (!bass || peak.frequency < bass.frequency) {
      bass = peak;
    }
  }
  return bass?.pitchClass ?? null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function fftInPlace(real: Float64Array, imaginary: Float64Array): void {
  const length = real.length;
  let reversed = 0;

  for (let index = 1; index < length; index += 1) {
    let bit = length >> 1;
    while ((reversed & bit) !== 0) {
      reversed ^= bit;
      bit >>= 1;
    }
    reversed ^= bit;

    if (index < reversed) {
      [real[index], real[reversed]] = [real[reversed], real[index]];
      [imaginary[index], imaginary[reversed]] = [imaginary[reversed], imaginary[index]];
    }
  }

  for (let blockSize = 2; blockSize <= length; blockSize *= 2) {
    const halfSize = blockSize / 2;
    const angleStep = (-2 * Math.PI) / blockSize;

    for (let blockStart = 0; blockStart < length; blockStart += blockSize) {
      for (let offset = 0; offset < halfSize; offset += 1) {
        const angle = angleStep * offset;
        const cosine = Math.cos(angle);
        const sine = Math.sin(angle);
        const evenIndex = blockStart + offset;
        const oddIndex = evenIndex + halfSize;
        const oddReal = real[oddIndex] * cosine - imaginary[oddIndex] * sine;
        const oddImaginary = real[oddIndex] * sine + imaginary[oddIndex] * cosine;
        const evenReal = real[evenIndex];
        const evenImaginary = imaginary[evenIndex];

        real[evenIndex] = evenReal + oddReal;
        imaginary[evenIndex] = evenImaginary + oddImaginary;
        real[oddIndex] = evenReal - oddReal;
        imaginary[oddIndex] = evenImaginary - oddImaginary;
      }
    }
  }
}
