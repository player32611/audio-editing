# Audio Editing

基于 Electron 的桌面端音频处理工具，提供音频提取、音频裁剪、音频标签与封面编辑、语音识别等功能。内置 FFmpeg / FFprobe 与 whisper.cpp（whisper-cli），用户无需手动安装任何依赖，开箱即用。

## 功能特性

- **音频提取** — 从视频中提取音频，支持 `mp3` / `m4a` / `aac` / `ogg` / `wav` / `flac` 输出格式，可设置码率、质量与截取范围
- **音频裁剪** — 按时间范围裁剪音频，支持相同的输出格式、码率与质量选项
- **音频编辑** — 编辑音频元数据标签（标题、艺术家、专辑、流派、封面等），并支持内嵌封面（`mp3` / `flac` / `m4a`）
- **语音识别** — 基于 whisper.cpp 将音频转为文本，支持 `tiny` / `base` / `small` / `medium` / `large` / `turbo` 六档模型、多语言（含自动检测）、`txt` / `srt` / `vtt` / `lrc` / `csv` / `json` 输出、提示词与翻译为英文；模型按需下载，自动 GPU 加速（Vulkan，无可用 GPU 时回退 CPU）
- **视频字幕** — 直接选择视频，自动提取音轨并生成 SRT 字幕，可无重编码软封装为 MP4（`mov_text`）或 MKV（`subrip`）字幕轨；可同时保留外挂 SRT
- **语音增强** — 识别前可选关闭、FFmpeg 降噪基线或自研自适应谱减（实验性），自研算法以纯 TypeScript 实现，详见 [docs/denoise.md](docs/denoise.md)
- **汉英转译** — 规划中的功能（当前为「建设中」）
- **工作历史** — 自动记录处理任务，支持状态跟踪（待处理 / 处理中 / 已完成 / 已中断）、进行中任务的中途停止与批量删除
- **内置 FFmpeg / FFprobe** — 随应用打包，无需用户额外安装
- **内置 whisper.cpp** — 随应用打包 whisper-cli（Vulkan 后端），模型首次使用时按需下载并缓存
- **主题切换** — 浅色 / 深色 / 跟随系统
- **路径管理** — 自定义默认输入 / 输出 / 封面目录
- **单实例运行** — 重复启动会聚焦到已有窗口；退出时若有任务进行会二次确认
- **自动更新** — 基于 electron-updater（发布到 GitHub Releases）

## 技术栈

| 类别       | 技术                                                                                      |
| ---------- | ----------------------------------------------------------------------------------------- |
| 桌面框架   | Electron 39                                                                               |
| 前端       | React 19 + TypeScript 5.9                                                                 |
| 构建       | electron-vite 5（Vite 7）                                                                 |
| 打包       | electron-builder 26（Windows: NSIS + portable；macOS: dmg；Linux: AppImage / snap / deb） |
| UI 组件库  | Ant Design 6 + @ant-design/icons                                                          |
| 样式       | Sass                                                                                      |
| 路由       | react-router 8（hash 模式）                                                               |
| 本地数据库 | better-sqlite3 13（SQLite，WAL 模式）                                                     |
| 本地配置   | electron-store 11                                                                         |
| 音视频处理 | fluent-ffmpeg + @ffmpeg-installer/ffmpeg + @ffprobe-installer/ffprobe                     |
| 语音识别   | whisper.cpp（内置 whisper-cli，Vulkan GPU 加速 + 动态后端加载）                           |
| 自动更新   | electron-updater 6                                                                        |

## 环境要求

- Node.js ≥ 20.19（推荐 22 LTS）
- npm（或 yarn）
- Windows 下打包 NSIS 安装包时无需额外安装工具，electron-builder 会自动下载
- 语音识别的 GPU 加速依赖显卡驱动自带的 Vulkan 运行时（`vulkan-1.dll`）；缺失时自动回退 CPU

## 快速开始

### 安装依赖

```bash
npm install
```

> 安装时会自动执行 `postinstall`，通过 `electron-builder install-app-deps` 重建原生依赖（better-sqlite3 等）。

### 开发调试

```bash
npm run dev
```

启动后渲染进程支持 HMR 热更新，按 F12 打开 DevTools。

## 打包

### Windows

```bash
npm run build:win
```

会在 `dist/` 目录下同时产出两个文件：

| 文件                               | 说明                     |
| ---------------------------------- | ------------------------ |
| `audio-editing-2.3.6-setup.exe`    | NSIS 安装包（需安装）    |
| `audio-editing-2.3.6-portable.exe` | 免安装版（双击直接运行） |

其他平台：

```bash
npm run build:mac     # macOS（dmg）
npm run build:linux   # Linux（AppImage / snap / deb）
```

仅生成未打包的应用目录（用于快速验证）可用：

```bash
npm run build:unpack
```

### 内置 FFmpeg 说明

