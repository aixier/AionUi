# PSM-01: Electron 进程架构

> 层级：PSM（平台相关模型）
> 技术：Electron 37 + Node.js 22（基于 AionUi v1.7.9 二开）
> 追溯：EA → AS（应用服务）→ UC（用例）
> 基线：AionUi 代码已 clone，hw-studio 分支

## Electron 进程模型总览

```
┌─────────────────────────────────────────────────────────────────────┐
│                        Main Process (主进程)                         │
│                                                                      │
│  ┌─────────────────────────────────────────────────────────────┐    │
│  │  src/index.ts — Electron 入口                                │    │
│  │                                                              │    │
│  │  app.whenReady()                                             │    │
│  │    → initializeProcess()    ← src/process/index.ts           │    │
│  │      → initStorage()        (数据库 + Bridge 初始化)          │    │
│  │      → ChannelManager.initialize()  (渠道子系统)              │    │
│  │    → createWindow()         (BrowserWindow)                   │    │
│  │    → initializeAcpDetector() (ACP 检测器)                     │    │
│  └─────────────────────────────────────────────────────────────┘    │
│                                                                      │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐              │
│  │ EA-01        │  │ EA-02        │  │ EA-03        │              │
│  │ 初始化与     │  │ IPC Bridge   │  │ Worker &     │              │
│  │ 数据库       │  │ 中心         │  │ Agent 管理   │              │
│  └─────┬────────┘  └─────┬────────┘  └─────┬────────┘              │
│        │                  │                  │                       │
│  ┌─────┴──────────────────┴──────────────────┴──────────┐           │
│  │                      服务层                            │           │
│  │                                                        │           │
│  │  ┌──────────────┐  ┌──────────────┐  ┌────────────┐  │           │
│  │  │ EA-04        │  │ EA-05        │  │ EA-06      │  │           │
│  │  │ 硬件服务组   │  │ AI/MCP服务组 │  │ 集成服务组 │  │           │
│  │  │   (新增)     │  │  (复用+扩展) │  │   (新增)   │  │           │
│  │  │              │  │              │  │            │  │           │
│  │  │ SerialBridge │  │ McpEmbedded  │  │ LanDiscov  │  │           │
│  │  │ DeviceDetect │  │ AgentManagers│  │ NotifyCtr  │  │           │
│  │  │ DriverInstl  │  │ AcpDetector  │  │ SmartHome  │  │           │
│  │  │ FirmwareFlsh │  │ ChannelMgr   │  │            │  │           │
│  │  └──────────────┘  └──────────────┘  └────────────┘  │           │
│  └────────────────────────────────────────────────────────┘           │
│                              │                                        │
│                        preload.ts                                     │
│               (contextBridge + ADAPTER_BRIDGE_EVENT_KEY)              │
│                              │                                        │
├──────────────────────────────┼────────────────────────────────────────┤
│                              │                                        │
│                      Renderer Process (渲染进程)                      │
│                                                                      │
│  ┌───────────────────────────────────────────────────────────────┐   │
│  │  React 19 + Arco Design + React Router (HashRouter)           │   │
│  │                                                                │   │
│  │  Pages: /guid, /conversation/:id, /settings/*, /login         │   │
│  │  HW新增: /device, /dashboard, /smarthome, /notify-settings    │   │
│  │  (详见 PSM-02)                                                 │   │
│  └───────────────────────────────────────────────────────────────┘   │
└──────────────────────────────────────────────────────────────────────┘
```

## AionUi 实际源码目录结构

