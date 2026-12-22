import { app, ipcMain } from 'electron'
import { spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createWriteStream, existsSync } from 'node:fs'
import { mkdir, rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type {
  WhisperDownloadProgress,
  WhisperModelType,
  AudioRecognizeOptions,
  StartRecognizeOptions,
  CutAudioOptions
} from '../shared/type'
import { setInstanceList, setWorkList } from './work'
import {
  WHISPER_MODEL_SOURCES,
  SINGAL,
  WHISPER_MODEL_NAME,
  WHISPER_CLI_OUTPUT_FLAG,
  AUDIO_CODEC,
  WHSIPER_STREAM_MODE,
  REGEX,
  WHISPER_STREAM_BLOCK_WORD,
  WHISPER_MODEL_TYPE,
  DENOISE_MODE,
  FFMPEG_DENOISE_FILTERS
} from '../shared/constants'
import { cutAudio } from './ffmpeg'
import { denoiseWavFile } from './audio/denoise'

/** 当前进行中的 whisper-stream 进程（同一时刻只允许一个） */
let streamProcess: ChildProcess | null = null

/** 当前进行中的模型下载任务（同一时刻只允许一个） */
let downloadController: AbortController | null = null

/**
 * 集成 whisper.cpp（与内置 FFmpeg 同一模式）：
 * - 二进制：生产环境随应用分发（electron-builder extraResources 复制到
 *   process.resourcesPath/whisper/），开发环境用 WHISPER_PATH 环境变量指定。
 * - 模型（GGML）：运行时按需下载，缓存到 userData/models/whisper/，此处不负责下载。
 */
const WHISPER_BINARY_NAME = process.platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli'
const WHISPER_STREAM_BINARY_NAME =
  process.platform === 'win32' ? 'whisper-stream.exe' : 'whisper-stream'

/** 提取 whisper 进度行 `whisper_print_progress_callback: progress = NN%` 中的百分比 */
const PROGRESS_RE = /progress\s*=\s*(\d+)%/
/** 剥离 whisper-stream 用于原地刷新的 ANSI 控制序列（\33[2K 等） */
// eslint-disable-next-line no-control-regex
const ANSI_RE = /\x1b\[[0-9;]*[A-Za-z]/g

/** 模型存放目录（默认缓存于用户数据目录，运行时按需下载） */
export function getWhisperModelDir(): string {
  return process.env.WHISPER_MODEL_DIR ?? join(app.getPath('userData'), 'models', 'whisper')
}

/** 指定模型的 GGML 文件绝对路径 */
export function getWhisperModelPath(model: WhisperModelType): string {
  return join(getWhisperModelDir(), WHISPER_MODEL_NAME[model.toUpperCase()])
}

/**
 * whisper 二进制目录：
 * - useGPU 为 true 时用 Vulkan 版（resources/whisper/，含 ggml-vulkan.dll）
 * - useGPU 为 false 时用 CPU 版（resources/whisper-cpu/，不含 ggml-vulkan.dll）
 *
 * 之所以按目录而非仅靠 --no-gpu 区分：whisper.cpp 以 GGML_BACKEND_DL 动态加载后端，
 * 启动时会无条件扫描 exe 同目录下的 ggml-vulkan.dll 并加载；在部分低端/混合显卡
 * （如 NVIDIA T400）上该加载过程本身就会访问违例崩溃（退出码 0xC0000005），且发生在
 * “是否使用 GPU”的判断之前。因此 CPU 模式必须让 exe 所在目录里不存在该 DLL。
 */
function getWhisperBinDir(useGPU: boolean): string {
  return join(app.getAppPath(), 'resources', useGPU ? 'whisper' : 'whisper-cpu')
}

/**
 * 解析 whisper-cli 二进制路径：
 * - 环境变量 WHISPER_PATH 优先（开发 / 调试）
 * - 开发环境：项目 resources/whisper/（GPU）或 resources/whisper-cpu/（CPU）
 * - 打包后：二进制位于 app.asar 内，由 asarUnpack 解包到 app.asar.unpacked，
 *   需从解包副本启动（与内置 FFmpeg 同一模式）
 */
export function getWhisperBinaryPath(useGPU: boolean): string {
  if (process.env.WHISPER_PATH) return process.env.WHISPER_PATH
  const binaryPath = join(getWhisperBinDir(useGPU), WHISPER_BINARY_NAME)
  return app.isPackaged ? binaryPath.replace('app.asar', 'app.asar.unpacked') : binaryPath
}

/** 解析 whisper-stream 二进制路径（与 whisper-cli 同一目录，WHISPER_STREAM_PATH 优先） */
function getWhisperStreamBinaryPath(useGPU: boolean): string {
  if (process.env.WHISPER_STREAM_PATH) return process.env.WHISPER_STREAM_PATH
  const binaryPath = join(getWhisperBinDir(useGPU), WHISPER_STREAM_BINARY_NAME)
  return app.isPackaged ? binaryPath.replace('app.asar', 'app.asar.unpacked') : binaryPath
}

/**
 * 从单个源下载模型到临时文件（调用方负责重命名与清理）。
 * 失败（网络错误 / 非 2xx / HTML 错误页 / 下载不完整）时抛错，供上层切换下一个源。
 */
async function downloadFrom(
  model: WhisperModelType,
  baseUrl: string,
  tmpPath: string,
  onProgress?: (progress: WhisperDownloadProgress) => void,
  signal?: AbortSignal
): Promise<void> {
  const res = await fetch(`${baseUrl}/${WHISPER_MODEL_NAME[model.toUpperCase()]}`, {
    redirect: 'follow',
    signal
  })

  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)

  // 镜像/网关可能对 404 返回 HTML 页面且 status 200，按 content-type 拦截
  const contentType = res.headers.get('content-type') || ''
  if (contentType.includes('text/html')) throw new Error('返回 HTML 页面，疑似未命中模型')

  const total = Number(res.headers.get('content-length') || 0)
  let loaded = 0
  const writer = createWriteStream(tmpPath)

  try {
    const reader = res.body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break

      const chunk = value as Uint8Array
      loaded += chunk.byteLength
      onProgress?.({ model, loaded, total, percent: total > 0 ? loaded / total : 0 })

      // 背压：写缓冲满时等待排空，避免大文件撑爆内存
      if (!writer.write(chunk)) {
        await new Promise<void>((resolve, reject) => {
          writer.once('drain', resolve)
          writer.once('error', reject)
        })
      }
    }

    await new Promise<void>((resolve, reject) => {
      writer.once('finish', resolve)
      writer.once('error', reject)
      writer.end()
    })
  } catch (err) {
    writer.destroy()
    throw err
  }

  // content-length 已知时校验完整性，防止把中断的半成品当成品
  if (total > 0 && loaded < total) throw new Error(`下载不完整：${loaded}/${total} 字节`)
}