应用通过 `@ffmpeg-installer/ffmpeg` 和 `@ffprobe-installer/ffprobe` 内置 FFmpeg / FFprobe，在 [electron-builder.yml](electron-builder.yml) 中通过 `asarUnpack` 解包。主进程在 [src/main/ffmpeg.ts](src/main/ffmpeg.ts) 中调用 `setupFfmpeg()`，设置 `FFMPEG_PATH` / `FFPROBE_PATH` 环境变量、通过 `fluent-ffmpeg` 指定二进制路径，并将其目录加入 `PATH`，因此 **用户机器上无需手动安装 FFmpeg**。

### 内置 whisper.cpp 说明

语音识别通过内置的 whisper.cpp `whisper-cli` 完成，二进制与动态库（含 Vulkan 后端的 `ggml-vulkan.dll`）随应用打包在 `resources/whisper/` 目录，同样通过 `asarUnpack` 解包。主进程在 [src/main/whisper.ts](src/main/whisper.ts) 中解析二进制路径（开发环境可用 `WHISPER_PATH` 环境变量覆盖）、按需下载 GGML 模型（默认缓存到用户数据目录 `models/whisper/`，下载源依次尝试 hf-mirror 与 Hugging Face）。识别时自动优先使用 GPU（Vulkan），无可用 GPU 时回退 CPU。调试/评测时也可以用 `WHISPER_MODEL_DIR` 指定模型目录。

### 视频字幕与字幕软封装

工作台的「视频字幕」入口复用现有 whisper.cpp 识别流程，但增加了视频输入和封装步骤：

1. 通过 FFmpeg 提取 16 kHz 单声道 PCM16 WAV；
2. 可选执行 FFmpeg 降噪或自研谱减降噪；
3. 调用 whisper-cli 生成 SRT；
4. 通过 FFmpeg 以流复制方式把字幕封装到 MP4/MKV，不重新编码视频和音频；
5. 可选把 SRT 另存到输出目录。

字幕识别阶段支持进度显示和取消。识别结果会记录为「视频字幕」历史任务，输出视频也可以在历史列表中定位。

### 语音增强算法

语音识别和视频字幕页面提供三种模式：

- `off`：不处理，保持原行为；
- `ffmpeg`：`highpass=f=80,afftdn=nr=12:nf=-35:tn=1`，作为对比基线；
- `custom`：纯 TypeScript 实现的自适应谱减，包括 STFT、噪声功率谱估计、按帧自适应过减因子、频谱下限、时间/频率平滑和逆 STFT；
- 当估计信噪比不低于 20 dB 时，自研算法自动跳过降噪，避免损伤干净录音。

该算法主要用于课程实验与对比，**默认不开启**，也不声称优于 FFmpeg 基线。自研实现、参数、评测数据和结果见 [docs/denoise.md](docs/denoise.md) 与 [docs/eval-data.md](docs/eval-data.md)。

识别页面默认选择 `turbo`（`ggml-large-v3-turbo.bin`，约 1.6 GB）以提高课堂演示/日常使用的
中文准确率；`docs/denoise.md` 中的 120 次对比实验为了控制变量固定使用 `base`。

### 测试与评测

```bash
npm test                  # 单元测试（FFT、WAV、降噪）
npm run typecheck         # 主进程、渲染进程和评测脚本类型检查
npm run evaluate:denoise  # 运行本地评测脚本（需要先准备 eval-data 目录）
```

评测脚本默认读取仓库上一级目录的 `eval-data/`。若需要运行需要真实 FFmpeg/Whisper 的集成测试：

```powershell
$env:RUN_VIDEO_INTEGRATION = '1'
$env:WHISPER_MODEL_PATH = 'C:\path\to\ggml-base.bin'
npm test -- tests/video-pipeline.integration.test.ts
```

评测数据默认不提交到仓库；`eval-data/` 位于当前仓库的上一级目录，详见
[docs/eval-data.md](docs/eval-data.md)。

公开评测语音来自 Google FLEURS `cmn_hans_cn`，许可以及逐条来源见 [docs/eval-data.md](docs/eval-data.md)。

## 自动更新

应用通过 `electron-updater` 检查并安装更新，发布配置位于 [electron-builder.yml](electron-builder.yml) 的 `publish` 段（默认 GitHub Releases，`owner: player32611` / `repo: audio-editing`）。开发环境更新源配置见 [dev-app-update.yml](dev-app-update.yml)，发布前需将其替换为实际的更新地址。

## 代码签名

接入代码签名证书可消除 Windows SmartScreen 的「未知发布者」警告。推荐通过环境变量提供证书（不要把私钥提交进仓库）：

```bash
export CSC_LINK="E:/certs/code-signing.pfx"      # .pfx/.p12 证书（含私钥）
export CSC_KEY_PASSWORD="你的私钥密码"
npm run build:win
```

也可以在 [electron-builder.yml](electron-builder.yml) 的 `win` 段直接配置：

