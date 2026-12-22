import {
  Row,
  Col,
  Button,
  Typography,
  Divider,
  Form,
  Input,
  Flex,
  Spin,
  Radio,
  FloatButton,
  type FormProps,
  Switch,
  Space,
  Collapse,
  InputNumber
} from 'antd'
import { LeftOutlined, FolderOpenOutlined, ExclamationCircleOutlined } from '@ant-design/icons'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import {
  DENOISE_MODE,
  LANGUAGE,
  VIDEO_FILE_EXTENSION,
  VIDEO_SUBTITLE_CONTAINER,
  WHISPER_MODEL_TYPE
} from '../../../../shared/constants'
import { formatLanguage } from '@renderer/utils'
import { useTools } from '@renderer/hooks'
import type {
  DenoiseMode,
  Language,
  VideoSubtitleContainer,
  WhisperModelType
} from '../../../../shared/type'

interface FieldType {
  inputVideo: string
  outputPath: string
  outputName: string
  container: VideoSubtitleContainer
  keepSubtitle: boolean
  language: Language
  model: WhisperModelType
  prompt: string
  translate: boolean
  denoiseMode: DenoiseMode
  CPUthreads: number
  useGPU: boolean
}

const { Text } = Typography

export default function VideoSubtitle(): ReactNode {
  const [isLoading, setIsLoading] = useState<boolean>(true)
  const [isSelecting, setIsSelecting] = useState<boolean>(false)
  const [form] = Form.useForm<FieldType>()
  const navigate = useNavigate()
  const { videoSubtitle } = useTools()

  const onReset = useCallback(async () => {
    setIsLoading(true)
    form.resetFields()
    const outputPath = await window.path.get('output')
    form.setFieldValue('outputPath', outputPath)
    setIsLoading(false)
  }, [form])

  const onSelectInput = useCallback(async () => {
    if (isSelecting) return

    setIsSelecting(true)
    const defaultInput = form.getFieldValue('inputVideo') || (await window.path.get('input'))
    const inputPath = await window.api.selectFile({
      defaultPath: defaultInput,
      filters: [{ name: '视频', extensions: Object.values(VIDEO_FILE_EXTENSION) }]
    })
    setIsSelecting(false)
    if (!inputPath) return

    await onReset()
    setIsLoading(true)
    const inputName = await window.api.parseFilePath(inputPath)
    form.setFieldsValue({
      inputVideo: inputPath,
      outputName: inputName.name
    })
    setIsLoading(false)
  }, [isSelecting, form, onReset])

  const onSelectOutput = useCallback(async () => {
    if (isSelecting) return

    setIsSelecting(true)
    const outputPath = await window.api.selectFolder({
      defaultPath: form.getFieldValue('outputPath') || undefined
    })
    if (outputPath) form.setFieldValue('outputPath', outputPath)
    setIsSelecting(false)
  }, [isSelecting, form])

  const onFinish: FormProps<FieldType>['onFinish'] = useCallback(
    async ({
      inputVideo,
      outputPath,
      outputName,
      container,
      keepSubtitle,
      language,
      model,
      prompt,
      translate,
      denoiseMode,
      CPUthreads,
      useGPU
    }) => {
      const outputVideo = `${outputPath}\\${outputName}.${container}`
      const outputSubtitle = `${outputPath}\\${outputName}.srt`

      setIsLoading(true)
      await videoSubtitle({
        inputVideo,
        outputVideo,
        outputSubtitle,
        container,
        keepSubtitle,
        language,
        model,
        prompt,
        translate,
        denoiseMode,
        CPUthreads,
        useGPU
      })
        .then(() => {
          navigate('/workspace')
        })
        .finally(() => {
          setIsLoading(false)
        })
    },
    [navigate, videoSubtitle]
  )

  useEffect(() => {
    window.path.get('output').then((res) => {
      form.setFieldValue('outputPath', res)
      setIsLoading(false)
    })
  }, [form])

  return (
    <>
      <Row align="middle">
        <Col span={8}>
          <Button
            color="default"
            variant="text"
            icon={<LeftOutlined />}
            onClick={() => navigate('/workspace')}
          >
            返回
          </Button>
        </Col>

        <Col span={8} style={{ display: 'flex', justifyContent: 'center' }}>
          <Text strong>视频字幕</Text>
        </Col>
      </Row>

      <Divider />

      <Form
        name="videoSubtitle"
        form={form}
        labelCol={{ span: 4 }}
        wrapperCol={{ span: 16 }}
        onFinish={onFinish}
      >
        <Form.Item<FieldType> label="输入视频" required>
          <Space.Compact style={{ width: '100%' }}>
            <Form.Item<FieldType>
              name="inputVideo"
              rules={[{ required: true, message: '请选择输入视频' }]}
              style={{ width: '100%', marginBottom: 0 }}
            >
              <Input />
            </Form.Item>
            <Button icon={<FolderOpenOutlined />} onClick={onSelectInput}></Button>
          </Space.Compact>
        </Form.Item>

        <Form.Item<FieldType> label="输出路径" required>
          <Space.Compact style={{ width: '100%' }}>
            <Form.Item
              name="outputPath"
              rules={[{ required: true, message: '请选择输出目录' }]}
              style={{ width: '100%', marginBottom: 0 }}
            >
              <Input />
            </Form.Item>
            <Button icon={<FolderOpenOutlined />} onClick={onSelectOutput}></Button>
          </Space.Compact>
        </Form.Item>

        <Form.Item<FieldType>
          name="outputName"
          label="输出文件名"
          rules={[
            {
              pattern: /^[^\\/:*?"<>|]+$/,
              message: '文件名不能包含 \\ / : * ? " < > | 等特殊字符'
            },
            { required: true, message: '请设置输出文件名' }
          ]}
        >
          <Input />
        </Form.Item>

        <Form.Item<FieldType>
          name="container"
          label="封装格式"
          initialValue={VIDEO_SUBTITLE_CONTAINER.MP4}
          tooltip="只添加字幕轨，不重新编码视频和音频"
        >
          <Radio.Group>
            <Radio.Button value={VIDEO_SUBTITLE_CONTAINER.MP4}>MP4</Radio.Button>
            <Radio.Button value={VIDEO_SUBTITLE_CONTAINER.MKV}>MKV</Radio.Button>
          </Radio.Group>
        </Form.Item>

        <Form.Item<FieldType>
          name="keepSubtitle"
          label="保留字幕文件"
          initialValue={true}
          tooltip="除封装到视频外，同时保存一份可编辑的 SRT 字幕文件"
        >
          <Switch />
        </Form.Item>

        <Form.Item<FieldType> name="language" label="语言" initialValue="auto">
          <Radio.Group>
            {Object.values(LANGUAGE).map((val) => (
              <Radio.Button value={val} key={val}>
                {formatLanguage(val)}
              </Radio.Button>
            ))}
          </Radio.Group>
        </Form.Item>

        <Form.Item<FieldType>
          name="model"
          label="识别模型"
          initialValue="turbo"
          tooltip="越大的模型识别精度更高，但识别时间更长，内存更大"
        >
          <Radio.Group>
            {Object.values(WHISPER_MODEL_TYPE).map((val) => (
              <Radio.Button value={val} key={val}>
                {val}
              </Radio.Button>
            ))}
          </Radio.Group>
        </Form.Item>

        <Form.Item<FieldType>
          name="prompt"
          label="提示词"
          tooltip="提供初始文本提示，更容易识别准确"
        >
          <Input />
        </Form.Item>

        <Form.Item<FieldType> name="translate" label="翻译为英文" initialValue={false}>
          <Switch />
        </Form.Item>

        <Form.Item<FieldType>
          name="denoiseMode"
          label="语音增强"
          initialValue={DENOISE_MODE.OFF}
          tooltip="在识别前对音频降噪；自研谱减为课程实验功能，可能不适合所有录音"
        >
          <Radio.Group>
            <Radio.Button value={DENOISE_MODE.OFF}>关闭</Radio.Button>
            <Radio.Button value={DENOISE_MODE.FFMPEG}>FFmpeg 降噪</Radio.Button>
            <Radio.Button value={DENOISE_MODE.CUSTOM}>自研降噪（实验）</Radio.Button>
          </Radio.Group>
        </Form.Item>

        <Form.Item label="高级设置">
          <Collapse
            size="small"
            items={[
              {
                children: (
                  <>
                    <Form.Item<FieldType> name="useGPU" label="启用 GPU" initialValue={true}>
                      <Switch />
                    </Form.Item>

                    <Form.Item<FieldType>
                      name="CPUthreads"
                      label="CPU 使用线程数"
                      initialValue={4}
                      required
                    >
                      <InputNumber min={1} max={16} />
                    </Form.Item>
                  </>
                )
              }
            ]}
          />
        </Form.Item>

        <Form.Item wrapperCol={{ span: 24 }}>
          <Flex justify="center" align="center" gap={10}>
            <Button htmlType="button" onClick={onReset}>
              重置
            </Button>
            <Button type="primary" htmlType="submit">
              生成字幕
            </Button>
          </Flex>
        </Form.Item>
      </Form>

      <FloatButton
        icon={<ExclamationCircleOutlined />}
        tooltip={{
          title: '软字幕可在播放器中开关，视频和音频不会被重新编码',
          placement: 'left'
        }}
      />

      <Spin spinning={isLoading} fullscreen />
    </>
  )
}
