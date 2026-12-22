import { Fft } from './fft'
import { readPcm16Wav, writePcm16Wav } from './wav'

export interface DenoiseOptions {
  /** FFT 帧长，必须为 2 的幂。默认 512（16 kHz 下 32 ms） */
  frameSize?: number
  /** 帧移，默认 160（16 kHz 下 10 ms） */
  hopSize?: number
  /** 取能量最低的多少比例帧估计噪声功率谱 */
  noisePercentile?: number
  /** 低信噪比时使用的过减因子 */
  overSubtraction?: number
  /** 高信噪比时使用的过减因子 */
  minOverSubtraction?: number
  /** 是否按当前帧信噪比自适应降低过减因子 */
  adaptiveOverSubtraction?: boolean
  /** 幅度谱下限，0 表示不限制 */
  spectralFloor?: number
  /** 频率方向平滑权重，0 表示关闭 */
  frequencySmoothing?: number
  /** 时间方向平滑权重，0 表示关闭 */
  temporalSmoothing?: number
  /** 估计信噪比高于该值时跳过降噪，0 表示不启用自动旁路 */
  bypassSnrDb?: number
}

export interface DenoiseProgress {
  processedFrames: number
  totalFrames: number
  percent: number
}

export interface DenoiseHooks {
  onProgress?: (progress: DenoiseProgress) => void
  signal?: AbortSignal
}

export interface DenoiseResult {
  inputSamples: number
  outputSamples: number
  sampleRate: number
  noiseFrames: number
  totalFrames: number
  estimatedSnrDb: number
  bypassed: boolean
}

interface ResolvedDenoiseOptions {
  frameSize: number
  hopSize: number
  noisePercentile: number
  overSubtraction: number
  minOverSubtraction: number
  adaptiveOverSubtraction: boolean
  spectralFloor: number
  frequencySmoothing: number
  temporalSmoothing: number
  bypassSnrDb: number
}

const DEFAULT_DENOISE_OPTIONS: ResolvedDenoiseOptions = {
  frameSize: 512,
  hopSize: 160,
  noisePercentile: 0.15,
  overSubtraction: 1.2,
  minOverSubtraction: 1.0,
  adaptiveOverSubtraction: true,
  spectralFloor: 0.1,
  frequencySmoothing: 0.3,
  temporalSmoothing: 0.2,
  bypassSnrDb: 20
}

const EPSILON = 1e-12

export class DenoiseAbortedError extends Error {
  constructor() {
    super('SIGKILL')
    this.name = 'DenoiseAbortedError'
  }
}

const isPowerOfTwo = (value: number): boolean => value > 0 && (value & (value - 1)) === 0

const resolveOptions = (options: DenoiseOptions = {}): ResolvedDenoiseOptions => {
  const resolved = { ...DEFAULT_DENOISE_OPTIONS, ...options }

  if (!isPowerOfTwo(resolved.frameSize) || resolved.frameSize < 64) {
    throw new Error('降噪算法的 frameSize 必须是大于等于 64 的 2 的幂')
  }
  if (resolved.hopSize <= 0 || resolved.hopSize > resolved.frameSize) {
    throw new Error('降噪算法的 hopSize 必须在 1 到 frameSize 之间')
  }
  if (resolved.noisePercentile <= 0 || resolved.noisePercentile > 1) {
    throw new Error('noisePercentile 必须在 0 到 1 之间')
  }
  if (resolved.overSubtraction < 1 || resolved.minOverSubtraction < 1) {
    throw new Error('过减因子不能小于 1')
  }
  if (resolved.minOverSubtraction > resolved.overSubtraction) {
    throw new Error('minOverSubtraction 不能大于 overSubtraction')
  }
  if (resolved.spectralFloor < 0 || resolved.spectralFloor > 1) {
    throw new Error('spectralFloor 必须在 0 到 1 之间')
  }
  if (
    resolved.frequencySmoothing < 0 ||
    resolved.frequencySmoothing > 1 ||
    resolved.temporalSmoothing < 0 ||
    resolved.temporalSmoothing > 1
  ) {
    throw new Error('平滑权重必须在 0 到 1 之间')
  }
  if (resolved.bypassSnrDb < 0) throw new Error('bypassSnrDb 不能为负数')

  return resolved
}

const createHannWindow = (size: number): Float64Array => {
  const window = new Float64Array(size)
  for (let i = 0; i < size; i++) {
    window[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / size))
  }
  return window
}

const yieldToEventLoop = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve)
  })

interface NoiseProfile {
  power: Float64Array
  frameCount: number
  estimatedSnrDb: number
}

