import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg'
import { denoiseSamples } from '../src/main/audio/denoise'
import { readPcm16Wav, writePcm16Wav } from '../src/main/audio/wav'
import { FFMPEG_DENOISE_FILTERS } from '../src/shared/constants'

interface EvaluationClip {
  id: string
  split: 'dev' | 'test'
  transcript: string
}

interface GeneratedInput {
  key: string
  wavPath: string
  clip: EvaluationClip
  noiseType: 'clean' | 'white' | 'pink' | 'brown'
  snr: number | null
  inputSnr: number | null
}

interface EvaluationRow {
  clipId: string
  split: 'dev' | 'test'
  noiseType: string
  targetSnr: number | null
  inputSnr: number | null
  system: string
  outputSnr: number | null
  snrImprovement: number | null
  cer: number | null
  runtimeMs: number
  recognizedText?: string
}

const EVALUATION_CLIPS: EvaluationClip[] = [
  {
    id: '6567034835218108721',
    split: 'dev',
    transcript: '由于分离和重组，变异在每一代的两个库之间来回变动。'
  },
  {
    id: '10852536777113131618',
    split: 'dev',
    transcript:
      '因此，一个组织在共同努力克服障碍的过程中，往往会带来新的创新流程，以满足客户的需求。'
  },
  {
    id: '14171001004525376046',
    split: 'test',
    transcript: '咖喱饭菜是一道以香草和香料为主的菜肴，并配以肉类或蔬菜。'
  },
  {
    id: '2457828970653407656',
    split: 'test',
    transcript: '场景在金字塔上展示，不同的金字塔被点亮。'
  },
  {
    id: '16106752411261640702',
    split: 'test',
    transcript:
      '同理，有了申根签证，你就不必分别向每个申根成员国申请签证，从而节省了时间、金钱和手续。'
  },
  {
    id: '3633749473030786535',
    split: 'test',
    transcript: '植物能制造人类吸入的氧气，吸收人类呼出的二氧化碳。'
  }
]

const SAMPLE_RATE = 16000
const NOISE_TYPES = ['white', 'pink', 'brown'] as const
const SNR_LEVELS = [0, 5, 10] as const

const OUTPUT_ROOT = resolve(process.cwd(), '..', 'eval-data')
const CLEAN_DIR = join(OUTPUT_ROOT, 'clean-pcm16')

interface CliOptions {
  split: 'dev' | 'test' | 'all'
  asr: boolean
  model: 'base' | 'turbo'
  backend: 'gpu' | 'cpu'
  systems: string[]
  overSubtraction: number
  minOverSubtraction: number
  spectralFloor: number
  frequencySmoothing: number
  temporalSmoothing: number
  bypassSnrDb: number
  outputName: string
}

const parseArgs = (): CliOptions => {
  const values = new Map<string, string>()
  for (const arg of process.argv.slice(2)) {
    const match = /^--([^=]+)=(.*)$/.exec(arg)
    if (match) values.set(match[1], match[2])
  }

  return {
    split: (values.get('split') as CliOptions['split']) ?? 'all',
    asr: values.get('asr') !== 'false',
    model: (values.get('model') as CliOptions['model']) ?? 'turbo',
    backend: (values.get('backend') as CliOptions['backend']) ?? 'gpu',
    systems: (values.get('systems') ?? 'none,ffmpeg,custom').split(',').filter(Boolean),
    overSubtraction: Number(values.get('alpha') ?? '1.2'),
    minOverSubtraction: Number(values.get('minalpha') ?? '1.0'),
    spectralFloor: Number(values.get('floor') ?? '0.1'),
    frequencySmoothing: Number(values.get('freq') ?? '0.3'),
    temporalSmoothing: Number(values.get('temporal') ?? '0.2'),
    bypassSnrDb: Number(values.get('bypass') ?? '20'),
    outputName: values.get('out') ?? 'results'
  }
}

const WHISPER_MODEL_FILES: Record<CliOptions['model'], string> = {
  base: 'ggml-base.bin',
  turbo: 'ggml-large-v3-turbo.bin'
}

