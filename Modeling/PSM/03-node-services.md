# PSM-03: Node.js 服务设计

> 层级：PSM（平台相关模型）
> 技术：Node.js 22 + TypeScript（Electron 主进程）
> 追溯：NS → EA（Electron 架构）→ DS（领域服务）
> 基线：AionUi v1.7.9 的 process/services + process/task + agent 架构

## AionUi 已有服务架构

### 主进程服务（`src/process/services/`）

```
process/services/
├── conversationService.ts      # 对话 CRUD 服务
├── conversionService.ts        # 文档转换服务
├── geminiSubscription.ts       # Gemini 订阅状态检查
├── previewHistoryService.ts    # 预览历史管理
└── mcpServices/                # MCP 服务管理
    ├── McpProtocol.ts          # MCP 协议类型定义
    └── ...
```

### Agent 管理层（`src/process/task/`）

```
process/task/
├── BaseAgentManager.ts         # Agent 基类：消息路由、确认流程、状态管理
├── AcpAgentManager.ts          # ACP Agent（Claude Code / Cursor 等）
├── GeminiAgentManager.ts       # Gemini Agent（Google AI）
├── CodexAgentManager.ts        # Codex Agent（OpenAI）
└── AcpSkillManager.ts          # ACP Skill 管理（技能系统）
```

### Agent 协议层（`src/agent/`）

```
agent/
├── acp/                        # ACP 协议实现
│   ├── AcpDetector.ts          # CLI 检测与版本管理
│   └── ...
├── codex/                      # Codex 协议适配
└── gemini/                     # Gemini 协议适配
```

### Channels 子系统（`src/channels/`）

```
channels/
├── index.ts                    # getChannelManager() — ChannelManager 单例
├── core/                       # 核心引擎
├── gateway/                    # 消息网关
├── plugins/                    # 平台插件（telegram, slack, discord）
├── pairing/                    # 配对认证
├── agent/                      # 渠道 Agent 管理
├── actions/                    # 命令处理
├── utils/                      # 工具
└── types.ts                    # 类型定义
```

### Worker 管理（`src/process/WorkerManage.ts`）

```
WorkerManage.ts                 # Worker 线程池管理，app 退出时 clear()
```

---

## HW Studio 服务总览

| ID    | 服务文件            | 对应 DS      | 对应 EA | 新增/复用                      |
| ----- | ------------------- | ------------ | ------- | ------------------------------ |
| NS-01 | serial-bridge.ts    | DS-01, DS-02 | EA-04   | 新增                           |
| NS-02 | device-detector.ts  | DS-02        | EA-04   | 新增                           |
| NS-03 | driver-installer.ts | AS-01        | EA-04   | 新增                           |
| NS-04 | firmware-flasher.ts | DS-01        | EA-04   | 新增                           |
| NS-05 | mcp-embedded.ts     | DS-04, DS-05 | EA-05   | 新增（复用 mcpServices 模式）  |
| NS-06 | acp-hw-adapter.ts   | AS-03        | EA-05   | 新增（扩展 AcpAgentManager）   |
| NS-07 | lan-discovery.ts    | DS-09        | EA-06   | 新增                           |
| NS-08 | notify-center.ts    | DS-08        | EA-06   | 新增（复用 Channels 基础设施） |
| NS-09 | smarthome-bridge.ts | DS-10        | EA-06   | 新增                           |

### HW Studio 服务代码位置

```
src/
├── services/                   ← 新增目录（HW Studio 硬件服务）
│   ├── serial-bridge.ts        # NS-01
│   ├── device-detector.ts      # NS-02
│   ├── driver-installer.ts     # NS-03
│   ├── firmware-flasher.ts     # NS-04
│   ├── mcp-embedded.ts         # NS-05
│   ├── lan-discovery.ts        # NS-07
│   ├── notify-center.ts        # NS-08
│   └── smarthome-bridge.ts     # NS-09
│
├── agent/
│   ├── acp/                    ← 复用 AionUi
│   ├── codex/                  ← 复用 AionUi
│   ├── gemini/                 ← 复用 AionUi
│   └── hw/                     ← 新增：硬件 Agent 上下文
│       └── acp-hw-adapter.ts   # NS-06
│
└── process/
    ├── task/
    │   ├── BaseAgentManager.ts   ← 复用 AionUi
    │   ├── AcpAgentManager.ts    ← 复用 AionUi
    │   ├── GeminiAgentManager.ts ← 复用 AionUi
    │   ├── CodexAgentManager.ts  ← 复用 AionUi
    │   ├── AcpSkillManager.ts    ← 复用 AionUi
    │   └── HwAgentManager.ts     ← 新增
    │
    └── services/
        ├── conversationService.ts  ← 复用 AionUi
        ├── mcpServices/            ← 复用 AionUi
        └── ...
```

