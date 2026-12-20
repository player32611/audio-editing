# 自研谱减降噪：实现、评测与结论

本文说明本分支新增的语音增强实现和对比实验结果。**这是一次工程化的自研算法实现与评测，不是新训练的语音识别模型**。

## 1. 目标与范围

课程选题要求语音识别能够“有效抑制语音信号噪声”。本分支在识别前端加入了可选的降噪处理，并保留：

- `off`：不处理；
- `ffmpeg`：FFmpeg `highpass=f=80,afftdn=nr=12:nf=-35:tn=1`；
- `custom`：本分支自研的自适应谱减实现。

最终产品默认使用 `off`。`custom` 以实验模式提供：在 `large-v3-turbo` 上它的平均 CER 略低、
SNR 改善更大，但优势不稳定——0 dB 时不如 FFmpeg，10 dB 和棕噪声条件下不如无处理，因此
不足以作为默认路径。

## 2. 算法

实现位于 [src/main/audio/denoise.ts](../src/main/audio/denoise.ts)，只依赖 Node/TypeScript，
不调用 FFmpeg 降噪滤镜。

处理流程：

1. 输入为 16 kHz、单声道 PCM16 WAV；
2. 取能量最低的 15% 的帧估计噪声功率谱（每个频点的平均功率）；
3. 分帧：512 点 FFT、160 点帧移、Hann 窗；
4. 对每一帧计算功率谱，并按帧级 SNR 调整过减因子；
5. 增益：
   `G = sqrt(max(1 - alpha * N / P, G_min^2))`
   - `alpha` 在低 SNR 时为 1.2，高 SNR 时降到 1.0；
   - 幅度下限 `G_min = 0.1`；
6. 对增益做频率方向三点平滑（权重 0.3）和时间方向平滑（权重 0.2）；
7. 逆 STFT、重叠相加，严格保持输入采样点数和时长；
8. 如果根据低能量帧估计的信噪比不低于 20 dB，直接旁路，避免对干净录音做过度抑制。

`denoiseSamples` 会定期让出事件循环并报告进度，支持通过 `AbortSignal` 取消。

## 3. 评测设置

- 语音：Google FLEURS `cmn_hans_cn` 公开测试集。选取 2 条开发集、4 条独立测试集，
  来源和许可见 [eval-data.md](eval-data.md)；
- 噪声：程序生成的白噪声、粉红噪声、棕噪声；
- SNR：0 / 5 / 10 dB；
- 测试集规模：4 条语音 × 3 种噪声 × 3 个 SNR = 36 条带噪语音，另加 4 条干净语音；
- ASR：Whisper `large-v3-turbo`（`ggml-large-v3-turbo.bin`），语言 `zh`，GPU Vulkan，固定解码参数；
- 指标：中文 CER、输出相对干净语音的 SNR、SNR 改善；
- 全部对照组使用同一批输入音频、同一 Whisper 模型和相同解码参数。

重现命令：

```bash
npm run evaluate:denoise -- --split=test --backend=gpu --model=turbo --out=test-eval
```

脚本默认读取仓库上一级目录的 `eval-data/`；模型路径可用 `WHISPER_MODEL_PATH` 覆盖。
结果输出到 `eval-data/results/`。

## 4. 测试集结果

以下为 [test-eval.summary.md](results/test-eval.summary.md) 的汇总（4 条测试语音平均）：

