import { readFile, writeFile } from 'node:fs/promises'

export interface PcmWavFile {
  sampleRate: number
  channels: number
  samples: Float32Array
}

const RIFF_HEADER = 'RIFF'
const WAVE_FORMAT = 'WAVE'
const PCM_FORMAT = 1

/**
 * 读取 PCM16 WAV 文件。
 *
 * 当前语音识别链路会先用 FFmpeg 转成 16 kHz 单声道 PCM16 WAV，所以这里只支持
 * PCM16，避免在算法模块中混入不必要的音频解码逻辑。双声道输入会被平均混成单声道。
 */
export async function readPcm16Wav(filePath: string): Promise<PcmWavFile> {
  const buffer = await readFile(filePath)

  if (buffer.length < 12) throw new Error('WAV 文件过短')
  if (buffer.toString('ascii', 0, 4) !== RIFF_HEADER) throw new Error('不是 RIFF 文件')
  if (buffer.toString('ascii', 8, 12) !== WAVE_FORMAT) throw new Error('不是 WAVE 文件')

  let channels = 0
  let sampleRate = 0
  let bitsPerSample = 0
  let dataStart = -1
  let dataSize = 0

  let offset = 12
  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString('ascii', offset, offset + 4)
    const chunkSize = buffer.readUInt32LE(offset + 4)
    const chunkStart = offset + 8
    const chunkEnd = Math.min(chunkStart + chunkSize, buffer.length)

    if (chunkId === 'fmt ') {
      if (chunkSize < 16) throw new Error('WAV fmt 块不完整')
      const audioFormat = buffer.readUInt16LE(chunkStart)
      channels = buffer.readUInt16LE(chunkStart + 2)
      sampleRate = buffer.readUInt32LE(chunkStart + 4)
      bitsPerSample = buffer.readUInt16LE(chunkStart + 14)

      if (audioFormat !== PCM_FORMAT) {
        throw new Error(`仅支持 PCM WAV，当前音频格式为 ${audioFormat}`)
      }
    } else if (chunkId === 'data') {
      dataStart = chunkStart
      dataSize = chunkEnd - chunkStart
    }

    // RIFF 块长度为奇数时，后面会补一个填充字节
    offset = chunkStart + chunkSize + (chunkSize % 2)
  }

  if (channels <= 0 || sampleRate <= 0) throw new Error('WAV fmt 块缺失或不合法')
  if (bitsPerSample !== 16) throw new Error(`仅支持 16-bit WAV，当前为 ${bitsPerSample}-bit`)
  if (dataStart < 0) throw new Error('WAV data 块缺失')

  const frameCount = Math.floor(dataSize / (channels * 2))
  const samples = new Float32Array(frameCount)

  for (let frame = 0; frame < frameCount; frame++) {
    let sum = 0
    for (let channel = 0; channel < channels; channel++) {
      const sampleOffset = dataStart + (frame * channels + channel) * 2
      sum += buffer.readInt16LE(sampleOffset) / 32768
    }
    samples[frame] = sum / channels
  }

  return { sampleRate, channels, samples }
}

/**
 * 写出单声道 PCM16 WAV。输出始终为单声道，采样点数量与输入一致。
 */
export async function writePcm16Wav(
  filePath: string,
  samples: Float32Array,
  sampleRate: number
): Promise<void> {
  const dataSize = samples.length * 2
  const buffer = Buffer.alloc(44 + dataSize)

  buffer.write(RIFF_HEADER, 0, 'ascii')
  buffer.writeUInt32LE(36 + dataSize, 4)
  buffer.write(WAVE_FORMAT, 8, 'ascii')

  buffer.write('fmt ', 12, 'ascii')
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(PCM_FORMAT, 20)
  buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(sampleRate, 24)
  buffer.writeUInt32LE(sampleRate * 2, 28)
  buffer.writeUInt16LE(2, 32)
  buffer.writeUInt16LE(16, 34)

  buffer.write('data', 36, 'ascii')
  buffer.writeUInt32LE(dataSize, 40)

  for (let i = 0; i < samples.length; i++) {
    const value = Math.max(-1, Math.min(1, samples[i]))
    const pcm = Math.max(-32768, Math.min(32767, Math.round(value * 32767)))
    buffer.writeInt16LE(pcm, 44 + i * 2)
  }

  await writeFile(filePath, buffer)
}
