<p align="center">
  <img src="resources/icons/listen-english.png" width="104" height="104" alt="听懂口语应用图标">
</p>

<h1 align="center">听懂口语</h1>

<p align="center"><strong>把你爱看的英文视频，变成一节可以反复练的听力课。</strong></p>

<p align="center">Windows 与 macOS 桌面应用 · 免费无广告 · 学习数据保存在本机</p>

<p align="center">
  <strong><a href="https://gitee.com/browin430/understanding-english/releases/download/v0.5.19/LinguaLoop-Setup-Gitee.exe">⬇ 下载 Windows 版</a></strong> ·
  <strong><a href="https://gitee.com/browin430/understanding-english/releases/download/v0.5.19-mac/LinguaLoop-Setup-Gitee-mac.dmg">⬇ 下载 Mac M 芯片版</a></strong>
</p>

<p align="center">
  <a href="#-快速开始">快速开始</a> ·
  <a href="#-功能一览">功能一览</a> ·
  <a href="#-源码与构建">源码与构建</a> ·
  <a href="#-演示视频">演示视频</a>
</p>

## 安装包下载

| 系统 | Gitee | GitHub 完整安装包 |
| --- | --- | --- |
| **Windows 64 位** | [Windows 安装助手](https://gitee.com/browin430/understanding-english/releases/download/v0.5.19/LinguaLoop-Setup-Gitee.exe) | [Windows `.exe`](https://github.com/Browin430/-/releases/download/v0.5.19/LinguaLoop-Setup-0.5.19.exe) |
| **macOS 13+ · Apple M 系列芯片** | [Mac 安装助手 `.dmg`](https://gitee.com/browin430/understanding-english/releases/download/v0.5.19-mac/LinguaLoop-Setup-Gitee-mac.dmg) | [Mac M 芯片完整 `.dmg`](https://github.com/Browin430/-/releases/download/v0.5.19-mac/LinguaLoop-0.5.19-mac-arm64.dmg) |

- **Windows** · 下载后双击 `.exe`。Gitee 助手会从 Gitee 下载并校验完整安装包。
- **Mac M 芯片** · 点击链接直接下载。用 Gitee 时，打开下载的 `.dmg`，双击「安装听懂口语」，再点「下载并打开安装包」。用 GitHub 时，直接打开下载的完整 `.dmg`。最后把「听懂口语」拖到「应用程序」。[Gitee 下载专区](https://gitee.com/browin430/understanding-english-downloads)
- **Mac 提示「Apple 无法检查是不是包含恶意软件」** · 当前版本尚未完成 Apple 公证。确认文件来自上述下载链接，并与发行页的校验值一致后，先尝试打开 App，再到「系统设置 → 隐私与安全性」底部，点这个 App 对应的「仍要打开」，然后确认。使用 Gitee 安装助手时，提示可能先出现在「安装听懂口语」，也可能出现在安装后的「听懂口语」。[Apple 官方说明](https://support.apple.com/zh-cn/102445) · [macOS 发行说明和 SHA-256](https://gitee.com/browin430/understanding-english/releases/tag/v0.5.19-mac) · [Windows 发行说明](https://gitee.com/browin430/understanding-english/releases/tag/v0.5.19)

<a href="docs/images/dictation.jpg">
  <img src="docs/images/dictation.jpg" width="100%" alt="听懂口语的完整练习界面，左边是视频，右边是听写框、正确答案和中文释义">
</a>

当一整段英语快得跟不上，先把它拆成一句一句。听完当前句，视频会停下来。敲下你听到的原话，再核对拼写、看释义，把实用表达收藏到单词本。下次打开课程可以接着练。

## 🚀 快速开始

1. **安装听懂口语。** 在[安装包下载](#安装包下载)选择适合自己系统的安装包。也可以[从源码运行](#-源码与构建)。
2. **先试练一课。** 首页的《监狱生存挑战，每待一天给你1万美金》已随应用提供，开箱即可离线练习。
3. **换成自己喜欢的材料。** 在应用里用手机 B 站扫码登录，再粘贴视频链接。也可以选择「导入本地视频」并生成英文字幕。
4. **听一句，写一句。** 句末自动暂停。听漏了就重听，写完后检查。想记住一句话，点练习区右上角的星标。

## ✨ 功能一览

### 导入视频，自动拆成句子

[![听懂口语首页，可粘贴 B 站链接或选择本地视频](docs/images/home.jpg)](docs/images/home.jpg)

- **B 站导入** · 支持扫码登录、多分 P 选集和首页推荐频道。开始导入后可继续浏览其他页面。
- **本地导入** · 支持 MP4、WebM、MKV、MOV、M4V，由本机语音转写生成带时间轴的英文字幕。
- **字幕与对齐** · B 站来源依次尝试人工英文字幕、B 站自动英文字幕、本机语音转写和画面字幕 OCR。应用按句组织练习，并尽可能用原声校准句子的起止时间。
- **本地视频库** · 课程入库后可以继续上次的学习进度，也可以删除不再需要的课程。内置示例支持离线练习，删除后不会自动加回。

### 一听一写，想裸听就收起原片字幕

[![通过拖动播放器底部手柄调整原片字幕遮挡](docs/images/subtitle-mask.jpg)](docs/images/subtitle-mask.jpg)

- **逐句听写** · 句末自动暂停，输入后核对拼写。可以显示正确答案、跳过或继续到下一句。
- **重听与变速** · 支持 0.75× 至 1.25× 的播放档位、1 至 3 次重复播放，以及答对后自动推进。
- **可调字幕遮挡** · 把播放器底部手柄向上拖，按需盖住原片字幕。拖到底即可收起。
- **三档拼写检查** · 严格要求 100%，正常要求超过 80%，宽松达到 60% 即可通过。默认使用正常档。

| 快捷键 | 操作 |
| --- | --- |
| <kbd>Space</kbd> | 播放或暂停 |
| <kbd>R</kbd> | 重听当前句 |
| <kbd>Enter</kbd> | 在答案框检查拼写 |
| <kbd>Tab</kbd> | 在答案框显示或隐藏答案 |
| <kbd>↑</kbd> / <kbd>↓</kbd> | 切换上一句或下一句 |
| <kbd>Esc</kbd> | 收起答案 |

播放、重听和切句快捷键在焦点离开输入框时生效。

### 随手查词、收藏表达，问懂它为什么这么说

| 点词查释义与短语收藏 | 结合原句向 AI 助教提问 |
| :---: | :---: |
| [![选择 pool 和 table，将它们作为短语收藏](docs/images/vocabulary.jpg)](docs/images/vocabulary.jpg) | [![在练习页询问 pool table 的语境，画面为示例回答](docs/images/assistant.jpg)](docs/images/assistant.jpg) |

- **句子翻译** · 优先显示视频原有的中文字幕。准备本地翻译模型后，英文句子和短语可以离线翻译。
- **选词与收藏** · 显示答案后点选一个词或多个词。应用按原句顺序组合所选内容，可以编辑中文释义，再把单词或整条短语连同语境存入单词本。
- **AI 英语助教** · 支持在当前句下追问，也可从侧栏单独打开。应用接入 DeepSeek V4.1 Flash，需联网并在设置里填写自己的 DeepSeek API Key。调用费用由 DeepSeek 账户承担。截图为示例问答。

### 复习、导出词表，用手机接着学

| 收藏句子，回到原视频再听 | 搜索单词本，一键导出 TXT |
| :---: | :---: |
| [![复习页显示收藏的原句和来源课程](docs/images/review.jpg)](docs/images/review.jpg) | [![单词本显示词组、释义和原句，右上角可导出 TXT](docs/images/wordbook.jpg)](docs/images/wordbook.jpg) |

- **句子复习** · 星标整句后，可以在「复习」里回到原视频的对应位置，也可以快速移除收藏。
- **单词本** · 按英文或中文搜索，找回词义和原句，管理自己收藏的单词和短语。
- **导入墨墨背单词** · 在「复习」或「单词本」一键导出 TXT，每行一个词或短语。将词表粘贴到墨墨的云词本后，就能在手机上安排复习。[墨墨云词本使用说明](https://memodocs.maimemo.com/docs/QKUlwb6qTiLtzvk49BGc1ZVFnqg)

### 查看学习趋势，设置自己的练习方式

| 学习统计（演示数据） | 播放、听写和外观设置 |
| :---: | :---: |
| [![学习统计页展示累计学习句子和每周趋势](docs/images/statistics.jpg)](docs/images/statistics.jpg) | [![设置页展示头像、主题、播放速度和拼写严格程度](docs/images/settings.jpg)](docs/images/settings.jpg) |

- **学习记录** · 支持按周、按月切换趋势，点选日期查看明细。按北京时间统计，当天答对同一句只计一次，跳过的句子不计数。当前桌面端的练习会累积句子统计。
- **个性化** · 支持浅色、深色和跟随系统主题。可修改用户名、挑选预设头像或上传自己的图片。
- **课程存储** · 可从「设置 → 存储」打开当前课程目录，或将视频、字幕和进度搬到新的空文件夹。应用在校验副本后切换到新目录。[视频库界面](docs/images/library.jpg)

## 🔒 数据与隐私

课程、收藏、学习统计和个人设置保存在这台电脑上。默认应用数据目录为 Windows 的 `%APPDATA%\lingualoop` 或 macOS 的 `~/Library/Application Support/lingualoop`，课程可搬到自选位置。应用无需注册项目账号，也没有自建学习数据服务器。B 站导入和 DeepSeek 助教会连接各自的服务，使用助教时会发送问题及相关上下文。DeepSeek 密钥经系统加密保存在本机。[本地数据与统计规则](docs/local-data.md)

## 🛠 源码与构建

环境为 Windows 或 macOS、Node.js 24 和 npm。打包或准备翻译模型也需要 Python 3.12。桌面应用基于 Electron、React 和 TypeScript。

项目自有源码采用 [MIT 许可证](LICENSE)。第三方依赖、模型及示例视频和图片遵循各自的许可与权利归属。[Gitee 源码仓库](https://gitee.com/browin430/understanding-english) · [GitHub 源码仓库](https://github.com/Browin430/-)

```powershell
git clone https://gitee.com/browin430/understanding-english.git lingualoop
Set-Location lingualoop
npm ci
npm run check
npm run dev
```

使用 Electron 窗口体验本地文件、播放和原生功能。Vite 开发服务地址为 `http://127.0.0.1:5173`。

<details>
<summary><strong>准备导入和翻译依赖，构建 Windows 安装包</strong></summary>

1. 将官方发行版的 `yt-dlp.exe`、`ffmpeg.exe` 和 `ffprobe.exe` 放入 `resources/bin/`。
2. 安装依赖后运行下方脚本，分别准备本机转写和翻译资源。
3. 运行 `npm run dist` 生成 NSIS 安装包。打包脚本也会检查并准备 Whisper 和翻译资源，输出目录为 `release/`。

```powershell
npm run prepare:whisper
npm run prepare:translation
npm run dist
```

| 路径 | 内容 |
| --- | --- |
| src/ | 桌面界面、逐句练习、收藏、统计 |
| electron/ | 视频和字幕处理、本地数据、DeepSeek 调用、桌面窗口 |
| scripts/ | 离线转写与翻译资源准备 |
| resources/sample-lesson/ | 随应用提供的离线示例课程 |
| docs/ | 功能说明、实机截图和演示视频 |

</details>

<details>
<summary><strong>构建 macOS 安装包</strong></summary>

在 Apple M 系列芯片的 Mac 上准备 Python 3.12、CMake 和 Xcode 命令行工具，运行 `npm ci` 后执行 `npm run dist:mac`。构建会准备本机转写、翻译和字幕识别组件，再生成 `release/` 目录内的 ARM64 `.dmg`。

</details>

[短语收藏说明](docs/phrase-collection.md) · [反馈问题](https://github.com/Browin430/-/issues)

## 🎬 演示视频

[![点击观看《听懂口语》演示视频](docs/images/demo-poster.jpg)](https://gitee.com/browin430/understanding-english/releases/download/v0.5.19/lingualoop-demo.mp4)

**1 分 14 秒 · 1080p** · 从导入完整视频，到逐句听写、重听、收藏和手机复习。

[Gitee 下载 MP4](https://gitee.com/browin430/understanding-english/releases/download/v0.5.19/lingualoop-demo.mp4) · [GitHub 打开或下载 MP4](https://raw.githubusercontent.com/Browin430/-/main/docs/media/lingualoop-demo.mp4)

配乐为 Kevin MacLeod 的《Life of Riley》，已节选和混音。[配乐来源](https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1400054) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