const findWhisperModel = (model: CliOptions['model']): string => {
  if (process.env.WHISPER_MODEL_PATH) return process.env.WHISPER_MODEL_PATH

  const appData = process.env.APPDATA
  if (appData) {
    const windowsPath = join(
      appData,
      'audio-editing',
      'models',
      'whisper',
      WHISPER_MODEL_FILES[model]
    )
    if (existsSync(windowsPath)) return windowsPath
  }

  throw new Error(`未找到 Whisper ${model} 模型，请设置 WHISPER_MODEL_PATH`)
}

const createPrng = (seed: number): (() => number) => {
  let state = seed >>> 0
  return () => {
    state = (1664525 * state + 1013904223) >>> 0
    return state / 0xffffffff
  }
}

const hashSeed = (value: string): number => {
  let hash = 2166136261
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

const createNoise = (
  type: (typeof NOISE_TYPES)[number],
  length: number,
  seed: number
): Float32Array => {
  const random = createPrng(seed)
  const output = new Float32Array(length)

  if (type === 'white') {
    for (let i = 0; i < length; i++) {
      const u1 = Math.max(random(), 1e-12)
      const u2 = random()
      output[i] = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2)
    }
    return output
  }

  if (type === 'pink') {
    let b0 = 0
    let b1 = 0
    let b2 = 0
    let b3 = 0
    let b4 = 0
    let b5 = 0
    let b6 = 0

    for (let i = 0; i < length; i++) {
      const white = random() * 2 - 1
      b0 = 0.99886 * b0 + white * 0.0555179
      b1 = 0.99332 * b1 + white * 0.0750759
      b2 = 0.969 * b2 + white * 0.153852
      b3 = 0.8665 * b3 + white * 0.3104856
      b4 = 0.55 * b4 + white * 0.5329522
      b5 = -0.7616 * b5 - white * 0.016898
      output[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362
      b6 = white * 0.115926
    }
    return output
  }

  let brown = 0
  for (let i = 0; i < length; i++) {
    brown = (brown + (random() * 2 - 1) * 0.02) / 1.02
    output[i] = brown
  }
  return output
}

const normalizeRms = (samples: Float32Array): void => {
  let mean = 0
  for (let i = 0; i < samples.length; i++) mean += samples[i]
  mean /= samples.length

  let sum = 0
  for (let i = 0; i < samples.length; i++) {
    samples[i] -= mean
    sum += samples[i] * samples[i]
  }

  const rms = Math.sqrt(sum / samples.length) || 1
  for (let i = 0; i < samples.length; i++) samples[i] /= rms
}

const rmsOf = (samples: Float32Array): number => {
  let sum = 0
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i]
  return Math.sqrt(sum / samples.length)
}

const snrDb = (clean: Float32Array, other: Float32Array): number => {
  const length = Math.min(clean.length, other.length)
  let signalEnergy = 0
  let noiseEnergy = 0

  for (let i = 0; i < length; i++) {
    signalEnergy += clean[i] * clean[i]
    const diff = other[i] - clean[i]
    noiseEnergy += diff * diff
  }

  return 10 * Math.log10(Math.max(signalEnergy, 1e-12) / Math.max(noiseEnergy, 1e-12))
}

const mixNoise = (clean: Float32Array, noise: Float32Array, targetSnr: number): Float32Array => {
  normalizeRms(noise)
  const cleanRms = rmsOf(clean)
  const noiseRms = cleanRms / Math.pow(10, targetSnr / 20)
  const mixed = new Float32Array(clean.length)
  let peak = 0

  for (let i = 0; i < clean.length; i++) {
    mixed[i] = clean[i] + noise[i] * noiseRms
    peak = Math.max(peak, Math.abs(mixed[i]))
  }

  if (peak > 0.999) {
    const scale = 0.999 / peak
    for (let i = 0; i < mixed.length; i++) mixed[i] *= scale
  }

  return mixed
}

const runFfmpegDenoise = (input: string, output: string): number => {
  const start = performance.now()
  execFileSync(
    ffmpegInstaller.path,
    [
      '-y',
      '-v',
      'error',
      '-i',
      input,
      '-af',
      FFMPEG_DENOISE_FILTERS.join(','),
      '-ar',
      String(SAMPLE_RATE),
      '-ac',
      '1',
      '-c:a',
      'pcm_s16le',
      output
    ],
    { stdio: 'pipe' }
  )
  return performance.now() - start
}

