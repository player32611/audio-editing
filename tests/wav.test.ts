import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { readPcm16Wav, writePcm16Wav } from '../src/main/audio/wav'

const tempDirs: string[] = []

const createTempDir = async (): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), 'audio-editing-wav-test-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('PCM16 WAV', () => {
  it('writes and reads the same mono samples', async () => {
    const dir = await createTempDir()
    const filePath = join(dir, 'roundtrip.wav')
    const input = new Float32Array([0, 0.25, -0.25, 0.99, -0.99, 0.5])

    await writePcm16Wav(filePath, input, 16000)
    const result = await readPcm16Wav(filePath)

    expect(result.sampleRate).toBe(16000)
    expect(result.channels).toBe(1)
    expect(result.samples.length).toBe(input.length)

    for (let i = 0; i < input.length; i++) {
      expect(result.samples[i]).toBeCloseTo(input[i], 3)
    }
  })

  it('preserves an empty signal', async () => {
    const dir = await createTempDir()
    const filePath = join(dir, 'empty.wav')

    await writePcm16Wav(filePath, new Float32Array(0), 8000)
    const result = await readPcm16Wav(filePath)

    expect(result.sampleRate).toBe(8000)
    expect(result.samples.length).toBe(0)
  })
})