---

## NS-01: serial-bridge.ts（串口管理）

**对应 DS**：DS-01 DeviceProvisioningService, DS-02 DeviceDetectionService
**库**：serialport ^12, usb-detection ^4
**位置**：`src/services/serial-bridge.ts`

### 接口设计

```typescript
interface SerialBridge {
  listPorts(): Promise<PortInfo[]>;
  open(path: string, options?: OpenOptions): Promise<SerialConnection>;
  close(path: string): Promise<void>;
  write(path: string, data: string | Buffer): Promise<void>;
  read(path: string, timeout?: number): Promise<Buffer>;
  onData(path: string, callback: (data: Buffer) => void): Disposable;
  onDeviceChange(callback: (event: DeviceChangeEvent) => void): Disposable;
  getStatus(): Map<string, ConnectionStatus>;
}

interface PortInfo {
  path: string; // COM3 或 /dev/ttyUSB0
  vendorId: string; // USB VID
  productId: string; // USB PID
  manufacturer?: string;
  serialNumber?: string;
}

interface OpenOptions {
  baudRate: number; // 默认 115200
  dataBits?: number; // 默认 8
  stopBits?: number; // 默认 1
  parity?: string; // 默认 'none'
}

type DeviceChangeEvent = {
  type: 'add' | 'remove';
  port: PortInfo;
};
```

### 实现要点

- 使用 `@serialport/bindings-cpp` 原生绑定
- USB 插拔监听：Windows 用 `usb-detection`，macOS/Linux 用 `udev`
- 自动重连：串口断开后 3 秒尝试重连
- 线程安全：串口操作排队执行（避免并发写入）

---

## NS-02: device-detector.ts（设备检测）

**对应 DS**：DS-02 DeviceDetectionService
**依赖**：NS-01 SerialBridge
**位置**：`src/services/device-detector.ts`

### 接口设计

```typescript
interface DeviceDetector {
  startWatching(): void;
  stopWatching(): void;
  scanNow(): Promise<DetectedDevice[]>;
  identify(port: PortInfo): Promise<DeviceIdentity | null>;
  onDeviceFound(callback: (device: DetectedDevice) => void): Disposable;
  onDeviceLost(callback: (port: string) => void): Disposable;
}

interface DetectedDevice {
  port: PortInfo;
  chipModel: 'ESP32-S3' | 'ESP32-C3' | 'unknown';
  hasFirmware: boolean;
  firmwareVersion?: string;
}

const KNOWN_DEVICES: DeviceFingerprint[] = [
  { vid: '303A', pid: '1001', chip: 'ESP32-S3', desc: 'Espressif Native USB' },
  { vid: '10C4', pid: 'EA60', chip: 'unknown', desc: 'CP210x USB-UART' },
  { vid: '1A86', pid: '7523', chip: 'unknown', desc: 'CH340 USB-UART' },
  { vid: '1A86', pid: '55D4', chip: 'unknown', desc: 'CH9102 USB-UART' },
];
```

### 实现要点

- 固件检测：向串口发送 `\x03` (Ctrl+C) + `import hwos; hwos.version()\r\n`
- 有响应 → 已有 HW-OS，解析版本号
- 无响应/报错 → 需要烧录

---

## NS-03: driver-installer.ts（驱动安装）

**对应 AS**：AS-01 SetupAppService
**位置**：`src/services/driver-installer.ts`

### 接口设计

```typescript
interface DriverInstaller {
  checkInstalled(): Promise<DriverStatus>;
  install(): Promise<InstallResult>;
  getDriverPath(): string;
}

interface DriverStatus {
  cp210x: boolean;
  ch340: boolean;
  needsInstall: boolean;
}

interface InstallResult {
  success: boolean;
  driversInstalled: string[];
  errors?: string[];
  rebootRequired: boolean;
}
```

### 平台差异

- **Windows**：调用 `pnputil /add-driver` 或运行捆绑的安装程序（需 UAC）
- **macOS**：系统内置 CDC-ACM 驱动，直接返回 `needsInstall: false`
- **Linux**：系统内置 `cp210x` 和 `ch341` 模块，直接返回 `needsInstall: false`

---

## NS-04: firmware-flasher.ts（固件烧录）

**对应 DS**：DS-01 DeviceProvisioningService
**工具**：esptool（PyInstaller 打包，免装 Python）
**位置**：`src/services/firmware-flasher.ts`

### 接口设计

