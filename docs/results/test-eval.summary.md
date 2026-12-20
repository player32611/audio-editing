# 降噪对比实验结果

- 语音来源：Google FLEURS cmn_hans_cn test，CC BY 4.0
- 数据划分：test
- 自研参数：alpha=1.2, minAlpha=1, floor=0.1, freq=0.3, temporal=0.2, bypass=20
- ASR 模型：Whisper base（ggml-base.bin）
- ASR 后端：gpu
- 运行时间单位：ms

| 系统   | 噪声  | 目标 SNR/dB | CER   | SNR 改善/dB | 平均耗时/ms |
| ------ | ----- | ----------- | ----- | ----------- | ----------- |
| none   | clean | -           | 0.248 |             | 253.222     |
| none   | white | 0           | 0.458 | 0.00        | 253.222     |
| none   | white | 5           | 0.310 | 0.00        | 253.222     |
| none   | white | 10          | 0.346 | 0.00        | 253.222     |
| none   | pink  | 0           | 0.423 | 0.00        | 253.222     |
| none   | pink  | 5           | 0.383 | 0.00        | 253.222     |
| none   | pink  | 10          | 0.352 | 0.00        | 253.222     |
| none   | brown | 0           | 0.368 | 0.00        | 253.222     |
| none   | brown | 5           | 0.291 | 0.00        | 253.222     |
| none   | brown | 10          | 0.239 | 0.00        | 253.222     |
| ffmpeg | clean | -           | 0.353 |             | 351.071     |
| ffmpeg | white | 0           | 0.452 | 4.86        | 350.641     |
| ffmpeg | white | 5           | 0.336 | 1.79        | 357.061     |
| ffmpeg | white | 10          | 0.324 | -2.15       | 354.056     |
| ffmpeg | pink  | 0           | 0.432 | 3.97        | 352.502     |
| ffmpeg | pink  | 5           | 0.382 | 1.48        | 349.977     |
| ffmpeg | pink  | 10          | 0.388 | -2.32       | 352.117     |
| ffmpeg | brown | 0           | 0.393 | 3.66        | 352.085     |
| ffmpeg | brown | 5           | 0.389 | 1.27        | 355.587     |
| ffmpeg | brown | 10          | 0.298 | -2.51       | 349.844     |
| custom | clean | -           | 0.248 |             | 259.910     |
| custom | white | 0           | 0.595 | 5.55        | 285.119     |
| custom | white | 5           | 0.417 | 5.06        | 284.984     |
| custom | white | 10          | 0.347 | 4.51        | 283.875     |
| custom | pink  | 0           | 0.473 | 2.86        | 279.020     |
| custom | pink  | 5           | 0.413 | 2.76        | 279.101     |
| custom | pink  | 10          | 0.377 | 2.45        | 278.774     |
| custom | brown | 0           | 0.374 | 2.72        | 279.462     |
| custom | brown | 5           | 0.287 | 2.73        | 279.371     |
| custom | brown | 10          | 0.335 | 2.58        | 281.012     |