const runWhisperBatch = (
  whisperBinary: string,
  modelPath: string,
  inputPaths: string[],
  useGpu: boolean
): number => {
  const start = performance.now()
  execFileSync(
    whisperBinary,
    [
      '--file',
      ...inputPaths,
      '--model',
      modelPath,
      '--language',
      'zh',
      '--threads',
      useGpu ? '8' : '16',
      ...(useGpu ? [] : ['--no-gpu']),
      '-otxt',
      '-np'
    ],
    { stdio: 'pipe', timeout: 60 * 60 * 1000 }
  )
  return performance.now() - start
}

const requireText = (filePath: string): string => {
  if (!existsSync(filePath)) throw new Error(`识别结果不存在：${filePath}`)
  return readFileSync(filePath, 'utf8')
}

const normalizeText = (text: string): string =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]/gu, '')

const levenshtein = (left: string, right: string): number => {
  const a = Array.from(left)
  const b = Array.from(right)
  const previous = new Uint32Array(b.length + 1)
  const current = new Uint32Array(b.length + 1)

  for (let j = 0; j <= b.length; j++) previous[j] = j

  for (let i = 1; i <= a.length; i++) {
    current[0] = i
    for (let j = 1; j <= b.length; j++) {
      const substitution = previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, substitution)
    }
    previous.set(current)
  }

  return previous[b.length]
}

const characterErrorRate = (reference: string, hypothesis: string): number => {
  const normalizedReference = normalizeText(reference)
  const normalizedHypothesis = normalizeText(hypothesis)
  if (!normalizedReference) return 0
  return (
    levenshtein(normalizedReference, normalizedHypothesis) / Array.from(normalizedReference).length
  )
}

const average = (values: number[]): number =>
  values.length > 0 ? values.reduce((sum, value) => sum + value, 0) / values.length : Number.NaN

const formatNumber = (value: number, digits = 3): string =>
  Number.isFinite(value) ? value.toFixed(digits) : ''

const writeCsv = async (filePath: string, rows: EvaluationRow[]): Promise<void> => {
  const header = [
    'clipId',
    'split',
    'noiseType',
    'targetSnr',
    'inputSnr',
    'system',
    'outputSnr',
    'snrImprovement',
    'cer',
    'runtimeMs',
    'recognizedText'
  ]

  const lines = [header.join(',')]
  for (const row of rows) {
    const values = [
      row.clipId,
      row.split,
      row.noiseType,
      row.targetSnr,
      row.inputSnr,
      row.system,
      row.outputSnr,
      row.snrImprovement,
      row.cer,
      row.runtimeMs,
      row.recognizedText ?? ''
    ].map((value) => {
      const text = value === null || value === undefined ? '' : String(value)
      return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
    })
    lines.push(values.join(','))
  }

  await writeFile(filePath, `${lines.join('\n')}\n`, 'utf8')
}

interface PendingAsr {
  row: EvaluationRow
  wavPath: string
  inputPath?: string
}

