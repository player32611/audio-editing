import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import Ffmpeg from 'fluent-ffmpeg'
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg'
import ffprobeInstaller from '@ffprobe-installer/ffprobe'

vi.mock('electron', () => ({
  app: {
    getPath: () => process.env.TEST_USER_DATA ?? process.cwd(),
    getAppPath: () => process.cwd(),
    isPackaged: false
  },
  ipcMain: {
    handle: vi.fn()
  },
  shell: {},
  dialog: {}
}))

vi.mock('../src/main/work', () => ({
  setInstanceList: vi.fn(),
  setWorkList: vi.fn()
}))

import { processVideoSubtitle } from '../src/main/videoSubtitle'
import type { VideoSubtitleOptions } from '../src/shared/type'

const MODEL_PATH =
  process.env.WHISPER_MODEL_PATH ??
  join(process.env.APPDATA ?? '', 'audio-editing', 'models', 'whisper', 'ggml-base.bin')
const AUDIO_PATH =
  process.env.EVAL_AUDIO_PATH ??
  resolve(process.cwd(), '..', 'eval-data', 'clean-pcm16', '3633749473030786535.wav')
const enabled =
  process.env.RUN_VIDEO_INTEGRATION === '1' && existsSync(MODEL_PATH) && existsSync(AUDIO_PATH)

let workDir = ''

describe.skipIf(!enabled)('video subtitle pipeline (integration)', () => {
  beforeAll(async () => {
    process.env.WHISPER_MODEL_DIR = dirname(MODEL_PATH)
    Ffmpeg.setFfmpegPath(ffmpegInstaller.path)
    Ffmpeg.setFfprobePath(ffprobeInstaller.path)
    workDir = await mkdtemp(join(tmpdir(), 'audio-editing-video-integration-'))

    execFileSync(ffmpegInstaller.path, [
      '-y',
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=c=0x1f2937:s=640x360:r=25',
      '-i',
      AUDIO_PATH,
      '-shortest',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      join(workDir, 'input.mp4')
    ])
  })

  afterAll(async () => {
    if (workDir) await rm(workDir, { recursive: true, force: true })
  })

  const createOptions = (
    outputVideo: string,
    outputSubtitle: string,
    container: 'mp4' | 'mkv',
    denoiseMode: VideoSubtitleOptions['denoiseMode']
  ): VideoSubtitleOptions => ({
    inputVideo: join(workDir, 'input.mp4'),
    outputVideo,
    outputSubtitle,
    container,
    keepSubtitle: true,
    language: 'zh',
    model: 'base',
    prompt: '',
    translate: false,
    CPUthreads: 4,
    useGPU: false,
    denoiseMode
  })

  const getStreams = (filePath: string): string[] =>
    execFileSync(
      ffprobeInstaller.path,
      ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name', '-of', 'csv=p=0', filePath],
      { encoding: 'utf8' }
    )
      .trim()
      .split(/\r?\n/)

  it('generates a custom-denoised result and muxes MP4', async () => {
    const outputVideo = join(workDir, 'result.mp4')
    const outputSubtitle = join(workDir, 'result.srt')

    await processVideoSubtitle(createOptions(outputVideo, outputSubtitle, 'mp4', 'custom'))

    expect((await stat(outputVideo)).size).toBeGreaterThan(0)
    expect((await stat(outputSubtitle)).size).toBeGreaterThan(0)
    expect(await readFile(outputSubtitle, 'utf8')).toContain('-->')
    expect(getStreams(outputVideo)).toEqual(
      expect.arrayContaining(['h264,video', 'aac,audio', 'mov_text,subtitle'])
    )
  }, 120_000)

  it('muxes MP4 with the FFmpeg denoise baseline', async () => {
    const outputVideo = join(workDir, 'ffmpeg.mp4')
    const outputSubtitle = join(workDir, 'ffmpeg.srt')

    await processVideoSubtitle(createOptions(outputVideo, outputSubtitle, 'mp4', 'ffmpeg'))

    expect((await stat(outputVideo)).size).toBeGreaterThan(0)
    expect(getStreams(outputVideo)).toEqual(
      expect.arrayContaining(['h264,video', 'aac,audio', 'mov_text,subtitle'])
    )
  }, 120_000)

  it('muxes MKV without re-encoding the video/audio streams', async () => {
    const outputVideo = join(workDir, 'result.mkv')
    const outputSubtitle = join(workDir, 'result.srt')

    await processVideoSubtitle(createOptions(outputVideo, outputSubtitle, 'mkv', 'off'))

    expect((await stat(outputVideo)).size).toBeGreaterThan(0)
    expect(getStreams(outputVideo)).toEqual(
      expect.arrayContaining(['h264,video', 'aac,audio', 'subrip,subtitle'])
    )
  }, 120_000)
})