```typescript
interface FirmwareFlasher {
  flash(options: FlashOptions): Promise<FlashResult>;
  otaUpdate(deviceIp: string, firmware: Buffer): Promise<OtaResult>;
  onProgress(callback: (progress: FlashProgress) => void): Disposable;
  listFirmware(): FirmwareInfo[];
}

interface FlashOptions {
  port: string;
  firmwarePath: string;
  chipType: 'esp32s3';
  baudRate?: number; // 默认 921600
  eraseFlash?: boolean;
}

interface FlashProgress {
  stage: 'connecting' | 'erasing' | 'writing' | 'verifying' | 'done';
  percent: number;
  bytesWritten: number;
  totalBytes: number;
}
```

### 实现要点

- 调用捆绑的 esptool 可执行文件（child_process.spawn）
- 解析 esptool 输出获取进度
- 烧录前自动进入 bootloader 模式

---

## NS-05: mcp-embedded.ts（内嵌 MCP Server）

**对应 DS**：DS-04, DS-05 (SolutionGeneration, SolutionDeploy)
**位置**：`src/services/mcp-embedded.ts`
**复用**：AionUi 的 `process/services/mcpServices/` 管理模式

### 接口设计

```typescript
interface McpEmbedded {
  startAll(): Promise<void>;
  stopAll(): Promise<void>;
  getStatus(): McpServerInfo[];
  restart(name: string): Promise<void>;
  register(config: McpServerConfig): void;
}

interface McpServerConfig {
  name: string; // 'device-mcp' | 'sensor-mcp'
  command: string;
  args: string[];
  env?: Record<string, string>;
  transport: 'stdio';
}

interface McpServerInfo {
  name: string;
  status: 'running' | 'stopped' | 'error';
  pid?: number;
  uptime?: number;
  tools: string[];
}
```

### MCP Server 配置

| Server     | Tools                                                                                       | 说明       |
| ---------- | ------------------------------------------------------------------------------------------- | ---------- |
| device-mcp | init_device, scan_modules, push_config, push_script, get_status, repl_exec, update_firmware | 设备管理   |
| sensor-mcp | list_sensors, read_data, stream_data, analyze_data                                          | 传感器数据 |

---

## NS-06: acp-hw-adapter.ts（ACP 硬件适配）

**对应 AS**：AS-03 SolutionAppService
**位置**：`src/agent/hw/acp-hw-adapter.ts`
**基于**：AionUi 的 `AcpAgentManager`（`src/process/task/AcpAgentManager.ts`）

### 接口设计

```typescript
// 继承 AionUi 的 AcpAgentManager
interface AcpHwAdapter extends AcpAgentManager {
  injectHardwareContext(context: HardwareContext): void;
  handleDeviceEvent(event: DomainEvent): void;
  getHardwareSummary(): string;
}

interface HardwareContext {
  activeDevice: BaseDevice | null;
  sensorModules: SensorModule[];
  registeredSmartDevices: SmartDevice[];
  configuredNotifyChannels: NotificationChannel[];
  availableFirmware: FirmwareInfo[];
}
```

### 上下文注入

对话开始时自动注入的系统上下文：

```
当前硬件环境：
- 设备：ESP32-S3 "客厅基座" (在线, 192.168.1.100, HW-OS v1.2.0)
- 传感器模块：
  - 温湿度模块 "卧室" (SHT30, 在线, 电量 85%)
  - CO2 模块 "客厅" (SGP30, 在线, 电量 72%)
- 已注册智能设备：米家窗帘 "阳台" (miio, 在线)
- 通知渠道：桌面通知 (已启用), Telegram (已配置)
```

---

## NS-07: lan-discovery.ts（局域网发现）

**对应 DS**：DS-09 LanDiscoveryService
**位置**：`src/services/lan-discovery.ts`

### 接口设计

```typescript
interface LanDiscovery {
  scan(): Promise<DiscoveredDevice[]>;
  scanProtocol(protocol: SmartProtocol): Promise<DiscoveredDevice[]>;
  startBackgroundRefresh(intervalMs: number): void;
  stopBackgroundRefresh(): void;
  ping(device: DiscoveredDevice): Promise<boolean>;
  onDeviceFound(callback: (device: DiscoveredDevice) => void): Disposable;
  onDeviceLost(callback: (deviceId: string) => void): Disposable;
}

interface DiscoveredDevice {
  id: string;
  name: string;
  protocol: SmartProtocol;
  address: string;
  port?: number;
  model?: string;
  token?: string;
  capabilities: string[];
  raw: object;
}
```

### 协议实现

| 协议 | 库        | 发现方法                                      | 超时 |
| ---- | --------- | --------------------------------------------- | ---- |
| mDNS | bonjour   | `browser.find({type: '_http._tcp'})`          | 5s   |
| miio | miio      | `miio.devices({cacheTime: 300})`              | 5s   |
| MQTT | mqtt.js   | 连接 Broker → 订阅 `homeassistant/+/+/config` | 3s   |
| SSDP | node-ssdp | `client.search('ssdp:all')`                   | 5s   |

---

## NS-08: notify-center.ts（通知中心）