const main = async (): Promise<void> => {
  const options = parseArgs()
  const clips =
    options.split === 'all'
      ? EVALUATION_CLIPS
      : EVALUATION_CLIPS.filter((clip) => clip.split === options.split)

  if (clips.length === 0) throw new Error(`没有匹配的评测语音：${options.split}`)

  const modelPath = options.asr ? findWhisperModel(options.model) : ''
  const whisperBinary = join(
    process.cwd(),
    'resources',
    options.backend === 'gpu' ? 'whisper' : 'whisper-cpu',
    process.platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli'
  )
  if (options.asr && !existsSync(whisperBinary))
    throw new Error(`whisper-cli 不存在：${whisperBinary}`)

  const generatedDir = join(OUTPUT_ROOT, 'generated', options.outputName)
  const noisyDir = join(generatedDir, 'noisy')
  const denoisedDir = join(generatedDir, 'denoised')
  const asrDir = join(generatedDir, 'asr')
  const resultDir = join(OUTPUT_ROOT, 'results')
  await rm(asrDir, { recursive: true, force: true })
  await Promise.all([
    mkdir(noisyDir, { recursive: true }),
    mkdir(denoisedDir, { recursive: true }),
    mkdir(asrDir, { recursive: true }),
    mkdir(resultDir, { recursive: true })
  ])

  const inputs: GeneratedInput[] = []

  for (const clip of clips) {
    const cleanWavPath = join(CLEAN_DIR, `${clip.id}.wav`)
    if (!existsSync(cleanWavPath)) throw new Error(`缺少干净语音：${cleanWavPath}`)
    const cleanWav = await readPcm16Wav(cleanWavPath)

    inputs.push({
      key: `${clip.id}_clean`,
      wavPath: cleanWavPath,
      clip,
      noiseType: 'clean',
      snr: null,
      inputSnr: null
    })

    for (const noiseType of NOISE_TYPES) {
      for (const snr of SNR_LEVELS) {
        const key = `${clip.id}_${noiseType}_${snr}`
        const outputPath = join(noisyDir, `${key}.wav`)
        const noise = createNoise(noiseType, cleanWav.samples.length, hashSeed(key))
        const mixed = mixNoise(cleanWav.samples, noise, snr)
        await writePcm16Wav(outputPath, mixed, SAMPLE_RATE)

        inputs.push({
          key,
          wavPath: outputPath,
          clip,
          noiseType,
          snr,
          inputSnr: snrDb(cleanWav.samples, mixed)
        })
      }
    }
  }

  const rows: EvaluationRow[] = []
  const pendingAsr: PendingAsr[] = []

  for (const input of inputs) {
    const cleanWav = await readPcm16Wav(join(CLEAN_DIR, `${input.clip.id}.wav`))

    for (const system of options.systems) {
      let processingWav = input.wavPath
      let runtimeMs = 0

      if (system === 'ffmpeg') {
        const outputPath = join(denoisedDir, `${input.key}_ffmpeg.wav`)
        runtimeMs = runFfmpegDenoise(input.wavPath, outputPath)
        processingWav = outputPath
      } else if (system === 'custom') {
        const outputPath = join(denoisedDir, `${input.key}_custom.wav`)
        const start = performance.now()
        const sourceWav = await readPcm16Wav(input.wavPath)
        const result = await denoiseSamples(
          sourceWav.samples,
          SAMPLE_RATE,
          {
            overSubtraction: options.overSubtraction,
            minOverSubtraction: options.minOverSubtraction,
            spectralFloor: options.spectralFloor,
            frequencySmoothing: options.frequencySmoothing,
            temporalSmoothing: options.temporalSmoothing,
            bypassSnrDb: options.bypassSnrDb
          },
          {
            onProgress: (progress) => {
              if (progress.processedFrames % 200 === 0) {
                process.stdout.write(`\r自定义降噪 ${input.key} ${progress.percent.toFixed(0)}%`)
              }
            }
          }
        )
        await writePcm16Wav(outputPath, result.samples, SAMPLE_RATE)
        runtimeMs = performance.now() - start
        processingWav = outputPath
        process.stdout.write('\n')
      } else if (system !== 'none') {
        throw new Error(`未知系统：${system}`)
      }

      const processedWav = await readPcm16Wav(processingWav)
      const outputSnr =
        input.noiseType === 'clean' ? null : snrDb(cleanWav.samples, processedWav.samples)

      const row: EvaluationRow = {
        clipId: input.clip.id,
        split: input.clip.split,
        noiseType: input.noiseType,
        targetSnr: input.snr,
        inputSnr: input.inputSnr,
        system,
        outputSnr,
        snrImprovement:
          input.inputSnr === null || outputSnr === null ? null : outputSnr - input.inputSnr,
        cer: null,
        runtimeMs,
        recognizedText: undefined
      }
      rows.push(row)
      if (options.asr) pendingAsr.push({ row, wavPath: processingWav })

      process.stdout.write(
        `${input.key} ${system} SNR=${input.inputSnr === null ? '-' : input.inputSnr.toFixed(2)} ` +
          `outSNR=${outputSnr === null ? '-' : outputSnr.toFixed(2)} processed\n`
      )
    }
  }

  if (options.asr) {
    const asrInputDir = join(asrDir, 'inputs')
    await mkdir(asrInputDir, { recursive: true })
    const batchSize = 30

    for (let batchStart = 0; batchStart < pendingAsr.length; batchStart += batchSize) {
      const batch = pendingAsr.slice(batchStart, batchStart + batchSize)
      for (const [index, item] of batch.entries()) {
        const inputPath = join(asrInputDir, `${String(batchStart + index).padStart(5, '0')}.wav`)
        await copyFile(item.wavPath, inputPath)
        item.inputPath = inputPath
      }

      const batchElapsed = runWhisperBatch(
        whisperBinary,
        modelPath,
        batch.map((item) => item.inputPath as string),
        options.backend === 'gpu'
      )
      const averageRuntime = batchElapsed / batch.length

      for (const item of batch) {
        if (!item.inputPath) continue
        const text = requireText(`${item.inputPath}.txt`)
        item.row.recognizedText = text
        item.row.cer = characterErrorRate(
          EVALUATION_CLIPS.find((clip) => clip.id === item.row.clipId)?.transcript ?? '',
          text
        )
        item.row.runtimeMs += averageRuntime
      }

      process.stdout.write(
        `ASR batch ${batchStart + 1}-${batchStart + batch.length}/${pendingAsr.length} ` +
          `耗时 ${(batchElapsed / 1000).toFixed(1)}s\n`
      )
    }
  }

  const resultJsonPath = join(resultDir, `${options.outputName}.json`)
  const resultCsvPath = join(resultDir, `${options.outputName}.csv`)

  await writeFile(
    resultJsonPath,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        source: {
          corpus: 'google/fleurs',
          config: 'cmn_hans_cn',
          split: 'test',
          license: 'CC-BY-4.0',
          revision: '70bb2e84b976b7e960aa89f1c648e09c59f894dd'
        },
        options,
        clips,
        rows
      },
      null,
      2
    ),
    'utf8'
  )
  await writeCsv(resultCsvPath, rows)

  const summaryRows: string[] = []
  for (const system of options.systems) {
    for (const noiseType of ['clean', ...NOISE_TYPES]) {
      for (const snr of noiseType === 'clean' ? [null] : SNR_LEVELS) {
        const subset = rows.filter(
          (row) =>
            row.system === system &&
            row.noiseType === noiseType &&
            (snr === null || row.targetSnr === snr)
        )
        if (subset.length === 0) continue
        const cers = subset.map((row) => row.cer).filter((value): value is number => value !== null)
        const improvements = subset
          .map((row) => row.snrImprovement)
          .filter((value): value is number => value !== null)
        summaryRows.push(
          `| ${system} | ${noiseType} | ${snr ?? '-'} | ${formatNumber(average(cers))} | ${formatNumber(
            average(improvements),
            2
          )} | ${formatNumber(average(subset.map((row) => row.runtimeMs)))} |`
        )
      }
    }
  }

  const summary = [
    '# 降噪对比实验结果',
    '',
    `- 语音来源：Google FLEURS cmn_hans_cn test，CC BY 4.0`,
    `- 数据划分：${options.split}`,
    `- 自研参数：alpha=${options.overSubtraction}, minAlpha=${options.minOverSubtraction}, floor=${options.spectralFloor}, freq=${options.frequencySmoothing}, temporal=${options.temporalSmoothing}, bypass=${options.bypassSnrDb}`,
    `- ASR 模型：Whisper ${options.model}（${WHISPER_MODEL_FILES[options.model]}）`,
    `- ASR 后端：${options.backend}`,
    `- 运行时间单位：ms`,
    '',
    '| 系统 | 噪声 | 目标 SNR/dB | CER | SNR 改善/dB | 平均耗时/ms |',
    '| --- | --- | --- | --- | --- | --- |',
    ...summaryRows,
    ''
  ].join('\n')

  await writeFile(join(resultDir, `${options.outputName}.summary.md`), summary, 'utf8')

  console.log(`\n结果已写入：${resultJsonPath}`)
  console.log(`汇总：${resultCsvPath}`)
  console.log(summary)
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
