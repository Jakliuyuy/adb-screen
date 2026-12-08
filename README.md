# ADB Screen

**ADB Screen** 是一款面向 Windows 64 位的现代桌面端 Android 投屏与设备管理客户端，基于 **Tauri v2 + Rust + React 19 + TypeScript** 构建，采用 **Apple Liquid Glass (macOS 26 HIG)** 视觉语言，深度封装官方 **scrcpy v5.0.1** 与 **ADB**。

**ADB Screen** is a modern Windows 64-bit desktop GUI wrapper for official **scrcpy v5.0.1** and **ADB**, built with **Tauri v2**, **Rust**, and **React 19** in an **Apple Liquid Glass** interface.

---

## 核心特性 / Features

- **多设备中心与无线连接 / Device Center & Wireless ADB**
  - 自动/手动刷新 USB、Wi-Fi、模拟器设备，并行采集型号、Android 版本、SDK、分辨率、电量与 Wi-Fi IP。
  - 支持 **有线一键转无线 (USB → Wi-Fi)**、`Android 11+` **无线配对 (`adb pair`)**、`IP:Port` 直连与历史记录。
  - 支持多设备并行投屏、自定义设备别名、设备专属预设绑定及活动会话实时计时/独立停止。
- **完整支持 scrcpy v5.0.1 新特性 / Full scrcpy v5.0.1 Coverage**
  - **画质与解码**：分辨率、帧率（高刷 120fps+）、码率、`H.264 / H.265 / AV1`、自定义编码器查询、`--hwdec`（含 Windows `d3d11va`）、`--min-size-alignment`、`--ignore-video-encoder-constraints`、`--no-downsize-on-error`、裁剪、捕获/显示方向与录制（`mp4/mkv/opus/flac/wav`）。
  - **音频与复制**：`output / playback / mic / voice-call` 音源、`--audio-dup` 手机电脑双端同步发声、`Opus / AAC / FLAC / RAW` 编码与缓冲调节。
  - **虚拟屏与应用启动**：`--new-display` 独立虚拟屏、`--flex-display` 窗口拉伸自适应分辨率、`--render-fit`、`--display-ime-policy`、虚拟屏装饰/内容保留开关、以及应用列表查询 (`--list-apps`) 与 `--start-app` 一键启动。
  - **操控、电源、摄像头与 OTG**：`SDK / UHID / AOA` 键鼠手柄、`--keep-active`、息屏防休眠、无边框/置顶/解除比例锁定、摄像头投屏 (`--video-source=camera` + `--list-cameras`)，以及免 ADB 的纯 USB HID **OTG 模式 (`--otg`)**。
  - 内置 scrcpy v5.0.1 参数冲突保护（如自动规避 `--flex-display` 与 `--crop`/`--no-control`、`--new-display` 与 `--display-id`、`--camera-id` 与 `--camera-facing`、`--audio-dup` 与非 `playback` 音源冲突）。
- **工具箱、预设与实时日志 / Toolbox, Presets & Live Logs**
  - 原生文件拖放与选择：`.apk` 自动安装 (`adb install -r`)，其他文件推送到自定义目录（默认 `/sdcard/Download/`）。
  - 一键无损 PNG 截屏 (`adb exec-out screencap -p`) 并直接打开保存目录。
  - 5 套内置预设（*均衡日常*、*高帧游戏 120fps*、*低延迟办公*、*弹性桌面虚拟屏*、*省流无线*）及完整自定义预设管理。
  - 实时分离流式日志 (`stdout / stderr / system`)、实时连接延迟 (ADB RTT) 与帧率 (`--print-fps`) 监控、投屏窗口标题栏悬浮彩色延迟与曲线条，以及底部实时命令预览栏。
- **无黑窗 & 系统托盘 / Zero Console Flash & System Tray**
  - Windows 下所有 `adb.exe` / `scrcpy.exe` 子进程统一启用 `CREATE_NO_WINDOW (0x08000000)`，杜绝命令行黑框闪烁。
  - 支持关闭窗口最小化到托盘、托盘快速投屏/一键停止全部会话，真实退出时自动清理所有由本软件启动的 `scrcpy.exe` 子进程，并按配置决定是否保留 ADB 守护进程（默认保留）。

---

## 安装版与便携版 / Installed vs Portable Mode

