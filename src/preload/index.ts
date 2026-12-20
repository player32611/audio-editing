import { contextBridge, ipcRenderer, OpenDialogOptions } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import type {
  CutAudioOptions,
  Database,
  GetVoiceOptions,
  Path,
  SetAduioTagOptions,
  StartRecognizeOptions,
  Theme,
  WhisperDownloadProgress,
  WhisperModelType,
  AudioRecognizeOptions,
  VideoSubtitleOptions,
  WorkHistoryInsert,
  WorkHistoryTable,
  WorkListItem,
  WorkStatus,
  WorkType
} from '../shared/type'

// Custom APIs for renderer
const api = {
  selectFile: (options: OpenDialogOptions) => ipcRenderer.invoke('api:selectFile', options),
  selectFolder: (options: OpenDialogOptions) => ipcRenderer.invoke('api:selectFolder', options),
  openFolder: (path: string) => ipcRenderer.invoke('api:openFolder', path),
  showItemInFolder: (path: string) => ipcRenderer.invoke('api:showItemInFolder', path),
  existsSync: (path: string) => ipcRenderer.invoke('api:existsSync', path),
  parseFilePath: (filePath: string) => ipcRenderer.invoke('api:parseFilePath', filePath),
  readFile: (filePath: string) => ipcRenderer.invoke('api:readFile', filePath),
  loadImage: (filePath: string) => ipcRenderer.invoke('api:loadImage', filePath),
  deleteFile: (filePath: string) => ipcRenderer.invoke('api:deleteFile', filePath),
  joinPath: (...path: string[]) => ipcRenderer.invoke('api:joinPath', ...path),
  openExternal: (url: string) => ipcRenderer.invoke('api:openExternal', url),
  copyFile: (source: string, target: string) => ipcRenderer.invoke('api:copyFile', source, target),
  writeFile: (filePath: string, content: string, id?: number) =>
    ipcRenderer.invoke('api:writeFile', filePath, content, id),
  getGPUInfo: (infoType: 'basic' | 'complete') => ipcRenderer.invoke('api:getGPUInfo', infoType),
  createDir: (path: string) => ipcRenderer.invoke('api:createDir', path)
}

const theme = {
  set: (theme: Theme) => ipcRenderer.invoke('theme:set', theme),
  get: () => ipcRenderer.invoke('theme:get'),
  isDark: () => ipcRenderer.invoke('theme:isDark'),
  onChanged: (callback: (isDark: boolean) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, isDark: boolean): void => callback(isDark)

    ipcRenderer.on('theme:changed', listener)

    return () => ipcRenderer.removeListener('theme:changed', listener)
  }
}

const path = {
  set: (type: Path, path: string) => ipcRenderer.invoke('path:set', type, path),
  get: (type: Path) => ipcRenderer.invoke('path:get', type),
  getAppData: () => ipcRenderer.invoke('path:getAppData'),
  getUserData: () => ipcRenderer.invoke('path:getUserData')
}

const ffmpeg = {
  getVoice: (options: GetVoiceOptions, id?: number) =>
    ipcRenderer.invoke('ffmpeg:getVoice', options, id),
  cutAudio: (options: CutAudioOptions, id?: number) =>
    ipcRenderer.invoke('ffmpeg:cutAudio', options, id),
  getMediaData: (path: string) => ipcRenderer.invoke('ffmpeg:getMediaData', path),
  getAudioStream: (path: string) => ipcRenderer.invoke('ffmpeg:getAudioStream', path),
  getAudioCover: (path: string) => ipcRenderer.invoke('ffmpeg:getAudioCover', path),
  setAudioTags: (options: SetAduioTagOptions, id?: number) =>
    ipcRenderer.invoke('ffmpeg:setAudioTags', options, id)
}

