# 评测语音数据说明

本项目的降噪对比实验不使用课程成员或第三方的私人录音，而是选取公开语音数据集
[Google FLEURS](https://huggingface.co/datasets/google/fleurs) 的中文普通话配置
`cmn_hans_cn`，再自行混入合成噪声。

## 数据来源与许可

- 数据集：**FLEURS: Few-shot Learning Evaluation of Universal Representations of Speech**
- 机构：Google Research
- 镜像配置：`google/fleurs` / `cmn_hans_cn`
- 数据划分：FLEURS `test` 划分；从其中选出的 6 条再内部划分为 2 条 dev、4 条 test
- 许可证：[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- 数据集版本（Hugging Face revision）：`70bb2e84b976b7e960aa89f1c648e09c59f894dd`
- 数据集页面：<https://huggingface.co/datasets/google/fleurs>
- 论文：<https://arxiv.org/abs/2205.12446>

获取时使用的镜像：

- `https://hf-mirror.com/datasets/google/fleurs/resolve/main/data/cmn_hans_cn/test.tsv`
- `https://hf-mirror.com/datasets/google/fleurs/resolve/main/data/cmn_hans_cn/audio/test.tar.gz`

本地下载文件校验值：

| 文件                                                | SHA-256                                                            |
| --------------------------------------------------- | ------------------------------------------------------------------ |
| `test.tar.gz`                                       | `09d19ad18f5d7e91076880807e866cd16abd924c7052b55f71cdae91714fc166` |
| `test.tsv`                                          | `5734461648f816181d7dab5fc79204b18c4b9bc2cd5138225b25c72d18385d21` |
| `ggml-base.bin`（对比实验模型，非数据集）           | `60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe` |
| `ggml-large-v3-turbo.bin`（产品演示模型，非数据集） | `1fc70f774d38eb169993ac391eea357ef47c88757ef72ee5943879b7e8e2bc69` |

## 选取的语音

从 FLEURS `cmn_hans_cn` test 的 945 条语音中选取 6 条长度约 5–12 秒、内容较中性的句子。
其中 2 条用于开发集参数选择，4 条用于最终测试集。选取时不参考降噪结果。

| FLEURS 文件 ID         | 划分 | 时长/s | 性别   | 原始转写                                                                               |
| ---------------------- | ---- | ------ | ------ | -------------------------------------------------------------------------------------- |
| `6567034835218108721`  | dev  | 8.22   | MALE   | 由于分离和重组，变异在每一代的两个库之间来回变动。                                     |
| `10852536777113131618` | dev  | 8.22   | FEMALE | 因此，一个组织在共同努力克服障碍的过程中，往往会带来新的创新流程，以满足客户的需求。   |
| `14171001004525376046` | test | 5.76   | FEMALE | 咖喱饭菜是一道以香草和香料为主的菜肴，并配以肉类或蔬菜。                               |
| `2457828970653407656`  | test | 4.86   | FEMALE | 场景在金字塔上展示，不同的金字塔被点亮。                                               |
| `16106752411261640702` | test | 11.94  | MALE   | 同理，有了申根签证，你就不必分别向每个申根成员国申请签证，从而节省了时间、金钱和手续。 |
| `3633749473030786535`  | test | 5.22   | FEMALE | 植物能制造人类吸入的氧气，吸收人类呼出的二氧化碳。                                     |

## 预处理

1. 使用 FFmpeg 转为 16 kHz、单声道、16-bit PCM WAV；
2. 合成白噪声、粉红噪声和棕噪声；
3. 按目标信噪比 0、5、10 dB 与干净语音混合；
4. 对整个混合结果做峰值归一化，避免 16-bit 写入时削波；
5. 使用不同随机种子生成本地噪声副本。

噪声为程序生成的合成噪声，不含第三方录音。干净 FLEURS 音频与合成噪声样本仅保存在
本地 `eval-data/`，不会提交到 Git 仓库；报告和论文只引用公开数据源。

## 评测方法

- ASR：Whisper `base`（`ggml-base.bin`）用于控制变量实验；产品演示/默认模型为 `large-v3-turbo`；语言固定为中文，解码参数固定；
- 基线：不降噪、FFmpeg `highpass=f=80,afftdn=nr=12:nf=-35:tn=1`；
- 实验组：自研自适应谱减（见 `src/main/audio/denoise.ts`）；
- 指标：中文 CER、输出相对干净语音的 SNR、SNR 改善；
- 自研算法在估计信噪比不低于 20 dB 时自动旁路，避免对干净录音做不必要的抑制。

## 署名

FLEURS data © Google Research, licensed under CC BY 4.0. Modified for this project:
converted to 16 kHz mono PCM16 and mixed with synthetic noise for evaluation.