```yaml
win:
  certificateFile: ./build/cert/code-signing.pfx
  certificatePassword: '你的私钥密码'
```

打包完成后可用 `signtool verify /pa /v dist/audio-editing-2.1.3-setup.exe` 校验签名。

## 项目结构

```
audio-editing/
├─ src/
│  ├─ main/                # 主进程（Electron main）
│  │  ├─ index.ts          # 入口：窗口、单实例锁、任务状态、退出确认
│  │  ├─ api.ts            # 文件/文件夹选择、路径解析、图片读取等 IPC
│  │  ├─ database.ts       # SQLite 建库与增删改查（better-sqlite3）
│  │  ├─ ffmpeg.ts         # 内置 FFmpeg/FFprobe 路径设置 + 音频/字幕处理 IPC
│  │  ├─ whisper.ts        # 语音识别：whisper-cli 调用、模型下载、进度与取消
│  │  ├─ videoSubtitle.ts  # 视频字幕：识别 → 软封装流水线
│  │  ├─ audio/            # WAV/FFT/自研谱减降噪等纯算法模块
│  │  ├─ store.ts          # electron-store：主题、路径配置
│  │  └─ env.d.ts
│  ├─ preload/             # 预加载脚本，通过 contextBridge 暴露 API
│  │  ├─ index.ts
│  │  └─ global.d.ts
│  ├─ renderer/            # 渲染进程（React）
│  │  ├─ index.html
│  │  └─ src/
│  │     ├─ main.tsx
│  │     ├─ App.tsx
│  │     ├─ assets/        # 全局样式（SCSS）
│  │     ├─ components/    # LayoutMenu、ThemeProvider 等通用组件
│  │     ├─ pages/
│  │     │  ├─ Workspace/  # List（历史任务）/ AudioExtract / AudioTrim / AudioEdit / SpeechRecognition / VideoSubtitle
│  │     │  └─ Settings/   # Appearance（主题）/ File（路径）
│  │     ├─ routes/        # 路由（hash 模式）
│  │     ├─ hooks/         # useTools（提取/裁剪/编辑的公共逻辑）
│  │     ├─ utils/
│  │     └─ types/
│  └─ shared/              # 主进程与渲染进程共享的类型、常量与工具
├─ resources/              # 应用图标、whisper-cli 二进制与动态库等资源
├─ build/                  # electron-builder 构建资源（图标等）
├─ docs/                   # 降噪算法、评测数据说明
├─ scripts/                # 降噪评测脚本
├─ tests/                  # FFT/WAV/降噪单元测试与视频流水线集成测试
├─ electron.vite.config.ts # electron-vite 配置
├─ electron-builder.yml    # electron-builder 打包配置
├─ dev-app-update.yml      # 开发环境自动更新配置
└─ package.json
```

## 常用脚本

| 命令                       | 说明                                      |
| -------------------------- | ----------------------------------------- |
| `npm run dev`              | 开发模式（HMR）                           |
| `npm run start`            | 预览已构建的应用                          |
| `npm run build`            | 类型检查 + 构建（不打包）                 |
| `npm run build:win`        | 构建并打包 Windows（NSIS + portable）     |
| `npm run build:mac`        | 构建并打包 macOS（dmg）                   |
| `npm run build:linux`      | 构建并打包 Linux（AppImage / snap / deb） |
| `npm run build:unpack`     | 构建并生成未打包目录                      |
| `npm run typecheck`        | 主进程 + 渲染进程类型检查                 |
| `npm run lint`             | ESLint 检查                               |
| `npm run format`           | Prettier 格式化                           |
| `npm test`                 | Vitest 单元测试                           |
| `npm run evaluate:denoise` | 降噪算法与 Whisper 基线对比评测           |

## 进程间通信（IPC）说明

渲染进程通过 `window` 上的桥接对象调用主进程能力，均在 [src/preload/index.ts](src/preload/index.ts) 中通过 `contextBridge` 暴露：

- `window.electron` — electron-vite 提供的 Electron 基础 API
- `window.api` — 文件 / 文件夹选择、打开目录、在资源管理器中显示、路径解析、图片读取
- `window.theme` — 主题读写与变更监听
- `window.path` — 输入 / 输出 / 封面路径读写
- `window.ffmpeg` — 音频提取（`getVoice`）、音频裁剪（`cutAudio`）、媒体信息（`getMediaData` / `getAudioStream`）、封面读取（`getAudioCover`）、标签写入（`setAudioTags`）
- `window.whisper` — 语音识别（`audioRecognize` / `startRecognize` / `stopRecognize`）、模型检查/下载（`checkModel` / `downloadModel` / `onDownloadProgress`）
- `window.videoSubtitle` — 视频字幕识别与字幕软封装（`process`）
- `window.database` — 工作历史的增删改查（SQLite）
- `window.work` — 进行中任务的实时状态与中途停止（`delete` 会终止对应进程；内存 Map，窗口关闭时清空）
