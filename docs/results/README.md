# 评测结果

本目录保存降噪对比实验的最终测试集结果。

- [test-eval.summary.md](test-eval.summary.md)：按系统、噪声类型、SNR 汇总的平均 CER 和 SNR 改善；
- [test-eval.csv](test-eval.csv)：逐条语音、逐系统的明细，包括识别文本、CER、输入/输出 SNR 和耗时。

测试语音来自 Google FLEURS `cmn_hans_cn`（CC BY 4.0），选取与处理方式见
[../eval-data.md](../eval-data.md)。原始语音和合成噪声文件不随仓库提交。

重新生成：

```bash
npm run evaluate:denoise -- --split=test --backend=gpu --model=turbo --out=test-eval
```

本机结果使用 Whisper `large-v3-turbo` 和 Vulkan GPU 运行；不同显卡、CPU 或 Whisper 构建可能得到不同耗时，
CER 会随模型、线程和舍入差异有轻微波动。