const estimateNoiseProfile = (
  samples: Float32Array,
  options: ResolvedDenoiseOptions,
  window: Float64Array,
  fft: Fft
): NoiseProfile => {
  const { frameSize, hopSize, noisePercentile } = options
  const frameStarts: number[] = []
  const energies: number[] = []

  for (let start = 0; start < samples.length; start += hopSize) {
    let energy = 0
    for (let p = 0; p < frameSize; p++) {
      const sample = samples[start + p] ?? 0
      energy += sample * sample * window[p] * window[p]
    }
    frameStarts.push(start)
    energies.push(energy)
  }

  if (frameStarts.length === 0) {
    return {
      power: new Float64Array(frameSize / 2 + 1).fill(EPSILON),
      frameCount: 0,
      estimatedSnrDb: 0
    }
  }

  const sorted = energies
    .map((energy, index) => ({ energy, index }))
    .sort((a, b) => a.energy - b.energy)

  const count = Math.min(
    frameStarts.length,
    Math.max(3, Math.ceil(frameStarts.length * noisePercentile))
  )
  const noiseIndices = sorted.slice(0, count).map((item) => item.index)

  const totalEnergy = energies.reduce((sum, energy) => sum + energy, 0) / energies.length
  const noiseEnergy =
    noiseIndices.reduce((sum, index) => sum + energies[index], 0) / noiseIndices.length
  const estimatedSnrDb =
    10 * Math.log10(Math.max(totalEnergy - noiseEnergy, EPSILON) / Math.max(noiseEnergy, EPSILON))

  const power = new Float64Array(frameSize / 2 + 1)
  const real = new Float64Array(frameSize)
  const imag = new Float64Array(frameSize)

  for (const index of noiseIndices) {
    const start = frameStarts[index]
    real.fill(0)
    imag.fill(0)
    for (let p = 0; p < frameSize; p++) {
      real[p] = (samples[start + p] ?? 0) * window[p]
    }
    fft.transform(real, imag)

    for (let bin = 0; bin <= frameSize / 2; bin++) {
      power[bin] += real[bin] * real[bin] + imag[bin] * imag[bin]
    }
  }

  for (let bin = 0; bin <= frameSize / 2; bin++) {
    power[bin] = Math.max(power[bin] / noiseIndices.length, EPSILON)
  }

  return { power, frameCount: noiseIndices.length, estimatedSnrDb }
}

/**
 * 对单声道浮点 PCM 做谱减降噪。
 *
 * 处理流程：
 * 1. 取能量最低的一部分帧，估计噪声功率谱；
 * 2. 帧级 STFT，根据当前帧信噪比调整过减因子；
 * 3. 对幅度增益做频率/时间平滑，抑制音乐噪声；
 * 4. 逆 STFT，使用重叠相加并按窗能量归一化，严格保持输入采样点数。
 *
 * 该实现有意保持为可在 Node/Electron 主进程运行的纯 TypeScript，不依赖 FFmpeg 的
 * 降噪滤镜；外部 FFmpeg 只用于音频提取和格式转换。
 */