```
src/
├── index.ts                    # Electron 主入口（app.whenReady → initializeProcess → createWindow）
├── preload.ts                  # contextBridge 暴露 electronAPI（单通道代理模式）
│
├── common/                     # 共享模块
│   ├── ipcBridge.ts            # ★ 所有 IPC 通道定义（bridge.buildProvider / buildEmitter）
│   ├── storage.ts              # ConfigStorage / ChatStorage
│   ├── chatLib.ts              # 消息类型定义
│   └── ...
│
├── adapter/                    # 平台适配层
│   ├── main.ts                 # initMainAdapterWithWindow()
│   ├── browser.ts              # Web 环境适配
│   └── constant.ts
│
├── process/                    # 主进程业务逻辑
│   ├── index.ts                # initializeProcess() → initStorage() + ChannelManager
│   ├── initStorage.ts          # 数据库初始化 + 迁移
│   ├── initBridge.ts           # import bridge/index.ts 触发 initAllBridges()
│   ├── WorkerManage.ts         # Worker 线程管理
│   │
│   ├── bridge/                 # IPC Bridge 实现（20 个已有 + 8 个新增）
│   │   ├── index.ts            # initAllBridges() 统一初始化
│   │   ├── conversationBridge.ts
│   │   ├── acpConversationBridge.ts
│   │   ├── ...                 # 共 20 个 AionUi bridge
│   │   ├── hwDeviceBridge.ts   # ← HW Studio 新增
│   │   ├── hwSensorBridge.ts   # ← HW Studio 新增
│   │   └── ...
│   │
│   ├── database/               # SQLite 数据库层
│   │   ├── index.ts            # HwStudioDatabase 类
│   │   ├── schema.ts           # 建表（users, conversations, messages）
│   │   ├── migrations.ts       # v1~v8 迁移（v9 为 HW Studio 新增）
│   │   ├── types.ts            # 行类型定义
│   │   └── StreamingMessageBuffer.ts
│   │
│   ├── services/               # 主进程服务
│   │   ├── conversationService.ts
│   │   ├── conversionService.ts
│   │   ├── geminiSubscription.ts
│   │   ├── previewHistoryService.ts
│   │   └── mcpServices/        # MCP 服务管理
│   │
│   ├── task/                   # Agent 生命周期管理
│   │   ├── BaseAgentManager.ts
│   │   ├── AcpAgentManager.ts
│   │   ├── GeminiAgentManager.ts
│   │   ├── CodexAgentManager.ts
│   │   └── AcpSkillManager.ts
│   │
│   └── utils/                  # 工具函数
│       ├── zoom.ts
│       └── ...
│
├── agent/                      # Agent 协议实现
│   ├── acp/                    # ACP (Agentic Control Protocol)
│   │   ├── AcpDetector.ts      # CLI 检测
│   │   └── ...
│   ├── codex/                  # OpenAI Codex
│   └── gemini/                 # Google Gemini
│
├── channels/                   # 渠道子系统（Telegram/Slack/Discord 接入）
│   ├── index.ts                # getChannelManager()
│   ├── core/                   # 核心引擎
│   ├── gateway/                # 消息网关
│   ├── plugins/                # 插件（telegram, slack, discord）
│   ├── pairing/                # 配对认证
│   ├── agent/                  # 渠道 Agent
│   ├── actions/                # 命令处理
│   ├── utils/                  # 工具
│   └── types.ts
│
├── renderer/                   # 渲染进程 React 应用
│   ├── main.tsx                # 入口
│   ├── index.ts                # Provider 包装
│   ├── router.tsx              # HashRouter 路由定义
│   ├── layout.tsx              # 主布局（Arco Layout + 侧边栏）
│   ├── sider.tsx               # 侧边栏
│   ├── pages/                  # 页面组件
│   ├── components/             # 通用组件
│   ├── context/                # React Context
│   ├── hooks/                  # 自定义 Hooks
│   ├── services/               # 渲染进程服务
│   └── ...
│
├── webserver/                  # WebUI 模式（HTTP 服务）
├── worker/                     # Worker 线程
├── utils/                      # 通用工具
├── types/                      # 类型定义
└── shims/                      # 模块垫片
```

---

## EA-01: 初始化与数据库

**追溯**：AS-01 SetupAppService → UC-01 安装与首次启动
**实际代码**：`src/index.ts` → `src/process/index.ts` → `src/process/initStorage.ts`

### 启动流程（AionUi 实际）

```
app.whenReady()
  → handleAppReady()
    → initializeProcess()                  ← src/process/index.ts
      → initStorage()                      ← 数据库初始化 + schema + migrations
      → getChannelManager().initialize()   ← Channels 子系统
    → (模式判断)
      → isResetPasswordMode: resetPasswordCLI → app.quit()
      → isWebUIMode: startWebServer(port, allowRemote)
      → else: createWindow()               ← 桌面模式
    → initializeAcpDetector()              ← ACP CLI 检测
```

### HW Studio 扩展点

```typescript
// src/process/index.ts — 在 initializeProcess() 中追加
export const initializeProcess = async () => {
  await initStorage(); // AionUi 原有
  await getChannelManager().initialize(); // AionUi 原有

  // HW Studio 新增：
  await initHwServices(); // 初始化硬件服务（串口、设备检测等）
};
```

### 服务启动顺序

