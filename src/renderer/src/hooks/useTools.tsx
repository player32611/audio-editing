import { App, Button, Flex } from 'antd'
import { CloseOutlined } from '@ant-design/icons'
import { useCallback, useRef } from 'react'
import type {
  AudioFileExtension,
  AudioTag,
  DenoiseMode,
  Language,
  StartRecognizeOptions,
  VideoSubtitleOptions,
  WhisperModelType,
  WhisperModelOutputExtension
} from '../../../shared/type'
import { KEY } from '@renderer/utils'
import {
  AUDIO_FILE_EXTENSION,
  SINGAL,
  VIDEO_FILE_EXTENSION,
  WHISPER_MODEL_EXTENSION,
  WHISPER_MODEL_NAME
} from '../../../shared/constants'

interface useToolsData {
  getVoice: (params: GetVoiceParams) => Promise<void>
  cutAudio: (params: CutAudioParams) => Promise<void>
  setAudioTags: (params: SetAudioTagsParams) => Promise<void>
  speechRecognize: (params: SpeechRecognizeParams) => Promise<void>
  videoSubtitle: (params: VideoSubtitleOptions) => Promise<void>
  importModel: (params: ImportModelParams) => Promise<void>
  startRecognize: (params: StartRecognizeParams) => Promise<void>
  stopRecognize: () => Promise<void>
  saveContent: (params: SaveContentParams) => Promise<void>
}

interface CheckPathParams {
  inputFile?: string
  inputExtension?: string | string[]
  outputFile?: string
  coverFile?: string
}

interface GetVoiceParams {
  inputVideo: string
  outputAudio: string
  audioExtension: AudioFileExtension
  audioBitrate: string
  audioQuality: number
  startTime: number
  duration: number
}

interface CutAudioParams {
  inputAudio: string
  outputAudio: string
  audioExtension: AudioFileExtension
  audioBitrate: number
  audioFrequency: number
  audioQuality: number
  startTime: number
  duration: number
}

interface SetAudioTagsParams extends AudioTag {
  inputAudio: string
  outputAudio: string
  coverPath?: string
}

interface SpeechRecognizeParams {
  inputAudio: string
  outputFileWithoutExt: string
  outputExtension: WhisperModelOutputExtension
  language: Language
  model: WhisperModelType
  prompt: string
  translate: boolean
  CPUthreads: number
  useGPU: boolean
  denoiseMode: DenoiseMode
}

interface ImportModelParams {
  inputFile: string
  modelType: WhisperModelType
}

interface StartRecognizeParams extends StartRecognizeOptions {
  onRecognize?: (data: string) => void
}

interface SaveContentParams {
  outputFile: string
  content: string
}

