# 降噪对比实验结果

- 语音来源：Google FLEURS cmn_hans_cn test，CC BY 4.0
- 数据划分：test
- 自研参数：alpha=1.2, minAlpha=1, floor=0.1, freq=0.3, temporal=0.2, bypass=20
- ASR 模型：Whisper turbo（ggml-large-v3-turbo.bin）
- ASR 后端：gpu
- 运行时间单位：ms

| 系统 | 噪声 | 目标 SNR/dB | CER | SNR 改善/dB | 平均耗时/ms |
| --- | --- | --- | --- | --- | --- |
| none | clean | - | 0.000 |  | 564.615 |
| none | white | 0 | 0.187 | 0.00 | 564.615 |
| none | white | 5 | 0.109 | 0.00 | 564.615 |
| none | white | 10 | 0.064 | 0.00 | 564.615 |
| none | pink | 0 | 0.172 | 0.00 | 564.615 |
| none | pink | 5 | 0.096 | 0.00 | 564.615 |
| none | pink | 10 | 0.031 | 0.00 | 564.615 |
| none | brown | 0 | 0.050 | 0.00 | 564.615 |
| none | brown | 5 | 0.024 | 0.00 | 564.615 |
| none | brown | 10 | 0.000 | 0.00 | 564.615 |
| ffmpeg | clean | - | 0.011 |  | 677.977 |
| ffmpeg | white | 0 | 0.189 | 4.86 | 665.457 |
| ffmpeg | white | 5 | 0.118 | 1.79 | 667.987 |
| ffmpeg | white | 10 | 0.079 | -2.15 | 664.798 |
| ffmpeg | pink | 0 | 0.104 | 3.97 | 668.334 |
| ffmpeg | pink | 5 | 0.098 | 1.48 | 671.204 |
| ffmpeg | pink | 10 | 0.057 | -2.32 | 663.251 |
| ffmpeg | brown | 0 | 0.039 | 3.66 | 659.155 |
| ffmpeg | brown | 5 | 0.024 | 1.27 | 665.861 |
| ffmpeg | brown | 10 | 0.022 | -2.51 | 659.154 |
| custom | clean | - | 0.000 |  | 571.152 |
| custom | white | 0 | 0.160 | 5.55 | 596.627 |
| custom | white | 5 | 0.057 | 5.06 | 594.084 |
| custom | white | 10 | 0.090 | 4.51 | 597.114 |
| custom | pink | 0 | 0.171 | 2.86 | 590.607 |
| custom | pink | 5 | 0.066 | 2.76 | 592.938 |
| custom | pink | 10 | 0.044 | 2.45 | 591.104 |
| custom | brown | 0 | 0.085 | 2.72 | 591.370 |
| custom | brown | 5 | 0.024 | 2.73 | 590.141 |
| custom | brown | 10 | 0.000 | 2.58 | 589.762 |
