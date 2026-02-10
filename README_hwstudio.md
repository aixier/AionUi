# desktop/ — HW Studio 桌面应用

> 基于 AionUi 二次开发的 Electron 桌面应用。
> 用户的**唯一安装入口**：双击安装 → 插线 → 对话 → 设备工作。
> 零命令行、零驱动安装、零环境配置。

## 为什么需要桌面应用

|          | 没有桌面应用（命令行）                             | 有桌面应用（HW Studio） |
| -------- | -------------------------------------------------- | ----------------------- |
| 安装     | npm install + claude code + 驱动 + MCP 配置（5步） | **双击安装包（1步）**   |
| 配网     | 终端输入串口命令                                   | **对话框输入 WiFi**     |
| 设备状态 | JSON 文本输出                                      | **可视化面板**          |
| 数据查看 | 命令行数字                                         | **实时图表**            |
| 脚本编辑 | 外部编辑器 + 命令行推送                            | **内置 Monaco 编辑器**  |
| 目标用户 | 开发者                                             | **任何人**              |

## 基于 AionUi 复用的能力

AionUi（D:\work\AionUi）是成熟的 Electron 桌面 AI 聊天应用（Apache-2.0）。

| 能力                             | AionUi 已有          | HW Studio 需新增    |
| -------------------------------- | -------------------- | ------------------- |
| Electron 37 跨平台框架           | 已有                 | -                   |
| React 19 + Arco Design UI        | 已有                 | -                   |
| ACP 协议（集成 Claude Code CLI） | 已有                 | -                   |
| MCP Protocol 集成                | 已有                 | -                   |
| 跨平台安装器（NSIS/DMG/DEB）     | 已有                 | -                   |
| 多语言（中/英/日/韩）            | 已有                 | -                   |
| SQLite 本地存储                  | 已有                 | -                   |
| WebSocket 实时通信               | 已有                 | -                   |
| Telegram Bot 推送                | 已有（grammy）       | 直接复用            |
| 桌面通知                         | 已有（Electron API） | 直接复用            |
| WebView 内嵌                     | 已有（BrowserView）  | 直接复用            |
| 设备管理面板                     | -                    | 新增                |
| 传感器数据仪表盘                 | -                    | 新增                |
| USB 驱动捆绑 + 静默安装          | -                    | 新增                |
| 串口管理（设备自动检测）         | -                    | 新增                |
| 固件烧录集成（esptool）          | -                    | 新增                |
| 脚本编辑器（硬件专用模板）       | -                    | 新增                |
| 通知中心（多渠道统一管理）       | -                    | 新增（复用 grammy） |
| 局域网智能家居发现               | -                    | 新增                |
| 智能家居桥接控制                 | -                    | 新增                |

**预估**：~65% 复用，~35% 新增开发。

## 安装包捆绑内容

```
HW-Studio-Setup.exe (Windows, ~120MB)
├── Electron 运行时              (~80MB)
├── USB 串口驱动                 (~5MB)
│   ├── cp210x/                  Silicon Labs CP210x
│   └── ch340/                   WCH CH340/CH341
├── esptool                      (~10MB, 固件烧录工具)
├── 预编译 HW-OS 固件            (~1MB)
│   ├── esp32s3-n16r8.bin
│   └── esp32s3-n8r8.bin
├── MCP Servers（内嵌）          (~5MB)
│   ├── device-mcp
│   └── sensor-mcp
└── Skills 模板                  (~100KB)
```

## 用户首次使用流程

```
1. 下载 HW-Studio-Setup.exe（或 .dmg / .deb）
   ↓
2. 双击安装（静默安装 USB 驱动）
   ↓
3. 打开 HW Studio
   ↓
4. 插入基座设备 USB 线
   → 应用自动检测到 ESP32 设备
   → 弹出提示："检测到新设备，是否初始化？"
   ↓
5. 点击"初始化"
   → 自动烧录 HW-OS 固件
   → 对话引导配 WiFi："你的 WiFi 名称和密码是？"
   ↓
6. 说"帮我做一个温度计"
   → AI 生成 config.json
   → 自动推送到设备
   → 设备开始工作，屏幕显示温度 + 角色表情
   ↓
7. 拔掉 USB 线
   → 设备 WiFi 独立运行
   → HW Studio 通过 WiFi 继续通信
```