| 系统   | 噪声  | 目标 SNR/dB | CER   | SNR 改善/dB |
| ------ | ----- | ----------- | ----- | ----------- |
| none   | clean | -           | 0.000 | -           |
| none   | white | 0           | 0.187 | 0.00        |
| none   | white | 5           | 0.109 | 0.00        |
| none   | white | 10          | 0.064 | 0.00        |
| none   | pink  | 0           | 0.172 | 0.00        |
| none   | pink  | 5           | 0.096 | 0.00        |
| none   | pink  | 10          | 0.031 | 0.00        |
| none   | brown | 0           | 0.050 | 0.00        |
| none   | brown | 5           | 0.024 | 0.00        |
| none   | brown | 10          | 0.000 | 0.00        |
| ffmpeg | clean | -           | 0.011 | -           |
| ffmpeg | white | 0           | 0.189 | 4.86        |
| ffmpeg | white | 5           | 0.118 | 1.79        |
| ffmpeg | white | 10          | 0.079 | -2.15       |
| ffmpeg | pink  | 0           | 0.104 | 3.97        |
| ffmpeg | pink  | 5           | 0.098 | 1.48        |
| ffmpeg | pink  | 10          | 0.057 | -2.32       |
| ffmpeg | brown | 0           | 0.039 | 3.66        |
| ffmpeg | brown | 5           | 0.024 | 1.27        |
| ffmpeg | brown | 10          | 0.022 | -2.51       |
| custom | clean | -           | 0.000 | -           |
| custom | white | 0           | 0.160 | 5.55        |
| custom | white | 5           | 0.057 | 5.06        |
| custom | white | 10          | 0.090 | 4.51        |
| custom | pink  | 0           | 0.171 | 2.86        |
| custom | pink  | 5           | 0.066 | 2.76        |
| custom | pink  | 10          | 0.044 | 2.45        |
| custom | brown | 0           | 0.085 | 2.72        |
| custom | brown | 5           | 0.024 | 2.73        |
| custom | brown | 10          | 0.000 | 2.58        |

汇总平均（仅带噪条件）：

| 系统   | 平均 CER | 平均 SNR 改善/dB |
| ------ | -------- | ---------------- |
| none   | 0.0815   | 0.00             |
| ffmpeg | 0.0811   | 1.12             |
| custom | 0.0775   | 3.47             |

## 5. 结论与解释

1. **自研算法提高了 SNR**：平均提升约 3.47 dB，高于 FFmpeg 基线的约 1.12 dB。
2. **CER 略有改善，但不稳定**：4 条测试语音的带噪平均 CER 为：无处理 0.0815、
   FFmpeg 0.0811、自研 0.0775。自研整体最低，优势主要来自 5 dB 条件；0 dB 时 FFmpeg
   更好，10 dB 时无处理更好。
3. **按噪声类型也存在分化**：白噪声下自研最好，粉红噪声下 FFmpeg 最好，棕噪声下无处理最好。
   在 9 个“噪声类型 × SNR”组合中，自研在 3 个组合单独最好、2 个组合并列，其余 4 个组合
   落后于至少一个基线。
4. **干净语音旁路有效**：开启 20 dB 旁路后，自研组在干净语音上的 CER 与无处理组相同
   （0.000）；FFmpeg 基线在干净语音上把 CER 提高到 0.0109。
5. **FFmpeg 基线也不是全面胜出**：在部分高 SNR 条件下 `afftdn` 会造成 SNR 负增益，
   说明“是否降噪”和“降噪量多少”都不是唯一指标。
6. **可能原因**：谱减带来的语音失真、音乐噪声、时间平滑造成的瞬态损失，以及 turbo
   模型本身对噪声的鲁棒性；此外测试集只有 4 条语音，不能外推到所有噪声环境。

`large-v3-turbo` 模型的 SHA-256 为
`1fc70f774d38eb169993ac391eea357ef47c88757ef72ee5943879b7e8e2bc69`（`ggml-large-v3-turbo.bin`，
约 1.6 GB）。

## 6. 对产品的处理

- 默认 `off`，用户可按需开启；
- FFmpeg 模式作为现成的可选基线；
- 自研模式保留为实验性选项，并在界面上标注“实验”；
- 不把自研算法作为默认路径：虽然平均 CER 略低、SNR 改善更大，但在 0 dB、10 dB 和部分
  噪声条件下不如基线，且增加处理时间，收益依赖具体场景。

## 7. 后续改进方向

- 用语音存在概率（SPP）或 Wiener 增益替代固定谱减，减少语音损伤；
- 改用最小统计噪声估计、VAD 或自适应帧级噪声跟踪；
- 针对 Whisper 的输出做 ASR-aware 选择，而不是只优化 SNR；
- 扩大测试集、加入真实环境噪声和 PESQ/STOI 等指标；
- 进一步验证自研算法在低算力设备和不同模型（small/medium）上的表现。
