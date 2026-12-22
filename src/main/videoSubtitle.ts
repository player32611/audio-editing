import { ipcMain } from 'electron'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { copyFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import type { VideoSubtitleOptions } from '../shared/type'
import { recognizeAudio } from './whisper'
import { muxSubtitle } from './ffmpeg'
import { setWorkList } from './work'

const RECOGNITION_PROGRESS_END = 80

/**
 * 视频字幕完整流水线：
 * 视频音轨提取 → 可选降噪 → Whisper 生成 SRT → 软封装到 MP4/MKV。
 *
 * 识别阶段占进度的 0–80%，封装阶段占 80–100%。字幕识别中间文件放在系统临时目录，
 * 成功后再把 SRT 复制到用户指定位置；失败时统一清理。
 */
export async function processVideoSubtitle(
  options: VideoSubtitleOptions,
  id?: number
): Promise<void> {
  const outputExt = extname(options.outputVideo).replace(/^\./, '').toLowerCase()
  if (outputExt !== 'mp4' && outputExt !== 'mkv') {
    throw new Error('字幕软封装仅支持 MP4 或 MKV 输出')
  }
  if (outputExt !== options.container) {
    throw new Error('输出文件扩展名与所选封装格式不一致')
  }

  const tempBase = join(tmpdir(), `video-subtitle-${randomUUID()}`)
  const tempSubtitle = `${tempBase}.srt`

  try {
    await recognizeAudio(
      {
        inputAudio: options.inputVideo,
        outputFileWithoutExt: tempBase,
        outputExtension: 'srt',
        language: options.language,
        model: options.model,
        prompt: options.prompt,
        translate: options.translate,
        CPUthreads: options.CPUthreads,
        useGPU: options.useGPU,
        denoiseMode: options.denoiseMode
      },
      id,
      { start: 0, end: RECOGNITION_PROGRESS_END }
    )

    if (!existsSync(tempSubtitle)) throw new Error('语音识别未生成字幕文件')

    await muxSubtitle(
      {
        inputVideo: options.inputVideo,
        inputSubtitle: tempSubtitle,
        outputVideo: options.outputVideo,
        container: options.container
      },
      id,
      (percent) => {
        if (id) {
          const progress =
            RECOGNITION_PROGRESS_END + ((100 - RECOGNITION_PROGRESS_END) * percent) / 100
          setWorkList(id, { progress })
        }
      }
    )

    if (options.keepSubtitle && options.outputSubtitle) {
      await copyFile(tempSubtitle, options.outputSubtitle)
    }

    if (id) setWorkList(id, { progress: 100 })
  } finally {
    await rm(tempSubtitle, { force: true })
  }
}

ipcMain.handle(
  'videoSubtitle:process',
  async (_, options: VideoSubtitleOptions, id?: number): Promise<void> => {
    await processVideoSubtitle(options, id)
  }
)