**对应 DS**：DS-08 NotificationDispatchService
**位置**：`src/services/notify-center.ts`
**复用**：AionUi Channels 子系统已有 Telegram 插件基础设施

### 接口设计

```typescript
interface NotifyCenter {
  dispatch(message: NotifyMessage, level: AlertLevel): Promise<DispatchResult>;
  sendTo(channelType: ChannelType, message: NotifyMessage): Promise<SendResult>;
  configure(channelType: ChannelType, config: ChannelConfig): Promise<void>;
  test(channelType: ChannelType): Promise<TestResult>;
  getChannels(): ChannelInfo[];
  setEnabled(channelType: ChannelType, enabled: boolean): void;
}

type ChannelType = 'desktop' | 'telegram' | 'serverchan' | 'bark' | 'email' | 'webhook';
```

### 与 AionUi Channels 的关系

AionUi 的 Channels 子系统（`src/channels/`）已有 Telegram 插件。HW Studio 的 NotifyCenter 可以：

- **复用** Channels 的 Telegram bot 实例（避免重复创建）
- **独立** 管理 Server酱/Bark/Email/Webhook（Channels 不涉及）
- desktop 通知直接使用 Electron `Notification` API

### 渠道适配器

| 渠道       | 库                                     | 实现                                          |
| ---------- | -------------------------------------- | --------------------------------------------- |
| desktop    | Electron Notification                  | `new Notification({title, body})`             |
| telegram   | grammy (复用 AionUi channels/plugins/) | `bot.api.sendMessage(chatId, text)`           |
| serverchan | node-fetch                             | `POST https://sctapi.ftqq.com/{key}.send`     |
| bark       | node-fetch                             | `POST {serverUrl}/{deviceKey}/{title}/{body}` |
| email      | nodemailer                             | SMTP 发送                                     |
| webhook    | node-fetch                             | 自定义 HTTP POST                              |

---

## NS-09: smarthome-bridge.ts（智能家居桥接）

**对应 DS**：DS-10 SmartHomeControlService
**位置**：`src/services/smarthome-bridge.ts`

### 接口设计

```typescript
interface SmartHomeBridge {
  control(deviceId: string, action: string, params?: any): Promise<ControlResult>;
  getState(deviceId: string): Promise<DeviceState>;
  getCapabilities(deviceId: string): Capability[];
}

interface ControlResult {
  success: boolean;
  error?: string;
  latency: number;
}
```

### 协议适配器

| 协议          | 库         | 控制方式                                      |
| ------------- | ---------- | --------------------------------------------- |
| miio          | miio       | 局域网 UDP 直控 `device.call(action, params)` |
| MQTT          | mqtt.js    | `client.publish(topic/set, payload)`          |
| HomeAssistant | node-fetch | HTTP POST to HA REST API                      |

---

## 依赖关系图

```
AionUi 已有（不修改）                    HW Studio 新增
═══════════════════                    ═══════════════
                                       NS-01 SerialBridge
                                         ↑
                                         ├── NS-02 DeviceDetector
                                         └── NS-04 FirmwareFlasher

BaseAgentManager ← AcpAgentManager     NS-06 AcpHwAdapter
                                         ↑
mcpServices/                            NS-05 McpEmbedded

ChannelManager (Telegram plugin)        NS-08 NotifyCenter (复用 Telegram)

                                       NS-07 LanDiscovery
                                         ↑
                                         └── NS-09 SmartHomeBridge

Database (SQLite)  ──────────────────→  所有 HW Studio 服务
```

## npm 依赖（HW Studio 新增）

| 包              | 版本   | 用途             | 大小              |
| --------------- | ------ | ---------------- | ----------------- |
| serialport      | ^12    | 串口通信         | ~5MB (含原生绑定) |
| usb-detection   | ^4     | USB 插拔监听     | ~2MB              |
| miio            | ^0.15  | 米家控制         | ~500KB            |
| mqtt            | ^5     | MQTT 客户端      | ~200KB            |
| bonjour-service | ^1     | mDNS 发现        | ~100KB            |
| node-ssdp       | ^4     | SSDP 发现        | ~50KB             |
| nodemailer      | ^6     | 邮件发送         | ~200KB            |
| echarts         | ^5     | 图表（渲染进程） | ~800KB            |
| monaco-editor   | latest | 代码编辑器       | ~5MB              |

### AionUi 已有依赖（直接复用）

| 包                     | 用途            |
| ---------------------- | --------------- |
| better-sqlite3         | SQLite 数据库   |
| grammy                 | Telegram Bot    |
| @office-ai/platform    | IPC Bridge 框架 |
| @arco-design/web-react | UI 组件库       |
| react / react-dom      | UI 框架         |
| react-router-dom       | 路由            |
| electron               | 桌面框架        |
