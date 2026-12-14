export const CHROMA_BIN_COUNT = 12;
export const MIN_FREQUENCY_HZ = 55;
export const MAX_FREQUENCY_HZ = 2000;
export const MIN_FRAME_RMS = 0.008;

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

export function extractChroma(samples: Float32Array, sampleRate: number): number[] | null {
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
  const lastBin = Math.min(Math.floor(MAX_FREQUENCY_HZ / binWidth), samples.length / 2);

  for (let bin = Math.ceil(MIN_FREQUENCY_HZ / binWidth); bin <= lastBin; bin += 1) {
    const frequency = bin * binWidth;
    const magnitude = Math.hypot(real[bin], imaginary[bin]);
    const midiNote = Math.round(69 + 12 * Math.log2(frequency / 440));
    const pitchClass = ((midiNote % CHROMA_BIN_COUNT) + CHROMA_BIN_COUNT) % CHROMA_BIN_COUNT;
    chroma[pitchClass] += magnitude;
  }

  const totalMagnitude = chroma.reduce((sum, magnitude) => sum + magnitude, 0);
  if (totalMagnitude === 0) {
    return null;
  }

  return chroma.map((magnitude) => magnitude / totalMagnitude);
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