export function useTools(): useToolsData {
  const unsubscribeRecognizeRef = useRef<(() => void) | null>(null)
  const { message, notification, modal } = App.useApp()

  const checkPath = useCallback(
    async (params: CheckPathParams): Promise<boolean> => {
      const openMessage = (msg: string): void => {
        message.open({
          key: KEY.MESSAGE,
          type: 'error',
          content: msg,
          duration: 3
        })
      }

      if (params.inputFile) {
        const isExistInput = await window.api.existsSync(params.inputFile)
        if (!isExistInput) {
          openMessage('输入文件不存在，请检查后重试')
          return false
        }

        const inputInfo = await window.api.parseFilePath(params.inputFile)
        if (params.inputExtension && Array.isArray(params.inputExtension)) {
          if (!params.inputExtension.includes(inputInfo.ext)) {
            openMessage('文件格式有误，请检查后重试')
            return false
          }
        } else if (params.inputExtension && typeof params.inputExtension === 'string') {
          if (inputInfo.ext !== params.inputExtension) {
            openMessage('文件格式有误，请检查后重试')
            return false
          }
        }
      }

      if (params.outputFile) {
        const isExistOutputFile = await window.api.existsSync(params.outputFile)
        if (isExistOutputFile) {
          openMessage('已存在同名文件，请修改后重试')
          return false
        }

        const outputInfo = await window.api.parseFilePath(params.outputFile)
        const isExistOutputPath = await window.api.existsSync(outputInfo.dir)
        if (!isExistOutputPath) {
          openMessage('输出文件夹不存在，请修改后重试')
          return false
        }
      }

      if (params.coverFile) {
        const isExistOuput = await window.api.existsSync(params.coverFile)
        if (!isExistOuput) {
          openMessage('封面图片不存在，请修改后重试')
          return false
        }
      }

      return true
    },
    [message]
  )

  const onBegin = useCallback(
    async (id: number) => {
      await window.work.set(id, { status: '处理中', progress: 0 })
      message.open({
        key: KEY.MESSAGE,
        type: 'success',
        content: '已开始处理',
        duration: 3
      })
    },
    [message]
  )

  const onSuccess = useCallback(
    async (id?: number | null, filename?: string | null) => {
      if (id) {
        const finishStatus = await window.database.selectStatus('已完成')
        await window.database.updateWorkHistory(id, { statusId: finishStatus })
        await window.work.complete(id)
      }

      notification.success({
        title: '任务完成',
        description: filename ? `您的 ${filename} 已处理完成，请查看` : '已处理完成，请查看',
        showProgress: true,
        duration: 3
      })
    },
    [notification]
  )

  const onError = useCallback(
    async (id: number | null, err: Error) => {
      console.log(err)
      if (id) {
        const failedId = await window.database.selectStatus('已中断')
        window.database.updateWorkHistory(id, { statusId: failedId })
        window.work.delete(id)
      }

      if (err?.message.includes(SINGAL.SIGKILL)) return

      message.open({
        key: KEY.MESSAGE,
        type: 'error',
        content: err?.message ? `发生错误: ${err.message}` : '发生未知错误，请重试',
        duration: 3
      })
    },
    [message]
  )

  const downloadModel = useCallback(
    async (model: WhisperModelType) => {
      const handleStop = (): void => {
        window.whisper.stopDownloadModel()
        message.destroy(KEY.LOADING)
      }

      const existModel = await window.whisper.checkModel(model)
      if (existModel) return true
      const ifDownload = await modal.confirm({
        title: '模型未下载',
        content: '当前选择模型暂未下载，是否先下载模型？',
        okText: '下载'
      })
      if (!ifDownload) return false

      message.open({
        key: KEY.LOADING,
        type: 'loading',
        content: (
          <Flex align="center">
            <div>正在下载模型 0.00%</div>
            <Button
              shape="circle"
              color="default"
              variant="link"
              icon={<CloseOutlined />}
              onClick={handleStop}
            ></Button>
          </Flex>
        ),
        duration: 0
      })
      const unsubscribe = window.whisper.onDownloadProgress((progress) => {
        message.open({
          key: KEY.LOADING,
          type: 'loading',
          content: (
            <Flex align="center">
              <div>正在下载模型 {(progress.percent * 100).toFixed(2)}%</div>
              <Button
                shape="circle"
                color="default"
                variant="link"
                icon={<CloseOutlined />}
                onClick={handleStop}
              ></Button>
            </Flex>
          ),
          duration: 0
        })
      })
      const res = await window.whisper
        .downloadModel(model)
        .then(() => {
          return true
        })
        .catch((err) => {
          onError(null, err)
          return false
        })
        .finally(() => {
          unsubscribe()
        })
      return res
    },
    [message, modal, onError]
  )

  const getVoice = useCallback(
    async (params: GetVoiceParams) => {
      const checked = await checkPath({
        inputFile: params.inputVideo,
        inputExtension: Object.values(VIDEO_FILE_EXTENSION),
        outputFile: params.outputAudio
      })
      if (!checked) throw new Error('路径有误')

      const outputInfo = await window.api.parseFilePath(params.outputAudio)
      const type = await window.database.selectType('音频提取')
      const workStatus = await window.database.selectStatus('处理中')
      const id = await window.database.insertWorkHistory({
        name: outputInfo.fullName,
        time: new Date().toISOString(),
        path: outputInfo.dir,
        typeId: type,
        statusId: workStatus
      })

      await onBegin(id)
      window.ffmpeg
        .getVoice(params, id)
        .then(() => {
          onSuccess(id, outputInfo.fullName)
        })
        .catch((err: Error) => {
          onError(id, err)
        })
    },
    [checkPath, onBegin, onSuccess, onError]
  )

  const cutAudio = useCallback(
    async (params: CutAudioParams) => {
      const checked = await checkPath({
        inputFile: params.inputAudio,
        inputExtension: Object.values(AUDIO_FILE_EXTENSION),
        outputFile: params.outputAudio
      })
      if (!checked) return

      const outputInfo = await window.api.parseFilePath(params.outputAudio)
      const type = await window.database.selectType('音频裁剪')
      const workStatus = await window.database.selectStatus('处理中')
      const id = await window.database.insertWorkHistory({
        name: outputInfo.fullName,
        time: new Date().toISOString(),
        path: outputInfo.dir,
        typeId: type,
        statusId: workStatus
      })

      await onBegin(id)
      window.ffmpeg
        .cutAudio(params, id)
        .then(() => {
          onSuccess(id, outputInfo.fullName)
        })
        .catch((err: Error) => {
          onError(id, err)
        })
    },
    [checkPath, onBegin, onSuccess, onError]
  )

  const setAudioTags = useCallback(
    async (params: SetAudioTagsParams) => {
      const checked = await checkPath({
        inputFile: params.inputAudio,
        inputExtension: Object.values(AUDIO_FILE_EXTENSION),
        outputFile: params.outputAudio,
        coverFile: params.coverPath
      })
      if (!checked) throw new Error('路径有误')

      const outputInfo = await window.api.parseFilePath(params.outputAudio)
      const type = await window.database.selectType('音频编辑')
      const workStatus = await window.database.selectStatus('处理中')
      const id = await window.database.insertWorkHistory({
        name: outputInfo.fullName,
        time: new Date().toISOString(),
        path: outputInfo.dir,
        typeId: type,
        statusId: workStatus
      })

      await onBegin(id)
      window.ffmpeg
        .setAudioTags(params, id)
        .then(() => {
          onSuccess(id, outputInfo.fullName)
        })
        .catch((err: Error) => {
          onError(id, err)
        })
    },
    [checkPath, onBegin, onSuccess, onError]
  )

  const speechRecognize = useCallback(
    async (params: SpeechRecognizeParams) => {
      let checked = await checkPath({
        inputFile: params.inputAudio,
        inputExtension: Object.values(AUDIO_FILE_EXTENSION),
        outputFile: `${params.outputFileWithoutExt}.${params.outputExtension}`
      })
      if (!checked) throw new Error('路径有误')

      checked = await downloadModel(params.model)
      if (!checked) throw new Error('模型未下载')

      const outputInfo = await window.api.parseFilePath(params.outputFileWithoutExt)
      const type = await window.database.selectType('语音识别')
      const workStatus = await window.database.selectStatus('处理中')
      const id = await window.database.insertWorkHistory({
        name: `${outputInfo.fullName}.${params.outputExtension}`,
        time: new Date().toISOString(),
        path: outputInfo.dir,
        typeId: type,
        statusId: workStatus
      })

      await onBegin(id)
      window.whisper
        .audioRecognize(params, id)
        .then(() => {
          onSuccess(id, outputInfo.fullName)
        })
        .catch((err: Error) => {
          onError(id, err)
        })
    },
    [checkPath, downloadModel, onBegin, onSuccess, onError]
  )

  const videoSubtitle = useCallback(
    async (params: VideoSubtitleOptions) => {
      let checked = await checkPath({
        inputFile: params.inputVideo,
        inputExtension: Object.values(VIDEO_FILE_EXTENSION),
        outputFile: params.outputVideo
      })
      if (!checked) throw new Error('路径有误')

      if (params.keepSubtitle && (await window.api.existsSync(params.outputSubtitle))) {
        message.open({
          key: KEY.MESSAGE,
          type: 'error',
          content: '已存在同名字幕文件，请修改输出文件名或关闭保留字幕文件',
          duration: 3
        })
        throw new Error('字幕文件已存在')
      }

      checked = await downloadModel(params.model)
      if (!checked) throw new Error('模型未下载')

      const outputInfo = await window.api.parseFilePath(params.outputVideo)
      const type = await window.database.selectType('视频字幕')
      const workStatus = await window.database.selectStatus('处理中')
      const id = await window.database.insertWorkHistory({
        name: outputInfo.fullName,
        time: new Date().toISOString(),
        path: outputInfo.dir,
        typeId: type,
        statusId: workStatus
      })

      await onBegin(id)
      window.videoSubtitle
        .process(params, id)
        .then(() => {
          onSuccess(id, outputInfo.fullName)
        })
        .catch((err: Error) => {
          onError(id, err)
        })
    },
    [checkPath, downloadModel, message, onBegin, onSuccess, onError]
  )

  const importModel = useCallback(
    async (params: ImportModelParams) => {
      const checked = await checkPath({
        inputFile: params.inputFile,
        inputExtension: WHISPER_MODEL_EXTENSION.BIN
      })
      if (!checked) throw new Error('路径有误')

      const modelDir = await window.whisper.getWhisperModelDir()
      const modelPath = await window.api.joinPath(
        modelDir,
        WHISPER_MODEL_NAME[params.modelType.toUpperCase()]
      )

      const isExisted = await window.whisper.checkModel(params.modelType)
      if (isExisted) {
        const isConfirm = await modal.confirm({
          title: '模型已存在',
          content: '当前选择模型已存在，是否替换？',
          okText: '替换'
        })
        if (!isConfirm) return
      }

      if (!(await window.api.existsSync(modelDir))) {
        await window.api.createDir(modelDir)
      }
      await window.api
        .copyFile(params.inputFile, modelPath)
        .then(() => {
          onSuccess()
        })
        .catch((err) => {
          onError(null, err)
        })
    },
    [modal, checkPath, onSuccess, onError]
  )

  const startRecognize = useCallback(
    async ({ onRecognize, ...options }: StartRecognizeParams) => {
      const checked = await downloadModel(options.model)
      if (!checked) throw new Error('模型未下载')

      if (onRecognize) unsubscribeRecognizeRef.current = window.whisper.onRecognize(onRecognize)

      await window.whisper.startRecognize(options).catch((err) => {
        onError(null, err)
      })
    },
    [downloadModel, onError]
  )

  const stopRecognize = useCallback(async () => {
    unsubscribeRecognizeRef.current?.()
    await window.whisper.stopRecognize().catch((err) => {
      onError(null, err)
    })
  }, [onError])

  const saveContent = useCallback(
    async (params: SaveContentParams) => {
      const checked = await checkPath({
        outputFile: params.outputFile
      })
      if (!checked) throw new Error('路径有误')

      const outputInfo = await window.api.parseFilePath(params.outputFile)
      const type = await window.database.selectType('实时识别')
      const workStatus = await window.database.selectStatus('处理中')
      const id = await window.database.insertWorkHistory({
        name: outputInfo.fullName,
        time: new Date().toISOString(),
        path: outputInfo.dir,
        typeId: type,
        statusId: workStatus
      })

      await onBegin(id)
      window.api
        .writeFile(params.outputFile, params.content, id)
        .then(() => {
          onSuccess(id, outputInfo.fullName)
        })
        .catch((err: Error) => {
          onError(id, err)
        })
    },
    [checkPath, onBegin, onSuccess, onError]
  )

  return {
    getVoice,
    cutAudio,
    setAudioTags,
    speechRecognize,
    videoSubtitle,
    importModel,
    startRecognize,
    stopRecognize,
    saveContent
  }
}