export async function denoiseSamples(
  input: Float32Array,
  sampleRate: number,
  options: DenoiseOptions = {},
  hooks: DenoiseHooks = {}
): Promise<{
  samples: Float32Array
  noiseFrames: number
  totalFrames: number
  estimatedSnrDb: number
  bypassed: boolean
}> {
  if (sampleRate <= 0) throw new Error('sampleRate 必须大于 0')
  if (input.length === 0) {
    return {
      samples: new Float32Array(0),
      noiseFrames: 0,
      totalFrames: 0,
      estimatedSnrDb: 0,
      bypassed: false
    }
  }

  const opts = resolveOptions(options)
  const { frameSize, hopSize } = opts
  const window = createHannWindow(frameSize)
  const fft = new Fft(frameSize)

  if (hooks.signal?.aborted) throw new DenoiseAbortedError()

  const noiseProfile = estimateNoiseProfile(input, opts, window, fft)

  // 干净录音如果被强制降噪，容易因为过度抑制反而损伤识别；可按估计信噪比自动跳过。
  if (opts.bypassSnrDb > 0 && noiseProfile.estimatedSnrDb >= opts.bypassSnrDb) {
    hooks.onProgress?.({ processedFrames: 1, totalFrames: 1, percent: 100 })
    return {
      samples: input.slice(),
      noiseFrames: noiseProfile.frameCount,
      totalFrames: 0,
      estimatedSnrDb: noiseProfile.estimatedSnrDb,
      bypassed: true
    }
  }

  // 在两端补零，保证原始信号首尾也能被完整的窗覆盖；处理结束后再裁回原始长度。
  const padding = frameSize
  const paddedLength = input.length + padding * 2
  const padded = new Float32Array(paddedLength)
  padded.set(input, padding)

  const totalFrames = Math.floor((paddedLength - frameSize) / hopSize) + 1
  const output = new Float64Array(paddedLength)
  const windowEnergy = new Float64Array(paddedLength)

  const real = new Float64Array(frameSize)
  const imag = new Float64Array(frameSize)
  const rawGain = new Float64Array(frameSize)
  let currentGain = new Float64Array(frameSize)
  let previousGain = new Float64Array(frameSize)

  const minGain = opts.spectralFloor
  const minGainSquared = minGain * minGain
  const noisePower = noiseProfile.power

  for (let frameIndex = 0; frameIndex < totalFrames; frameIndex++) {
    if (hooks.signal?.aborted) throw new DenoiseAbortedError()

    const start = frameIndex * hopSize
    real.fill(0)
    imag.fill(0)

    for (let p = 0; p < frameSize; p++) {
      real[p] = padded[start + p] * window[p]
    }

    fft.transform(real, imag)

    let framePowerSum = 0
    let noisePowerSum = 0
    for (let bin = 0; bin < frameSize / 2 + 1; bin++) {
      const power = real[bin] * real[bin] + imag[bin] * imag[bin]
      framePowerSum += power
      noisePowerSum += noisePower[bin]
    }

    let overSubtraction = opts.overSubtraction
    if (opts.adaptiveOverSubtraction) {
      const snrDb =
        10 * Math.log10(Math.max(framePowerSum, EPSILON) / Math.max(noisePowerSum, EPSILON))
      const adaptation = Math.max(0, Math.min(1, snrDb / 20))
      overSubtraction =
        opts.minOverSubtraction +
        (opts.overSubtraction - opts.minOverSubtraction) * (1 - adaptation)
    }

    for (let bin = 0; bin < frameSize / 2 + 1; bin++) {
      const power = real[bin] * real[bin] + imag[bin] * imag[bin]
      const gainSquared = 1 - (overSubtraction * noisePower[bin]) / Math.max(power, EPSILON)
      rawGain[bin] = Math.sqrt(Math.max(gainSquared, minGainSquared))
    }

    // 频率方向三点平滑，降低单频点增益突变带来的音乐噪声。
    for (let bin = 0; bin < frameSize / 2 + 1; bin++) {
      const left = bin === 0 ? rawGain[bin] : rawGain[bin - 1]
      const right = bin === frameSize / 2 ? rawGain[bin] : rawGain[bin + 1]
      const frequencySmoothed =
        (1 - opts.frequencySmoothing) * rawGain[bin] +
        (opts.frequencySmoothing * (left + right)) / 2
      const smoothed =
        opts.temporalSmoothing * previousGain[bin] +
        (1 - opts.temporalSmoothing) * frequencySmoothed
      currentGain[bin] = Math.max(minGain, Math.min(1, smoothed))
    }

    for (let bin = 0; bin < frameSize / 2 + 1; bin++) {
      const gain = currentGain[bin]
      real[bin] *= gain
      imag[bin] *= gain
      if (bin > 0 && bin < frameSize / 2) {
        real[frameSize - bin] *= gain
        imag[frameSize - bin] *= gain
      }
    }

    fft.transform(real, imag, true)

    for (let p = 0; p < frameSize; p++) {
      const index = start + p
      output[index] += real[p] * window[p]
      windowEnergy[index] += window[p] * window[p]
    }

    const recycledGain = previousGain
    previousGain = currentGain
    currentGain = recycledGain

    if (frameIndex % 16 === 0 || frameIndex === totalFrames - 1) {
      hooks.onProgress?.({
        processedFrames: frameIndex + 1,
        totalFrames,
        percent: ((frameIndex + 1) / totalFrames) * 100
      })
      await yieldToEventLoop()
    }
  }

  const result = new Float32Array(input.length)
  for (let i = 0; i < input.length; i++) {
    const index = padding + i
    const energy = windowEnergy[index]
    result[i] = energy > EPSILON ? output[index] / energy : 0
  }

  if (hooks.signal?.aborted) throw new DenoiseAbortedError()

  return {
    samples: result,
    noiseFrames: noiseProfile.frameCount,
    totalFrames,
    estimatedSnrDb: noiseProfile.estimatedSnrDb,
    bypassed: false
  }
}

export async function denoiseWavFile(
  inputPath: string,
  outputPath: string,
  options: DenoiseOptions = {},
  hooks: DenoiseHooks = {}
): Promise<DenoiseResult> {
  const wav = await readPcm16Wav(inputPath)
  const result = await denoiseSamples(wav.samples, wav.sampleRate, options, hooks)

  await writePcm16Wav(outputPath, result.samples, wav.sampleRate)

  return {
    inputSamples: wav.samples.length,
    outputSamples: result.samples.length,
    sampleRate: wav.sampleRate,
    noiseFrames: result.noiseFrames,
    totalFrames: result.totalFrames,
    estimatedSnrDb: result.estimatedSnrDb,
    bypassed: result.bypassed
  }
}
