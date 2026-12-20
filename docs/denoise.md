# 自研谱减降噪：实现、评测与结论

本文说明本分支新增的语音增强实现和对比实验结果。**这是一次工程化的自研算法实现与评测，不是新训练的语音识别模型**。

## 1. 目标与范围

课程选题要求语音识别能够“有效抑制语音信号噪声”。本分支在识别前端加入了可选的降噪处理，并保留：

- `off`：不处理；
- `ffmpeg`：FFmpeg `highpass=f=80,afftdn=nr=12:nf=-35:tn=1`；
- `custom`：本分支自研的自适应谱减实现。

最终产品默认使用 `off`。`custom` 以实验模式提供，因为评测显示它虽然提高了输出 SNR，
但并没有稳定提升 Whisper 的中文字错误率（CER）。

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
- ASR：Whisper `base`（`ggml-base.bin`），语言 `zh`，GPU Vulkan，固定解码参数；
- 指标：中文 CER、输出相对干净语音的 SNR、SNR 改善；
- 全部对照组使用同一批输入音频、同一 Whisper 模型和相同解码参数。

重现命令：

```bash
npm run evaluate:denoise -- --split=test --backend=gpu
```

脚本默认读取仓库上一级目录的 `eval-data/`；模型路径可用 `WHISPER_MODEL_PATH` 覆盖。
结果输出到 `eval-data/results/`。

## 4. 测试集结果

以下为 [test-eval.summary.md](results/test-eval.summary.md) 的汇总（4 条测试语音平均）：

| 系统   | 噪声  | 目标 SNR/dB | CER   | SNR 改善/dB |
| ------ | ----- | ----------- | ----- | ----------- |
| none   | clean | -           | 0.248 | -           |
| none   | white | 0           | 0.458 | 0.00        |
| none   | white | 5           | 0.310 | 0.00        |
| none   | white | 10          | 0.346 | 0.00        |
| none   | pink  | 0           | 0.423 | 0.00        |
| none   | pink  | 5           | 0.383 | 0.00        |
| none   | pink  | 10          | 0.352 | 0.00        |
| none   | brown | 0           | 0.368 | 0.00        |
| none   | brown | 5           | 0.291 | 0.00        |
| none   | brown | 10          | 0.239 | 0.00        |
| ffmpeg | clean | -           | 0.353 | -           |
| ffmpeg | white | 0           | 0.452 | 4.86        |
| ffmpeg | white | 5           | 0.336 | 1.79        |
| ffmpeg | white | 10          | 0.324 | -2.15       |
| ffmpeg | pink  | 0           | 0.432 | 3.97        |
| ffmpeg | pink  | 5           | 0.382 | 1.48        |
| ffmpeg | pink  | 10          | 0.388 | -2.32       |
| ffmpeg | brown | 0           | 0.393 | 3.66        |
| ffmpeg | brown | 5           | 0.389 | 1.27        |
| ffmpeg | brown | 10          | 0.298 | -2.51       |
| custom | clean | -           | 0.248 | -           |
| custom | white | 0           | 0.595 | 5.55        |
| custom | white | 5           | 0.417 | 5.06        |
| custom | white | 10          | 0.347 | 4.51        |
| custom | pink  | 0           | 0.473 | 2.86        |
| custom | pink  | 5           | 0.413 | 2.76        |
| custom | pink  | 10          | 0.377 | 2.45        |
| custom | brown | 0           | 0.374 | 2.72        |
| custom | brown | 5           | 0.287 | 2.73        |
| custom | brown | 10          | 0.335 | 2.58        |

汇总平均（仅带噪条件）：

| 系统   | 平均 CER | 平均 SNR 改善/dB |
| ------ | -------- | ---------------- |
| none   | 0.352    | 0.00             |
| ffmpeg | 0.377    | 1.12             |
| custom | 0.402    | 3.47             |

## 5. 结论与解释

1. **自研算法确实提高了 SNR**：平均提升约 3.5 dB，高于 FFmpeg 基线的约 1.1 dB。
2. **SNR 提升没有转化为 CER 提升**：在 4 条测试语音上，自研组平均 CER 为 0.402，
   无处理组为 0.352，FFmpeg 组为 0.377。也就是说，单看降噪量，自研算法更好；
   单看最终识别，自研算法更差。
3. **干净语音旁路有效**：开启 20 dB 旁路后，自研组在干净语音上的 CER 与无处理组相同
   （0.248）；FFmpeg 基线在干净语音上则把 CER 抬高到 0.353。
4. **FFmpeg 基线也不是全面胜出**：在部分高 SNR 条件下 `afftdn` 会造成 SNR 负增益，
   说明“是否降噪”比“降噪量多少”更值得关注。
5. **可能原因**：谱减带来的语音 distortion、音乐噪声、时间平滑造成的瞬态损失，
   以及 Whisper 本身对噪声的鲁棒性；这些都可能导致 SNR 提高但识别变差。

### 产品演示模型的补充验证

以上 120 次对比实验固定使用 `base` 作为公平基线。为解决演示时中文识别偏差，产品页面默认
改用 `large-v3-turbo`（`ggml-large-v3-turbo.bin`，约 1.6 GB，SHA-256
`1fc70f774d38eb169993ac391eea357ef47c88757ef72ee5943879b7e8e2bc69`）。

在同样的 4 条干净测试语音上，`turbo` 的平均 CER 为 **0.000**，`base` 为 **0.248**；这也说明
演示识别质量的提升主要来自模型升级，而不是降噪算法。`turbo` 没有重新跑完整的 36 个带噪
条件对比，因此第 4 节的自研算法结论仍以 `base` 控制变量结果为准。

## 6. 对产品的处理

- 默认 `off`，用户可按需开启；
- FFmpeg 模式作为现成的稳健基线；
- 自研模式保留为实验性选项，并在界面上标注“实验”；
- 不把自研算法作为默认路径，避免降低现有用户体验。

## 7. 后续改进方向

- 用语音存在概率（SPP）或 Wiener 增益替代固定谱减，减少语音损伤；
- 改用最小统计噪声估计、VAD 或自适应帧级噪声跟踪；
- 针对 Whisper 的输出做 ASR-aware 选择，而不是只优化 SNR；
- 扩大测试集、加入真实环境噪声和 PESQ/STOI 等指标；
- 进一步验证自研算法在低算力设备和不同模型（small/medium）上的表现。
