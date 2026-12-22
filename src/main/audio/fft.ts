/**
 * 固定长度基 2 FFT。
 *
 * 降噪算法需要对每一帧重复做同一长度的 FFT，因此提前缓存位反转索引与旋转因子。
 * 该类只接受 2 的幂长度，正逆变换使用同一套旋转因子，逆变换额外除以 N。
 */
export class Fft {
  readonly size: number
  private readonly bitReverse: Uint32Array
  private readonly cosTable: Float64Array
  private readonly sinTable: Float64Array

  constructor(size: number) {
    if (!Number.isInteger(size) || size < 2 || (size & (size - 1)) !== 0) {
      throw new Error(`FFT 长度必须是大于等于 2 的 2 的幂：${size}`)
    }

    this.size = size
    this.bitReverse = new Uint32Array(size)
    this.cosTable = new Float64Array(size / 2)
    this.sinTable = new Float64Array(size / 2)

    const bits = Math.log2(size)
    for (let i = 0; i < size; i++) {
      let value = i
      let reversed = 0
      for (let bit = 0; bit < bits; bit++) {
        reversed = (reversed << 1) | (value & 1)
        value >>= 1
      }
      this.bitReverse[i] = reversed
    }

    for (let i = 0; i < size / 2; i++) {
      const angle = (2 * Math.PI * i) / size
      this.cosTable[i] = Math.cos(angle)
      this.sinTable[i] = Math.sin(angle)
    }
  }

  transform(real: Float64Array, imag: Float64Array, inverse = false): void {
    const n = this.size
    if (real.length !== n || imag.length !== n) {
      throw new Error(`FFT 输入长度不匹配，期望 ${n}，实际 ${real.length}/${imag.length}`)
    }

    for (let i = 0; i < n; i++) {
      const j = this.bitReverse[i]
      if (j > i) {
        const realTmp = real[i]
        real[i] = real[j]
        real[j] = realTmp

        const imagTmp = imag[i]
        imag[i] = imag[j]
        imag[j] = imagTmp
      }
    }

    for (let length = 2; length <= n; length <<= 1) {
      const half = length >> 1
      const step = n / length

      for (let start = 0; start < n; start += length) {
        for (let offset = 0; offset < half; offset++) {
          const twiddleIndex = offset * step
          const twiddleReal = this.cosTable[twiddleIndex]
          const twiddleImag = inverse ? this.sinTable[twiddleIndex] : -this.sinTable[twiddleIndex]

          const evenIndex = start + offset
          const oddIndex = evenIndex + half

          const oddReal = real[oddIndex] * twiddleReal - imag[oddIndex] * twiddleImag
          const oddImag = real[oddIndex] * twiddleImag + imag[oddIndex] * twiddleReal

          const evenReal = real[evenIndex]
          const evenImag = imag[evenIndex]

          real[evenIndex] = evenReal + oddReal
          imag[evenIndex] = evenImag + oddImag
          real[oddIndex] = evenReal - oddReal
          imag[oddIndex] = evenImag - oddImag
        }
      }
    }

    if (inverse) {
      for (let i = 0; i < n; i++) {
        real[i] /= n
        imag[i] /= n
      }
    }
  }
}
