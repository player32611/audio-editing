import {
  AUDIO_FILE_EXTENSION,
  IMAGE_FILE_EXTENSION,
  LANGUAGE,
  VIDEO_FILE_EXTENSION,
  WHISPER_MODEL_TYPE,
  WHISPER_MODEL_OUTPUT_EXTENSION,
  AUDIO_CODEC,
  WHSIPER_STREAM_MODE,
  DENOISE_MODE,
  VIDEO_SUBTITLE_CONTAINER
} from './constants'

export type Theme = 'dark' | 'light' | 'system'

export type Path = 'output' | 'input' | 'cover'

export type AudioFileExtension = (typeof AUDIO_FILE_EXTENSION)[keyof typeof AUDIO_FILE_EXTENSION]

export type AudioCodec = (typeof AUDIO_CODEC)[keyof typeof AUDIO_CODEC]

export type VideoFileExtension = (typeof VIDEO_FILE_EXTENSION)[keyof typeof VIDEO_FILE_EXTENSION]

export type ImageFileExtension = (typeof IMAGE_FILE_EXTENSION)[keyof typeof IMAGE_FILE_EXTENSION]

export type Language = (typeof LANGUAGE)[keyof typeof LANGUAGE]

export type WhisperModelType = (typeof WHISPER_MODEL_TYPE)[keyof typeof WHISPER_MODEL_TYPE]

export type WhisperModelOutputExtension =
  (typeof WHISPER_MODEL_OUTPUT_EXTENSION)[keyof typeof WHISPER_MODEL_OUTPUT_EXTENSION]

export type WhisperStreamMode = (typeof WHSIPER_STREAM_MODE)[keyof typeof WHSIPER_STREAM_MODE]

export type DenoiseMode = (typeof DENOISE_MODE)[keyof typeof DENOISE_MODE]

export type VideoSubtitleContainer =
  (typeof VIDEO_SUBTITLE_CONTAINER)[keyof typeof VIDEO_SUBTITLE_CONTAINER]

export type Database = 'status' | 'type' | 'work_history'

export type WorkStatus = '待处理' | '处理中' | '已完成' | '已中断'

export type WorkType = '音频编辑' | '音频提取' | '音频裁剪' | '语音识别' | '实时识别' | '视频字幕'

export interface GPUDeviceInfo {
  active: boolean
  deviceId: number
  deviceString: string
  driverVendor: string
  driverVersion: string
  gpuPreference: number
  revision: number
  subSysId: number
  vendorId: number
}

export interface GPUInfo {
  gpuDevice: GPUDeviceInfo[]
  auxAttributes: unknown
}

export interface FileInfo {
  name: string
  ext: string
  fullName: string
  dir: string
}

export interface AudioTag {
  title?: string
  artist?: string
  album_artist?: string
  album?: string
  composer?: string
  genre?: string
  date?: string
  track?: string
  disc?: string
}

export interface WorkListItem {
  status?: WorkStatus
  progress?: number
}

export interface StatusTable {
  id: number
  name: string
}

export interface TypeTable {
  id: number
  name: string
}

export interface WorkHistoryTable {
  id: number
  typeId: number
  name: string
  time: string
  statusId: number
  path: string
}

export interface WorkHistoryUnion extends WorkHistoryTable {
  typeName: WorkType
  statusName: WorkStatus
}

export interface WorkHistoryInsert extends WorkHistoryTable {
  id?: number
  time?: string
}

export interface GetVoiceOptions {
  inputVideo: string
  outputAudio: string
  audioExtension: AudioFileExtension
  audioBitrate: string
  audioQuality: number
  startTime: number
  duration: number
}

export interface CutAudioOptions {
  inputAudio: string
  outputAudio: string
  audioExtension?: AudioFileExtension
  audioCodec?: AudioCodec
  audioChannels?: number
  audioBitrate?: number
  audioFrequency?: number
  audioQuality?: number
  audioFilters?: string[]
  startTime?: number
  duration?: number
}

export interface SetAduioTagOptions extends AudioTag {
  inputAudio: string
  outputAudio: string
  coverPath?: string
}

export interface AudioRecognizeOptions {
  inputAudio: string
  outputFileWithoutExt: string
  outputExtension: WhisperModelOutputExtension
  language: Language
  model: WhisperModelType
  prompt: string
  translate: boolean
  CPUthreads: number
  useGPU: boolean
  denoiseMode?: DenoiseMode
}

export interface VideoSubtitleOptions {
  inputVideo: string
  outputVideo: string
  outputSubtitle: string
  container: VideoSubtitleContainer
  keepSubtitle: boolean
  language: Language
  model: WhisperModelType
  prompt: string
  translate: boolean
  CPUthreads: number
  useGPU: boolean
  denoiseMode: DenoiseMode
}

export interface WhisperDownloadProgress {
  model: WhisperModelType
  loaded: number
  total: number
  percent: number
}

export interface StartRecognizeOptions {
  model: WhisperModelType
  language: Language
  recognizeMode: WhisperStreamMode
  CPUthreads: number
  useGPU: boolean
}