```
AionUi 已有（不修改）：
1. Database (SQLite)           ← initStorage()
2. Bridge 初始化               ← initBridge.ts → initAllBridges()
3. ChannelManager              ← channels/index.ts
4. AcpDetector                 ← agent/acp/AcpDetector.ts

HW Studio 新增（追加）：
5. DriverInstaller             ← 无依赖
6. SerialBridge                ← Database
7. DeviceDetector              ← SerialBridge
8. FirmwareFlasher             ← SerialBridge
9. McpEmbedded (HW)            ← Database
10. LanDiscovery               ← Database
11. NotifyCenter               ← Database
12. SmartHomeBridge             ← LanDiscovery, Database
```

### 复用 AionUi

| AionUi 已有                          | HW Studio 新增                              |
| ------------------------------------ | ------------------------------------------- |
| Database 初始化 (`initStorage`)      | SerialBridge                                |
| Bridge 初始化模式 (`initAllBridges`) | DeviceDetector                              |
| WorkerManage (Worker 线程管理)       | DriverInstaller                             |
| BaseAgentManager → Acp/Gemini/Codex  | FirmwareFlasher                             |
| ChannelManager (Telegram 等)         | LanDiscovery, NotifyCenter, SmartHomeBridge |
| AcpDetector (CLI 检测)               | HwAgentManager                              |

---

## EA-02: IPC Bridge 中心

**追溯**：所有 AS → 所有 UC（IPC 是主进程-渲染进程的唯一通信通道）
**实际代码**：`src/common/ipcBridge.ts`（通道定义）+ `src/process/bridge/`（处理实现）

### 通信模式（AionUi 实际实现）

AionUi 使用 `@office-ai/platform` 的 `bridge` 工具：

```typescript
import { bridge } from '@office-ai/platform';

// Provider: 请求-响应
const detect = bridge.buildProvider<DetectResponse, void>('hw.device.detect');
// 渲染进程调用: ipcBridge.hwDevice.detect.invoke()
// 主进程处理: ipcBridge.hwDevice.detect.provider(async () => { ... })

// Emitter: 事件推送
const event = bridge.buildEmitter<DeviceEvent>('hw.device.event');
// 主进程推送: ipcBridge.hwDevice.event.emit(data)
// 渲染进程监听: ipcBridge.hwDevice.event.on(callback)
```

### Bridge 模块列表

| Bridge 模块              | 职责                 | 新增/复用 | 通道数 |
| ------------------------ | -------------------- | --------- | ------ |
| conversationBridge       | 对话 CRUD、消息收发  | 复用      | ~15    |
| acpConversationBridge    | ACP 协议对话         | 复用      | ~6     |
| geminiConversationBridge | Gemini 对话          | 复用      | ~3     |
| codexConversationBridge  | Codex 对话           | 复用      | ~2     |
| applicationBridge        | 应用管理             | 复用      | ~6     |
| fsBridge                 | 文件系统操作         | 复用      | ~20    |
| dialogBridge             | 系统对话框           | 复用      | ~1     |
| shellBridge              | 外部链接打开         | 复用      | ~3     |
| mcpBridge                | MCP 服务管理         | 复用      | ~8     |
| modelBridge              | AI 模型配置          | 复用      | ~4     |
| channelBridge            | Channel 子系统       | 复用      | ~10    |
| updateBridge             | 应用更新             | 复用      | ~4     |
| webuiBridge              | WebUI 管理           | 复用      | ~8     |
| windowControlsBridge     | 窗口控制             | 复用      | ~6     |
| **hwDeviceBridge**       | 设备检测、配网、状态 | **新增**  | 5      |
| **hwSensorBridge**       | 传感器数据流、历史   | **新增**  | 4      |
| **hwFirmwareBridge**     | 固件烧录             | **新增**  | 2      |
| **hwNotifyBridge**       | 通知渠道配置         | **新增**  | 4      |
| **hwSmartHomeBridge**    | 智能设备管理         | **新增**  | 5      |
| **hwSolutionBridge**     | 方案管理             | **新增**  | 3      |
| **hwAlertBridge**        | 告警管理             | **新增**  | 2      |
| **hwDriverBridge**       | 驱动管理             | **新增**  | 2      |

### IPC 通道命名规范

HW Studio 新增通道使用 `hw.` 前缀（详见 PSM-05）：

