import { describe, expect, it } from 'vitest'
import { Fft } from '../src/main/audio/fft'

describe('Fft', () => {
  it('rejects non power-of-two sizes', () => {
    expect(() => new Fft(250)).toThrow('2 的幂')
  })

  it('round-trips a signal through forward and inverse FFT', () => {
    const size = 512
    const fft = new Fft(size)
    const real = new Float64Array(size)
    const imag = new Float64Array(size)

    for (let i = 0; i < size; i++) {
      real[i] =
        Math.sin((2 * Math.PI * 5 * i) / size) + 0.25 * Math.cos((2 * Math.PI * 11 * i) / size)
    }

    const expected = real.slice()
    fft.transform(real, imag)
    fft.transform(real, imag, true)

    for (let i = 0; i < size; i++) {
      expect(real[i]).toBeCloseTo(expected[i], 10)
      expect(imag[i]).toBeCloseTo(0, 10)
    }
  })

  it('maps a unit impulse to a flat spectrum', () => {
    const size = 64
    const fft = new Fft(size)
    const real = new Float64Array(size)
    const imag = new Float64Array(size)
    real[0] = 1

    fft.transform(real, imag)

    for (let i = 0; i < size; i++) {
      expect(real[i]).toBeCloseTo(1, 12)
      expect(imag[i]).toBeCloseTo(0, 12)
    }
  })
})