const whisper = {
  getWhisperModelDir: () => ipcRenderer.invoke('whisper:getWhisperModelDir'),
  getDownloadModelList: () => ipcRenderer.invoke('whisper:getDownloadModelList'),
  audioRecognize: (options: AudioRecognizeOptions, id?: number) =>
    ipcRenderer.invoke('whisper:audioRecognize', options, id),
  checkModel: (model: WhisperModelType) => ipcRenderer.invoke('whisper:checkModel', model),
  downloadModel: (model: WhisperModelType) => ipcRenderer.invoke('whisper:downloadModel', model),
  stopDownloadModel: () => ipcRenderer.invoke('whisper:stopDownloadModel'),
  onDownloadProgress: (callback: (progress: WhisperDownloadProgress) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, progress: WhisperDownloadProgress): void =>
      callback(progress)

    ipcRenderer.on('whisper:downloadProgress', listener)

    return () => ipcRenderer.removeListener('whisper:downloadProgress', listener)
  },
  onRecognize: (callback: (text: string) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, text: string): void => callback(text)
    ipcRenderer.on('whisper:recognizeText', listener)
    return () => ipcRenderer.removeListener('whisper:recognizeText', listener)
  },
  startRecognize: (options: StartRecognizeOptions) =>
    ipcRenderer.invoke('whisper:startRecognize', options),
  stopRecognize: () => ipcRenderer.invoke('whisper:stopRecognize')
}

const videoSubtitle = {
  process: (options: VideoSubtitleOptions, id?: number) =>
    ipcRenderer.invoke('videoSubtitle:process', options, id)
}

const database = {
  selectAll: (database: Database) => ipcRenderer.invoke('database:selectAll', database),
  selectStatus: (name: WorkStatus) => ipcRenderer.invoke('database:selectStatus', name),
  selectType: (name: WorkType) => ipcRenderer.invoke('database:selectType', name),
  selectWorkHistoryByTime: (startTime: Date, endTime: Date) =>
    ipcRenderer.invoke('database:selectWorkHistoryByTime', startTime, endTime),
  selectWorkHistoryUnion: () => ipcRenderer.invoke('database:selectWorkHistoryUnion'),
  insertWorkHistory: (data: WorkHistoryInsert) =>
    ipcRenderer.invoke('database:insertWorkHistory', data),
  updateWorkHistory: (id: number, data: Partial<Omit<WorkHistoryTable, 'id'>>) =>
    ipcRenderer.invoke('database:updateWorkHistory', id, data),
  deleteAll: (database: Database) => ipcRenderer.invoke('database:deleteAll', database),
  deleteById: (database: Database, id: number) =>
    ipcRenderer.invoke('database:deleteById', database, id),
  deleteBatchByIds: (database: Database, ids: number[]) =>
    ipcRenderer.invoke('database:deleteBatchByIds', database, ids)
}

const work = {
  set: (id: number, data: WorkListItem) => ipcRenderer.invoke('work:set', id, data),
  get: (id: number) => ipcRenderer.invoke('work:get', id),
  getAll: () => ipcRenderer.invoke('work:getAll'),
  complete: (id: number) => ipcRenderer.invoke('work:complete', id),
  delete: (id: number) => ipcRenderer.invoke('work:delete', id),
  deleteBatch: (ids: number[]) => ipcRenderer.invoke('work:deleteBatch', ids),
  onChanged: (callback: (worklist: Map<number, WorkListItem>) => void) => {
    const listener = (_, worklist: Map<number, WorkListItem>): void => {
      callback(worklist)
    }

    ipcRenderer.on('work:changed', listener)

    return () => ipcRenderer.removeListener('work:changed', listener)
  }
}

// 使用 `contextBridge` API 将 Electron API 暴露
// 只有在启用上下文隔离时才渲染，否则
// 只添加到 DOM 全局
if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', api)
    contextBridge.exposeInMainWorld('theme', theme)
    contextBridge.exposeInMainWorld('path', path)
    contextBridge.exposeInMainWorld('ffmpeg', ffmpeg)
    contextBridge.exposeInMainWorld('whisper', whisper)
    contextBridge.exposeInMainWorld('videoSubtitle', videoSubtitle)
    contextBridge.exposeInMainWorld('database', database)
    contextBridge.exposeInMainWorld('work', work)
  } catch (error) {
    console.error(error)
  }
} else {
  window.electron = electronAPI
  window.api = api
  window.theme = theme
  window.path = path
  window.ffmpeg = ffmpeg
  window.whisper = whisper
  window.videoSubtitle = videoSubtitle
  window.database = database
  window.work = work
}
