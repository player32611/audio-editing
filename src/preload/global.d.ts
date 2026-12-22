import type { ElectronAPI } from '@electron-toolkit/preload'
import type {
  Theme,
  Path,
  Database,
  StatusTable,
  WorkHistoryUnion,
  WorkHistoryInsert,
  WorkType,
  WorkStatus,
  WorkHistoryTable,
  CutAudioOptions,
  FileInfo,
  SetAduioTagOptions,
  WhisperDownloadProgress,
  AudioRecognizeOptions,
  WhisperModelType,
  WorkListItem,
  StartRecognizeOptions,
  GPUInfo,
  GetVoiceOptions,
  VideoSubtitleOptions
} from '../shared/type'
import type { OpenDialogOptions } from 'electron'
import type { FfprobeData, FfprobeStream } from 'fluent-ffmpeg'

export {}

declare global {
  interface Window {
    electron: ElectronAPI
    api: {
      selectFile: (options: OpenDialogOptions) => Promise<string>
      selectFolder: (options: OpenDialogOptions) => Promise<string>
      openFolder: (path: string) => Promise<string>
      showItemInFolder: (path: string) => Promise<boolean>
      existsSync: (path: string) => Promise<boolean>
      parseFilePath: (filePath: string) => Promise<FileInfo>
      readFile: (filePath: string) => Promise<Uint8Array<ArrayBuffer>>
      loadImage: (filePath: string) => Promise<{ dataUrl: string }>
      deleteFile: (filePath: string) => Promise<void>
      joinPath: (...path: string[]) => Promise<string>
      openExternal: (url: string) => Promise<void>
      copyFile: (source: string, target: string) => Promise<void>
      writeFile: (filePath: string, content: string, id?: number) => Promise<void>
      getGPUInfo: (infoType: 'basic' | 'complete') => Promise<GPUInfo>
      createDir: (path: string) => Promise<void>
    }
    theme: {
      set: (theme: Theme) => Promise<Theme>
      get: () => Promise<Theme>
      isDark: () => Promise<boolean>
      onChanged: (callback: (isDark: boolean) => void) => () => void
    }
    path: {
      set: (type: Path, path: string) => Promise<string>
      get: (type: Path) => Promise<string>
      getAppData: () => Promise<string>
      getUserData: () => Promise<string>
    }
    ffmpeg: {
      getVoice: (options: GetVoiceOptions, id?: number) => Promise<void>
      cutAudio: (options: CutAudioOptions, id?: number) => Promise<void>
      getMediaData: (path: string) => Promise<FfprobeData>
      getAudioStream: (path: string) => Promise<FfprobeStream>
      getAudioCover: (path: string) => Promise<Uint8Array<ArrayBuffer>>
      setAudioTags: (options: SetAduioTagOptions, id?: number) => Promise<void>
    }
    whisper: {
      getWhisperModelDir: () => Promise<string>
      getDownloadModelList: () => Promise<WhisperModelType[]>
      audioRecognize: (options: AudioRecognizeOptions, id?: number) => Promise<void>
      checkModel: (model: WhisperModelType) => Promise<boolean>
      downloadModel: (model: WhisperModelType) => Promise<string>
      stopDownloadModel: () => Promise<void>
      onDownloadProgress: (callback: (progress: WhisperDownloadProgress) => void) => () => void
      onRecognize: (callback: (text: string) => void) => () => void
      startRecognize: (options: StartRecognizeOptions) => Promise<void>
      stopRecognize: () => Promise<void>
    }
    videoSubtitle: {
      process: (options: VideoSubtitleOptions, id?: number) => Promise<void>
    }
    database: {
      selectAll: (database: Database) => Promise<StatusTable[]>
      selectStatus: (name: WorkStatus) => Promise<number>
      selectType: (name: WorkType) => Promise<number>
      selectWorkHistoryByTime: (startTime: Date, endTime: Date) => Promise<WorkHistoryTable[]>
      selectWorkHistoryUnion: () => Promise<WorkHistoryUnion[]>
      insertWorkHistory: (data: WorkHistoryInsert) => Promise<number>
      updateWorkHistory: (id: number, data: Partial<Omit<WorkHistoryTable, 'id'>>) => Promise<void>
      deleteAll: (database: Database) => Promise<void>
      deleteById: (database: Database, id: number) => Promise<void>
      deleteBatchByIds: (database: Database, ids: number[]) => Promise<void>
    }
    work: {
      set: (id: number, data: WorkListItem) => Promise<void>
      get: (id: number) => Promise<WorkStatus>
      getAll: () => Promise<Map<number, WorkListItem>>
      complete: (id: number) => Promise<void>
      delete: (id: number) => Promise<void>
      deleteBatch: (ids: number[]) => Promise<void>
      onChanged: (callback: (worklist: Map<number, WorkListItem>) => void) => () => void
    }
  }
}