```
hw.{domain}.{action}

示例：
  hw.device.detect          // 检测设备
  hw.device.provision       // 配网
  hw.sensor.subscribe       // 订阅数据流
  hw.firmware.flash         // 烧录固件
  hw.smarthome.control      // 控制设备
```

---

## EA-03: Worker & Agent 管理

**追溯**：AS-03 SolutionAppService → UC-03
**实际代码**：`src/process/WorkerManage.ts` + `src/process/task/`

### AionUi Agent 架构（实际）

AionUi 有两层 Agent 架构：

```
src/agent/                          # 协议实现层
├── acp/AcpDetector.ts              # ACP CLI 检测与版本管理
├── codex/                          # Codex 协议适配
└── gemini/                         # Gemini 协议适配

src/process/task/                   # 生命周期管理层
├── BaseAgentManager.ts             # 基类：对话创建、消息路由、确认流程
├── AcpAgentManager.ts              # ACP Agent：Claude Code / Cursor
├── GeminiAgentManager.ts           # Gemini Agent：Google AI
├── CodexAgentManager.ts            # Codex Agent：OpenAI
└── AcpSkillManager.ts              # Skill 管理（ACP Agent 的技能系统）

src/process/WorkerManage.ts         # Worker 线程池管理
```

### HW Studio 扩展

```
src/process/task/
├── BaseAgentManager.ts             ← 复用
├── AcpAgentManager.ts              ← 复用
├── GeminiAgentManager.ts           ← 复用
├── CodexAgentManager.ts            ← 复用
├── AcpSkillManager.ts              ← 复用
└── HwAgentManager.ts               ← 新增：硬件特化 Agent
```

### HwAgentManager 特殊行为

| 行为         | 说明                                                       |
| ------------ | ---------------------------------------------------------- |
| 上下文注入   | 对话开始时自动注入当前设备状态、可用传感器、已注册智能设备 |
| MCP 自动配置 | 自动加载 device-mcp 和 sensor-mcp                          |
| 权限拦截     | 烧录固件、写入 WiFi 凭证等危险操作需用户确认               |
| 事件转发     | 将设备事件（DeviceDiscovered 等）转为对话消息              |

---

## EA-04: 硬件服务组（HW Studio 新增）

**追溯**：AS-02 DeviceInitAppService → UC-02
**代码位置**：`src/services/` 目录下新增

### SerialBridge（串口管理）

| 项           | 描述                             |
| ------------ | -------------------------------- |
| **路径**     | `src/services/serial-bridge.ts`  |
| **库**       | serialport ^12, usb-detection ^4 |
| **职责**     | 串口扫描、连接管理、数据收发     |
| **对应 DS**  | DS-01 (配网), DS-02 (检测)       |
| **关联 IPC** | IPC-01, IPC-02                   |

### DeviceDetector（设备检测）

| 项           | 描述                                       |
| ------------ | ------------------------------------------ |
| **路径**     | `src/services/device-detector.ts`          |
| **依赖**     | SerialBridge                               |
| **职责**     | USB 设备识别（VID/PID 匹配）、固件版本检测 |
| **对应 DS**  | DS-02 DeviceDetectionService               |
| **关联 IPC** | IPC-01, IPC-03                             |

**VID/PID 识别表**:
| VID | PID | 芯片 | 说明 |
|-----|-----|------|------|
| 0x303A | 0x1001 | ESP32-S3 | Espressif 原生 USB |
| 0x10C4 | 0xEA60 | CP210x | Silicon Labs USB-UART |
| 0x1A86 | 0x7523 | CH340 | WCH USB-UART |
| 0x1A86 | 0x55D4 | CH9102 | WCH USB-UART |

### DriverInstaller（驱动安装）

| 项             | 描述                               |
| -------------- | ---------------------------------- |
| **路径**       | `src/services/driver-installer.ts` |
| **职责**       | USB 驱动检测与静默安装             |
| **对应 DS**    | AS-01 SetupAppService              |
| **仅 Windows** | macOS/Linux 无需额外驱动           |

### FirmwareFlasher（固件烧录）

| 项           | 描述                                 |
| ------------ | ------------------------------------ |
| **路径**     | `src/services/firmware-flasher.ts`   |
| **工具**     | esptool（捆绑的 PyInstaller 打包版） |
| **职责**     | HW-OS 固件烧录                       |
| **对应 DS**  | DS-01 DeviceProvisioningService      |
| **关联 IPC** | IPC-06, IPC-07                       |

---

## EA-05: AI/MCP 服务组（复用 + 扩展）

