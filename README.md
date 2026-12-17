# 英语口语工坊（dsh-english-voice）

输入一段英文 → 生成**流利、可供学习的美式英语口语音频**的 DSH Desktop 工作台。左侧栏入口排在「Vibe 视频工作台」下方。

- **单人朗读**：连续版 + 逐句片段，适合跟读模仿。
- **多人对话**：2–8 个角色、每人不同音色（界面 2–4 人），生成整段对话 + 逐句对白，适合情景对话学习。
- **逐句学习**：单句播放、循环、显示音标（Kokoro）。
- **三种引擎**：本地 Kokoro-82M（离线、推荐）/ Edge 免费神经语音（联网、最快）/ macOS 系统语音（本地即时）。
- 可调语速 0.6–1.4×，11 个美式音色（Kokoro）+ 6 个 Edge 美音 + 4 个系统音色。
- 音频保存在用户选择的本地资料目录，文件夹内含 `full.mp3`、`audio/001.mp3…`、`meta.json`。

## 界面预览

![工作台面板](docs/screenshot-panel.png)

![生成结果与逐句跟读](docs/screenshot-result.png)

![多人对话编辑](docs/screenshot-dialogue-form.png)

![多人对话结果](docs/screenshot-dialogue-result.png)

## 入口

- **左侧栏**：耳机图标「英语口语工坊」，`sidebar.panellist` order 40，位于「Vibe 视频工作台」（order 30）下方。
- **工作台模式**：也可以在 Desktop 工作台切换区打开，两处共用同一套界面与音频库。

## 使用的开源项目（GitHub）

这个工作台是在以下开源项目基础上做适配封装，没有修改模型权重：

| 项目 | 作用 | 许可证 |
| --- | --- | --- |
| [hexgrad/kokoro](https://github.com/hexgrad/kokoro)（Kokoro-82M） | 本地 TTS 模型，美式英语音色最自然 | Apache-2.0 |
| [thewh1teagle/kokoro-onnx](https://github.com/thewh1teagle/kokoro-onnx) | 把 Kokoro 跑在 ONNX Runtime 上的推理封装，CPU 即可 | MIT |
| [rany2/edge-tts](https://github.com/rany2/edge-tts) | 免 API Key 的 Edge 神经语音调用 | GPL-3.0（仅作为可选在线引擎调用，不修改其代码） |
| [misaki](https://github.com/hexgrad/misaki) / espeak-ng | 英文 G2P（音素化） | MIT / GPL-3.0 |

模型文件来自 HuggingFace 的 `onnx-community/Kokoro-82M-v1.0-ONNX` 导出（量化 92 MB / fp32 326 MB），首次使用通过 `scripts/setup_engine.sh` 下载。

## 第一次使用

1. 打开左侧栏「英语口语工坊」。
2. 如果提示「本地引擎未就绪」，有两种选择：
   - 直接选 **Edge 免费语音**（联网即可用，无需安装）。
   - 或在插件目录运行 `scripts/setup_engine.sh` 下载本地 Kokoro（约 92 MB，含 11 个音色）。
3. 单人朗读：粘贴英文 → 选引擎/音色/语速 → 「生成音频」。
4. 多人对话：切到「多人对话」→ 给 A/B/C/D 四个角色选不同音色 → 写台词（每行 `A: ...`）→ 「生成对话」。
5. 生成完成后可在「逐句跟读 / 对话台词」里单句播放、循环、显示音标；也可以下载/打开文件夹。

本机已预装本地引擎（数据目录：`~/Library/Application Support/dsh-desktop/harness/english-voice`）。

## 数据放在哪

- 音频：资料目录（默认 `~/Documents/英语口语音频`），每条一个文件夹：
  ```
  2026-11-07_2230_learning-english-is-a-journey/
  ├── full.mp3
  ├── audio/001.mp3 … 00N.mp3
  └── meta.json
  ```
- 插件配置：`dshHomePath('english-voice')/state.json`（资料目录、默认音色、默认语速）。
- 模型与 Python 环境：同一数据目录下的 `engine/`。
- 卸载插件不会删除用户音频。

## Agent 工具

同一套能力也注册成工具，可以在对话里直接调用：

- `english_voice_generate` — 单人朗读（返回 jobId）
- `english_voice_dialogue` — 多人对话：`script` 每行 `A: ...`，`speakers` 可指定 `A=af_heart, B=am_michael`
- `english_voice_status` — 轮询进度/结果
- `english_voice_list` / `english_voice_get` — 查看历史与逐句文本
- `english_voice_voices` — 引擎与音色列表
- `english_voice_set_library` — 设置资料目录（只接受用户给出的已存在目录）
- `english_voice_guide` — 使用说明

## 边界

- 只朗读用户提供或确认过的文本；不自动把中文翻译成英文后发布。
- 多人对话要求每个角色使用不同音色；同一段对话里引擎统一（Kokoro / Edge / say）。
- 本机已启用 fp32 模型：Intel CPU 上约 0.5× 实时（10 秒音频约 5–6 秒）；若只有 int8 模型则约 1.5–2× 实时。长文本请耐心等待，Edge 引擎基本是实时的。
- 在线引擎需要联网，不上传文本以外的内容；本地引擎完全离线。
- 生成内容仅供学习使用，发布前仍需自行复核版权与准确性。

## 开发

```bash
node --check lib/index.js && node --check lib/engine.js && node --check lib/client.js
node scripts/selftest.mjs            # 数据/引擎自检
./scripts/setup_engine.sh            # 安装或修复本地引擎
pnpm pack                            # 产出可安装的 .tgz
```

结构：

```
lib/index.js         Host：HTTP 接口、文件读写、任务队列、Agent 工具、Skill
lib/engine.js        引擎管理：Python 常驻 worker、ffmpeg 转码、能力探测
lib/engine_worker.py Python 端：Kokoro / Edge / say 合成、切句、拼接
lib/client.js        客户端面板（单文件模块，左侧栏 + 主面板）
data/voices.json     引擎、音色、示例文本目录
scripts/setup_engine.sh  本地 Kokoro 环境安装脚本
```