/**
 * 下载模型到本地缓存目录（已存在则直接返回路径）。
 * 依次尝试各个源，全部失败才抛错；先写临时文件再原子重命名，避免中断留下半成品。
 */
export async function downloadModel(
  model: WhisperModelType,
  onProgress?: (progress: WhisperDownloadProgress) => void
): Promise<string> {
  const modelPath = getWhisperModelPath(model)
  if (existsSync(modelPath)) return modelPath

  // 开始新下载前先停掉仍在进行的旧任务（同一时刻只允许一个）
  downloadController?.abort()

  const dir = getWhisperModelDir()
  await mkdir(dir, { recursive: true })

  const tmpPath = join(dir, `${WHISPER_MODEL_NAME[model.toUpperCase()]}.part`)
  const errors: string[] = []
  const controller = new AbortController()
  downloadController = controller

  try {
    for (const baseUrl of WHISPER_MODEL_SOURCES) {
      try {
        await downloadFrom(model, baseUrl, tmpPath, onProgress, controller.signal)
        await rename(tmpPath, modelPath)
        return modelPath
      } catch (err) {
        // 用户主动停止时清理半成品临时文件，并以 SIGKILL 标记（与 ffmpeg 停止约定一致）
        if (controller.signal.aborted) {
          await rm(tmpPath, { force: true })
          throw new Error(SINGAL.SIGKILL)
        }
        errors.push(`${baseUrl} -> ${err instanceof Error ? err.message : String(err)}`)
        await rm(tmpPath, { force: true })
      }
    }

    throw new Error(`模型下载失败，已尝试全部源：\n${errors.join('\n')}`)
  } finally {
    if (downloadController === controller) downloadController = null
  }
}

/** 构建 whisper-cli 参数 */
const buildArgs = (options: AudioRecognizeOptions, wavPath: string): string[] => {
  const args = [
    '--file',
    wavPath,
    '--model',
    getWhisperModelPath(options.model),
    '--language',
    options.language,
    '--threads',
    options.CPUthreads,
    '-of',
    options.outputFileWithoutExt,
    WHISPER_CLI_OUTPUT_FLAG[options.outputExtension.toUpperCase()],
    '-pp'
  ]
  if (options.prompt) args.push('--prompt', options.prompt)
  if (options.translate) args.push('-tr')
  if (!options.useGPU) args.push('--no-gpu')
  return args
}