## 目录结构

```
desktop/
├── README.md                      # 本文件
├── package.json                   # Electron + React 依赖
├── electron-builder.yml           # 安装包构建配置（NSIS/DMG/DEB）
├── forge.config.ts                # Electron Forge 配置
├── src/
│   ├── index.ts                   # Electron 主进程入口
│   ├── preload.ts                 # 预加载脚本（IPC 桥接）
│   ├── renderer/                  # React 前端
│   │   ├── App.tsx                # 根组件
│   │   ├── pages/
│   │   │   ├── Chat.tsx           # AI 对话页（主入口，复用 AionUi）
│   │   │   ├── DevicePanel.tsx    # 设备管理面板
│   │   │   ├── Dashboard.tsx      # 传感器数据仪表盘
│   │   │   ├── SmartHome.tsx      # 局域网智能家居面板（新增）
│   │   │   ├── NotifySettings.tsx # 通知中心设置（新增）
│   │   │   └── ScriptEditor.tsx   # 脚本编辑器 Monaco
│   │   └── components/
│   │       ├── DeviceStatus.tsx   # 设备状态卡片
│   │       ├── SensorChart.tsx    # 传感器实时图表
│   │       ├── ModuleList.tsx     # 无线模块列表
│   │       ├── SmartDeviceCard.tsx # 局域网智能设备卡片（新增）
│   │       ├── NotifyChannel.tsx  # 通知渠道配置项（新增）
│   │       ├── WifiSetup.tsx      # WiFi 配网对话框
│   │       └── FirmwareFlash.tsx  # 固件烧录进度
│   ├── services/
│   │   ├── serial-bridge.ts       # 串口管理（serialport 库封装）
│   │   ├── driver-installer.ts    # USB 驱动检测 + 静默安装
│   │   ├── mcp-embedded.ts        # 内嵌 MCP Server 生命周期管理
│   │   ├── device-detector.ts     # ESP32 设备自动检测（VID/PID）
│   │   ├── firmware-flasher.ts    # esptool 封装（烧录 HW-OS）
│   │   ├── lan-discovery.ts       # 局域网智能家居设备发现（新增）
│   │   ├── notify-center.ts       # 通知中心（多渠道统一管理）（新增）
│   │   └── smarthome-bridge.ts    # 智能家居桥接控制（新增）
│   └── agent/
│       └── acp-hw-adapter.ts      # ACP 协议硬件扩展（设备事件→对话）
├── drivers/                       # 捆绑的 USB 串口驱动
│   ├── cp210x/                    # Silicon Labs CP210x
│   │   ├── CP210xVCPInstaller_x64.exe
│   │   └── silabser.inf
│   ├── ch340/                     # WCH CH340/CH341
│   │   ├── CH341SER.EXE
│   │   └── ch341ser.inf
│   └── install.ps1                # Windows 驱动静默安装脚本
├── bundled/                       # 捆绑的工具
│   ├── esptool/                   # esptool（PyInstaller 打包，免装 Python）
│   └── firmware/                  # 预编译 HW-OS 固件
│       ├── esp32s3-n16r8.bin
│       └── esp32s3-n8r8.bin
└── tests/
    ├── serial-bridge.test.ts
    └── device-detector.test.ts
```

## 技术栈

| 项       | 选择                      | 说明                              |
| -------- | ------------------------- | --------------------------------- |
| 框架     | Electron 37               | 基于 AionUi，跨平台桌面           |
| 前端     | React 19 + Arco Design    | AionUi 已有 UI 组件库             |
| AI 集成  | ACP 协议                  | 自动检测 Claude Code CLI          |
| MCP      | @modelcontextprotocol/sdk | 内嵌 device-mcp + sensor-mcp      |
| 串口     | serialport                | Node.js 串口库，Electron 兼容     |
| 图表     | ECharts / Chart.js        | 传感器数据可视化                  |
| 编辑器   | Monaco Editor             | 脚本编辑（VS Code 同款）          |
| 安装器   | electron-builder          | NSIS(Win) / DMG(Mac) / DEB(Linux) |
| 数据库   | SQLite (better-sqlite3)   | 本地存储对话历史和设备数据        |
| Telegram | grammy                    | AionUi 已集成，直接复用           |
| 米家控制 | miio                      | 局域网直接控制小米/Aqara 设备     |
| MQTT     | mqtt.js                   | 通用 IoT 设备控制                 |
| 设备发现 | bonjour/mdns + miio       | 局域网智能设备自动扫描            |