**追溯**：AS-03 SolutionAppService → UC-03
**AionUi 已有**：MCP 服务管理、ACP/Gemini/Codex Agent

### McpEmbedded（内嵌 MCP Server）

| 项          | 描述                             |
| ----------- | -------------------------------- |
| **路径**    | `src/services/mcp-embedded.ts`   |
| **复用**    | AionUi `mcpServices/` 的管理模式 |
| **职责**    | 启动 device-mcp 和 sensor-mcp    |
| **通信**    | stdio 管道                       |
| **对应 DS** | DS-04, DS-05                     |

**MCP Server 列表**:
| Server | Tools | 说明 |
|--------|-------|------|
| device-mcp | init, scan, push_config, push_script, status, repl, update_fw | 设备管理 |
| sensor-mcp | list_ports, read_data, stream, analyze | 传感器数据 |

### AcpAdapter（ACP 协议适配）

| 项       | 描述                                    |
| -------- | --------------------------------------- |
| **路径** | `src/agent/acp-hw-adapter.ts`           |
| **复用** | AionUi 的 AcpDetector + AcpAgentManager |
| **扩展** | 注入硬件上下文、MCP Tools 自动发现      |

---

## EA-06: 集成服务组（HW Studio 新增）

**追溯**：AS-05, AS-06 → UC-05, UC-06

### LanDiscovery（局域网发现）

| 项           | 描述                                     |
| ------------ | ---------------------------------------- |
| **路径**     | `src/services/lan-discovery.ts`          |
| **库**       | bonjour (mDNS), miio, mqtt.js, node-ssdp |
| **对应 DS**  | DS-09 LanDiscoveryService                |
| **关联 IPC** | IPC-15, IPC-16, IPC-19                   |

### NotifyCenter（通知中心）

| 项           | 描述                                                     |
| ------------ | -------------------------------------------------------- |
| **路径**     | `src/services/notify-center.ts`                          |
| **库**       | grammy (Telegram), nodemailer (Email), node-fetch (HTTP) |
| **对应 DS**  | DS-08 NotificationDispatchService                        |
| **关联 IPC** | IPC-11~14                                                |
| **复用**     | AionUi Channels 子系统已有 Telegram 插件基础设施         |

### SmartHomeBridge（智能家居桥接）

| 项           | 描述                                              |
| ------------ | ------------------------------------------------- |
| **路径**     | `src/services/smarthome-bridge.ts`                |
| **库**       | miio (米家), mqtt.js (MQTT), node-fetch (HA REST) |
| **对应 DS**  | DS-10 SmartHomeControlService                     |
| **关联 IPC** | IPC-18, IPC-19                                    |

---

## 进程通信架构

```
Renderer (React)                Main Process (Node.js)           External
─────────────────              ──────────────────────           ──────────

DevicePanel.tsx ──IPC──→ hwDeviceBridge ──→ SerialBridge ──USB──→ ESP32-S3
                                        └──→ DeviceDetector

Dashboard.tsx   ──IPC──→ hwSensorBridge ──→ WiFi HTTP ──────────→ ESP32-S3

Chat.tsx        ──IPC──→ acpConvBridge ──→ AcpAgentMgr ──stdio──→ Claude Code
                                       └──→ McpEmbedded ──stdio──→ MCP Server

SmartHome.tsx   ──IPC──→ hwSmartHomeBridge ──→ LanDiscovery ──→ 米家/HA/MQTT
                                           └──→ SmartHomeBridge

NotifySettings  ──IPC──→ hwNotifyBridge ──→ NotifyCenter ──HTTP──→ Telegram
                                                          ──HTTP──→ Server酱
                                                       ──Electron→ 桌面通知
```

## 安全边界

| 边界        | 策略                                                                  |
| ----------- | --------------------------------------------------------------------- |
| preload     | 统一 `ADAPTER_BRIDGE_EVENT_KEY` 代理，不暴露 Node.js 原生模块         |
| 串口访问    | 烧录/配网操作需 IPC 请求主进程，渲染进程不直接访问串口                |
| 凭证存储    | Token/Key 在主进程加密后存入 SQLite，渲染进程只能通过 IPC 读取        |
| 文件系统    | 仅允许访问应用数据目录和用户选择的路径（复用 AionUi fsBridge 白名单） |
| Worker 隔离 | Agent 运行在 Worker 线程中，通过 WorkerManage 管理生命周期            |