/** 构建 whisper-stream 参数（实时麦克风流式识别） */
const buildStreamArgs = (options: StartRecognizeOptions): string[] => {
  const args = [
    '--model',
    getWhisperModelPath(options.model),
    '--language',
    options.language ?? 'auto',
    '--threads',
    options.CPUthreads.toString()
  ]

  if (options.recognizeMode === WHSIPER_STREAM_MODE.VAD) {
    args.push('--step', '0')
    args.push('--length', '30000')
  } else if (options.recognizeMode === WHSIPER_STREAM_MODE.CONTINUOUS) {
    args.push('--step', '500')
    args.push('--length', '5000')
  }
  args.push('-vth', '0.6')
  if (!options.useGPU) args.push('--no-gpu')
  return args
}

/**
 * 启动 whisper-cli 并等待结束；whisper 的进度与错误都输出在 stderr。
 * 对 stderr 做增量解析：按 \r / \n 切分，实时提取进度回调；
 * 同时仅保留末尾若干行用于失败时报错，不累积整个 stderr。
 */
const runWhisperCli = (
  binary: string,
  args: string[],
  onProgress?: (progress: number) => void,
  id?: number
): Promise<void> => {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(binary, args, { windowsHide: true })
    if (id) setInstanceList(id, child)

    // 尚未以 \r / \n 结束的残段，留待下一个 chunk 补齐
    let pending = ''
    // 只留末尾几行，避免长音频时 stderr 无限增长
    const errorTail: string[] = []

    child.stderr.on('data', (chunk: Buffer) => {
      pending += chunk.toString()

      // 进度与日志可能用 \r 原地刷新，须同时按 \r 和 \n 切分
      const segments = pending.split(/[\r\n]+/)
      pending = segments.pop() ?? ''

      for (const segment of segments) {
        if (!segment) continue
        const match = PROGRESS_RE.exec(segment)
        if (match) onProgress?.(Number(match[1]))
        errorTail.push(segment)
      }
      if (errorTail.length > 10) errorTail.splice(0, errorTail.length - 10)
    })

    child.on('error', reject)
    child.on('close', (code, signal) => {
      // Windows 上 kill 不产生 signal，用 child.killed 区分“用户停止”与“进程崩溃”
      if (child.killed) {
        reject(new Error(SINGAL.SIGKILL))
        return
      }
      if (code === 0) resolve()
      else {
        // 始终带上退出码/信号：进程崩溃（如访问违例 0xC0000005）时 stderr
        // 往往只有正常加载日志、没有错误行，只取 stderr 末尾会掩盖真实退出原因。
        const tail = errorTail.join('\n').trim()
        reject(
          new Error(
            `whisper.cpp 进程异常退出（退出码 ${code}，信号 ${signal}）${tail ? `\n${tail}` : ''}`
          )
        )
      }
    })
  })
}

ipcMain.handle('whisper:getWhisperModelDir', () => {
  return getWhisperModelDir()
})

ipcMain.handle('whisper:getDownloadModelList', () => {
  const list: WhisperModelType[] = []
  Object.values(WHISPER_MODEL_TYPE).forEach((type) => {
    if (existsSync(getWhisperModelPath(type))) list.push(type)
  })
  return list
})

ipcMain.handle('whisper:checkModel', (_, model: WhisperModelType): boolean => {
  if (existsSync(getWhisperModelPath(model))) return true
  return false
})

ipcMain.handle('whisper:downloadModel', (event, model: WhisperModelType): Promise<string> => {
  return downloadModel(model, (progress) => {
    event.sender.send('whisper:downloadProgress', progress)
  })
})

ipcMain.handle('whisper:stopDownloadModel', () => {
  downloadController?.abort()
})

interface RecognitionProgressRange {
  start: number
  end: number
}

const DEFAULT_PROGRESS_RANGE: RecognitionProgressRange = { start: 0, end: 100 }

const setRangeProgress = (
  id: number | undefined,
  range: RecognitionProgressRange,
  localPercent: number
): void => {
  if (!id) return
  const clamped = Math.max(0, Math.min(100, localPercent))
  const progress = range.start + ((range.end - range.start) * clamped) / 100
  setWorkList(id, { progress })
}

/**
 * 提取 16 kHz 单声道 WAV、可选降噪，然后调用 whisper-cli 输出结果。
 *
 * 既供普通音频识别使用，也供视频字幕流程复用。progressRange 用于把整个识别流程
 * 映射到外层任务的一个进度区间（例如视频字幕：识别占 0–80%，封装占 80–100%）。
 */
