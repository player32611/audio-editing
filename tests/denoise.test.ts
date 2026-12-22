import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { denoiseSamples, denoiseWavFile } from '../src/main/audio/denoise'
import { writePcm16Wav } from '../src/main/audio/wav'

const SAMPLE_RATE = 16000

const tempDirs: string[] = []

const createTempDir = async (): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), 'audio-editing-denoise-test-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

const createNoise = (length: number, seed: number, amplitude: number): Float32Array => {
  const noise = new Float32Array(length)
  let state = seed
  for (let i = 0; i < length; i++) {
    state = (1664525 * state + 1013904223) >>> 0
    noise[i] = ((state / 0xffffffff) * 2 - 1) * amplitude
  }
  return noise
}

const createSpeechLikeSignal = (): Float32Array => {
  const length = SAMPLE_RATE * 2
  const noise = createNoise(length, 0x12345678, 0.05)
  const signal = noise.slice()

  for (let i = 0; i < length; i++) {
    const time = i / SAMPLE_RATE
    if (time >= 0.5 && time < 1.5) {
      signal[i] += 0.2 * Math.sin(2 * Math.PI * 440 * time)
      signal[i] += 0.1 * Math.sin(2 * Math.PI * 880 * time)
    }
  }

  return signal
}

const rms = (samples: Float32Array, start: number, end: number): number => {
  let sum = 0
  for (let i = start; i < end; i++) sum += samples[i] * samples[i]
  return Math.sqrt(sum / (end - start))
}

describe('denoiseSamples', () => {
  it('keeps the exact sample count and produces finite samples', async () => {
    const input = new Float32Array(SAMPLE_RATE)
    const result = await denoiseSamples(input, SAMPLE_RATE)

    expect(result.samples.length).toBe(input.length)
    expect(result.samples.every(Number.isFinite)).toBe(true)
    expect(result.noiseFrames).toBeGreaterThan(0)
  })

  it('reduces the noise floor while keeping the tone region', async () => {
    const input = createSpeechLikeSignal()
    const result = await denoiseSamples(input, SAMPLE_RATE, { bypassSnrDb: 0 })

    const inputNoise = rms(input, 0, Math.floor(0.4 * SAMPLE_RATE))
    const outputNoise = rms(result.samples, 0, Math.floor(0.4 * SAMPLE_RATE))
    const inputTone = rms(input, Math.floor(0.6 * SAMPLE_RATE), Math.floor(1.4 * SAMPLE_RATE))
    const outputTone = rms(
      result.samples,
      Math.floor(0.6 * SAMPLE_RATE),
      Math.floor(1.4 * SAMPLE_RATE)
    )

    expect(outputNoise).toBeLessThan(inputNoise * 0.7)
    expect(outputTone).toBeGreaterThan(inputTone * 0.4)
  })

  it('reports monotonic progress and finishes at 100%', async () => {
    const input = createSpeechLikeSignal()
    const progress: number[] = []
    await denoiseSamples(
      input,
      SAMPLE_RATE,
      { bypassSnrDb: 0 },
      { onProgress: (value) => progress.push(value.percent) }
    )

    expect(progress.length).toBeGreaterThan(0)
    expect(progress[progress.length - 1]).toBeCloseTo(100, 8)
    for (let i = 1; i < progress.length; i++)
      expect(progress[i]).toBeGreaterThanOrEqual(progress[i - 1])
  })

  it('can be aborted during processing', async () => {
    const input = createSpeechLikeSignal()
    const controller = new AbortController()
    let aborted = false

    const promise = denoiseSamples(
      input,
      SAMPLE_RATE,
      { bypassSnrDb: 0 },
      {
        signal: controller.signal,
        onProgress: () => {
          if (!aborted) {
            aborted = true
            controller.abort()
          }
        }
      }
    )

    await expect(promise).rejects.toThrow('SIGKILL')
  })

  it('rejects invalid options', async () => {
    await expect(
      denoiseSamples(new Float32Array(16), SAMPLE_RATE, { frameSize: 250 })
    ).rejects.toThrow('2 的幂')
    await expect(
      denoiseSamples(new Float32Array(16), SAMPLE_RATE, { spectralFloor: 2 })
    ).rejects.toThrow('spectralFloor')
  })

  it('bypasses clear audio when the estimated SNR is high', async () => {
    const input = new Float32Array(SAMPLE_RATE * 2)
    for (let i = 0; i < input.length; i++) {
      const time = i / SAMPLE_RATE
      if (time >= 0.5 && time < 1.5) {
        input[i] = 0.5 * Math.sin(2 * Math.PI * 440 * time)
      }
    }

    const result = await denoiseSamples(input, SAMPLE_RATE, { bypassSnrDb: 20 })

    expect(result.bypassed).toBe(true)
    expect(result.estimatedSnrDb).toBeGreaterThan(20)
    expect(Array.from(result.samples)).toEqual(Array.from(input))
  })

  it('handles an empty signal', async () => {
    const result = await denoiseSamples(new Float32Array(0), SAMPLE_RATE)
    expect(result.samples.length).toBe(0)
    expect(result.totalFrames).toBe(0)
  })
})

describe('denoiseWavFile', () => {
  it('writes a WAV with identical duration', async () => {
    const dir = await createTempDir()
    const inputPath = join(dir, 'input.wav')
    const outputPath = join(dir, 'output.wav')
    await writePcm16Wav(inputPath, createSpeechLikeSignal(), SAMPLE_RATE)

    const result = await denoiseWavFile(inputPath, outputPath)
    const readable = await import('../src/main/audio/wav')
    const output = await readable.readPcm16Wav(outputPath)

    expect(result.inputSamples).toBe(result.outputSamples)
    expect(output.samples.length).toBe(result.inputSamples)
    expect(result.sampleRate).toBe(SAMPLE_RATE)
  })
})