## 关键服务说明

### serial-bridge.ts — 串口管理

- 自动扫描系统串口，通过 VID/PID 识别 ESP32 设备
- 管理串口连接生命周期（打开/关闭/重连）
- 提供统一接口给 MCP Server 使用
- 设备插拔事件通知

### driver-installer.ts — 驱动管理

- 检测系统是否已安装 USB 串口驱动
- 首次运行时静默安装捆绑的驱动（需管理员权限）
- Windows: 调用 `pnputil` 或驱动安装程序
- macOS/Linux: 通常不需要额外驱动（系统内置）

### mcp-embedded.ts — 内嵌 MCP Server

- 在 Electron 主进程中启动 device-mcp 和 sensor-mcp
- 通过 stdio 管道与 Claude Code 通信
- 管理 MCP Server 生命周期（启动/停止/重启）
- 错误监控和自动恢复

### device-detector.ts — 设备检测

- 监听 USB 设备插拔事件
- 识别 ESP32-S3 (VID: 0x303A, PID: 0x1001) 和常见 USB-UART 芯片
- 新设备插入时弹出初始化引导
- 维护已知设备列表

### lan-discovery.ts — 局域网智能家居发现（ADR-011）

- HW Studio 启动时自动扫描局域网智能设备
- 支持协议：mDNS（HomeAssistant/ESPHome）、miio（米家/Aqara）、MQTT、SSDP/UPnP
- 发现结果展示在「智能家居面板」
- AI 对话时可直接引用已发现设备（"检测到你家有米家窗帘-阳台"）
- 定期后台刷新设备在线状态

### notify-center.ts — 通知中心（ADR-011）

- 统一管理所有通知渠道的密钥和配置
- 渠道列表：
  | 渠道 | 库 | 说明 |
  |------|---|------|
  | 桌面通知 | Electron Notification | 默认开启，零配置 |
  | Telegram | grammy（AionUi 已有） | 应用内扫码绑定 |
  | 微信（Server酱） | HTTP POST | 应用内 WebView 引导注册 |
  | iOS（Bark） | HTTP POST | 应用内输入 Device Key |
  | 邮件 | nodemailer | 应用内输入邮箱+SMTP |
- 原则：**所有配置在应用内完成**，用户不需要打开浏览器
- 通知测试：配置后一键发送测试通知

### smarthome-bridge.ts — 智能家居桥接（ADR-011）

- 将局域网发现的智能设备注册到 config.json 的 `integrations.smarthome`
- 通过 HW-OS 的 `hwos.outputs.smarthome()` API 暴露给用户脚本
- 支持控制：
  | 协议 | 控制方式 | 覆盖设备 |
  |------|---------|---------|
  | miio | 局域网 UDP 直控 | 小米/Aqara（窗帘、灯、插座、空调伴侣） |
  | MQTT | Broker publish | 任何 MQTT 设备 |
  | HA REST | HTTP API 调用 | HomeAssistant 管理的所有设备 |
- 基座设备通过 WiFi HTTP 发送控制指令给 HW Studio，HW Studio 转发到目标设备
- 或基座设备直接通过局域网控制（miio/MQTT，无需 HW Studio 中转）

## MVP 优先级

| 功能                        | 优先级 | 说明                   |
| --------------------------- | ------ | ---------------------- |
| AI 对话（复用 AionUi）      | P0     | 核心入口，直接复用     |
| 设备自动检测 + 初始化       | P0     | 首次使用体验           |
| USB 驱动捆绑安装            | P0     | 消除技术门槛           |
| WiFi 配网对话框             | P0     | 首次配网               |
| 桌面通知                    | P0     | 零配置，装了就能收通知 |
| 设备状态面板                | P1     | 可视化设备信息         |
| 传感器数据图表              | P1     | 数据可视化             |
| 通知中心（Telegram + 微信） | P1     | 多渠道推送             |
| 局域网智能家居发现          | P1     | 自动发现米家/HA 设备   |
| 智能家居桥接控制            | P1     | 感知→决策→控制闭环     |
| 脚本编辑器                  | P2     | 进阶用户               |
| 固件 OTA 更新               | P2     | 远程升级               |