export async function recognizeAudio(
  options: AudioRecognizeOptions,
  id?: number,
  progressRange: RecognitionProgressRange = DEFAULT_PROGRESS_RANGE
): Promise<void> {
  const binary = getWhisperBinaryPath(options.useGPU)
  const model = getWhisperModelPath(options.model)

  if (!existsSync(binary)) throw new Error(`whisper.cpp 二进制未找到：${binary}`)
  if (!existsSync(model)) throw new Error(`识别模型尚未下载：${model}`)

  const sessionId = randomUUID()
  const extractedWav = join(tmpdir(), `whisper-${sessionId}-input.wav`)
  const denoisedWav = join(tmpdir(), `whisper-${sessionId}-denoised.wav`)
  const denoiseMode = options.denoiseMode ?? DENOISE_MODE.OFF

  const wavOptions: CutAudioOptions = {
    inputAudio: options.inputAudio,
    outputAudio: extractedWav,
    audioCodec: AUDIO_CODEC.PCM_S16LE,
    audioExtension: 'wav',
    audioFrequency: 16000,
    audioChannels: 1
  }

  if (denoiseMode === DENOISE_MODE.FFMPEG) {
    wavOptions.audioFilters = [...FFMPEG_DENOISE_FILTERS]
  }

  const extractionEnd =
    denoiseMode === DENOISE_MODE.OFF ? 10 : denoiseMode === DENOISE_MODE.FFMPEG ? 30 : 10
  const recognitionStart = denoiseMode === DENOISE_MODE.OFF ? 10 : 30

  const setStageProgress = (stageStart: number, stageEnd: number, percent: number): void => {
    const local = stageStart + ((stageEnd - stageStart) * percent) / 100
    setRangeProgress(id, progressRange, local)
  }

  try {
    await cutAudio(wavOptions, id, (percent) => {
      setStageProgress(0, extractionEnd, percent)
    })

    let recognitionWav = extractedWav

    if (denoiseMode === DENOISE_MODE.CUSTOM) {
      const controller = new AbortController()
      if (id) {
        setInstanceList(id, {
          kill: () => {
            controller.abort()
          }
        })
      }

      await denoiseWavFile(extractedWav, denoisedWav, undefined, {
        signal: controller.signal,
        onProgress: (progress) => {
          setStageProgress(extractionEnd, 30, progress.percent)
        }
      })
      recognitionWav = denoisedWav
    }

    await runWhisperCli(
      binary,
      buildArgs(options, recognitionWav),
      (progress) => {
        setStageProgress(recognitionStart, 100, progress)
      },
      id
    ).catch(async (err) => {
      // 中途停止时清理半成品输出文件（whisper 逐段写出 txt/srt 等）
      if (err instanceof Error && err.message.includes(SINGAL.SIGKILL))
        await rm(`${options.outputFileWithoutExt}.${options.outputExtension}`, { force: true })
      throw err
    })
  } finally {
    await rm(extractedWav, { force: true })
    await rm(denoisedWav, { force: true })
  }
}

ipcMain.handle(
  'whisper:audioRecognize',
  async (_, options: AudioRecognizeOptions, id?: number): Promise<void> => {
    await recognizeAudio(options, id)
  }
)

ipcMain.handle('whisper:startRecognize', (event, options: StartRecognizeOptions): Promise<void> => {
  const binary = getWhisperStreamBinaryPath(options.useGPU)
  const model = getWhisperModelPath(options.model)

  if (!existsSync(binary))
    return Promise.reject(new Error(`whisper-stream 二进制未找到：${binary}`))
  if (!existsSync(model)) return Promise.reject(new Error(`识别模型尚未下载：${model}`))
  if (streamProcess) return Promise.reject(new Error('已有进行中的实时识别'))

  return new Promise<void>((resolve, reject) => {
    const child = spawn(binary, buildStreamArgs(options), { windowsHide: true })

    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')

    child.stdout.on('data', (chunk: Buffer) => {
      const text = chunk.toString().replace(ANSI_RE, '')

      if (options.recognizeMode === WHSIPER_STREAM_MODE.CONTINUOUS) {
        if (!text.trim() || text.trim() === '[Start speaking]') return
        event.sender.send('whisper:recognizeText', text)
      } else if (options.recognizeMode === WHSIPER_STREAM_MODE.VAD) {
        const lines = text.split(REGEX.CRLF)
        lines.forEach((line) => {
          if (!line.trim() || line.startsWith('###')) return

          const content = line.replace(/^\[[^\]]*\]\s*/, '')
          if (!content || WHISPER_STREAM_BLOCK_WORD.includes(content)) return

          event.sender.send('whisper:recognizeText', content)
        })
      }
    })

    child.once('error', (err) => {
      streamProcess = null
      reject(err)
    })
    child.once('spawn', () => {
      streamProcess = child
      resolve()
    })
    child.once('close', () => {
      if (streamProcess === child) streamProcess = null
    })
  })
})

ipcMain.handle('whisper:stopRecognize', () => {
  streamProcess?.kill('SIGKILL')
  streamProcess = null
})