ADB Screen 提供两种开箱即用的 Windows x64 分发形态（均内置完整官方 `scrcpy-win64-v5.0.1`）：

| 分发形态 / Mode | 产物文件 / Artifact | 判定方式 / Detection | 配置与媒体存储位置 / Storage Path |
| --- | --- | --- | --- |
| **NSIS 安装版 / Installer** | `ADB-Screen_1.0.3_x64-setup.exe` | 无 `portable.flag` | `%APPDATA%\com.adbscreen.app\config.json`<br>`Videos\ADB Screen` & `Pictures\ADB Screen` |
| **绿色便携版 / Portable** | `ADB-Screen_1.0.3_win64-portable.zip` | 同目录存在 `portable.flag` | `<程序目录>\data\config.json`<br>`<程序目录>\data\recordings` & `screenshots` |

---

## 本地开发与构建 (Windows) / Development & Build

### 前置依赖 / Prerequisites

- **Windows 10 / 11 (x64)** + WebView2 Runtime（Windows 11 默认自带）
- **Node.js 22+** & **Rust stable (`x86_64-pc-windows-msvc`)**
- **PowerShell 7 (`pwsh`)** 或 Windows PowerShell 5.1

### 1. 准备官方 scrcpy v5.0.1 二进制 / Fetch & Verify scrcpy v5.0.1

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass -File ./scripts/prepare-scrcpy.ps1
```

该脚本会自动下载（或复用本地已有的）官方 `scrcpy-win64-v5.0.1.zip`，严格校验 SHA-256：
```text
b12a2c4ee8be317422451fc7dcf8ee20a71b5ea7ef9ad73ddd825a25316227a5
```
并将全部 16 个官方文件解压至 `src-tauri/resources/scrcpy/`。

### 2. 安装前端依赖并启动开发模式 / Run in Dev Mode

```powershell
npm install
npx tauri dev
```

### 3. 运行类型检查与 Rust 单元测试 / Run Checks & Tests

```powershell
npx tsc --noEmit
cargo test --manifest-path src-tauri/Cargo.toml --workspace
```

### 4. 构建 Windows NSIS 安装包 / Build Release Installer

```powershell
npx tauri build --bundles nsis
```

---

## GitHub Actions 自动化构建与发布 / Automated CI & Releases

仓库内置 [`.github/workflows/build-windows.yml`](.github/workflows/build-windows.yml)：

- 每次推送到 `main` 分支、发起 PR 或手动触发 `workflow_dispatch` 时，在 `windows-latest` 上自动执行：
  1. 下载并 SHA-256 校验官方 `scrcpy-win64-v5.0.1.zip`
  2. `npm ci` + `npx tsc --noEmit` + `cargo test --workspace`
  3. `npx tauri build --bundles nsis`
  4. 自动封装 **NSIS 安装包**、**Portable 便携版 ZIP**（含 `ADB Screen.exe`、`portable.flag`、`scrcpy/`）以及 `SHA256SUMS.txt` 并上传为 Workflow Artifact
- 推送形如 `v1.0.0` 的 Git Tag 时，额外自动创建 GitHub Release 并附带上述全部产物。

---

## 项目结构 / Project Structure

```text
├── src/                               # React 19 + TypeScript Apple Liquid Glass 前端
├── src-tauri/
│   ├── Cargo.toml                     # Cargo Workspace + Tauri v2 主工程
│   ├── tauri.conf.json                # 窗口、图标、资源打包与 NSIS 配置
│   ├── capabilities/default.json      # Tauri v2 窗口与对话框权限
│   ├── core/                          # 纯 Rust 核心库（模型、scrcpy 参数构建器、解析器、路径解析与单元测试）
│   └── src/                           # Tauri 后端（ADB/scrcpy 进程管理、流式日志、托盘、双模式配置）
├── scripts/prepare-scrcpy.ps1         # 官方 scrcpy v5.0.1 下载、SHA-256 校验与解压脚本
└── .github/workflows/build-windows.yml
```

---

## 致谢与许可 / Attribution

- 内置投屏核心来自官方 [Genymobile/scrcpy](https://github.com/Genymobile/scrcpy) (`v5.0.1`, Apache License 2.0)。
- 桌面框架基于 [Tauri v2](https://v2.tauri.app/)。
