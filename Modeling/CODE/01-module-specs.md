# CODE-01: 模块接口规格（Module Specifications）

> 层级：CODE（代码级规格）
> 职责：每个源码文件的接口、依赖、测试要求
> 追溯：MS → NS（Node 服务）/ RC（React 组件）→ DS（领域服务）→ UC（用例）
> 基线：AionUi v1.7.9 代码已 clone，hw-studio 分支

## 模块规格总览

| ID    | 模块文件            | 类型       | 对应 NS/RC | 优先级 |
| ----- | ------------------- | ---------- | ---------- | ------ |
| MS-01 | serial-bridge.ts    | 主进程服务 | NS-01      | P0     |
| MS-02 | device-detector.ts  | 主进程服务 | NS-02      | P0     |
| MS-03 | driver-installer.ts | 主进程服务 | NS-03      | P0     |
| MS-04 | firmware-flasher.ts | 主进程服务 | NS-04      | P0     |
| MS-05 | mcp-embedded.ts     | 主进程服务 | NS-05      | P0     |
| MS-06 | acp-hw-adapter.ts   | Agent 扩展 | NS-06      | P1     |
| MS-07 | lan-discovery.ts    | 主进程服务 | NS-07      | P1     |
| MS-08 | notify-center.ts    | 主进程服务 | NS-08      | P1     |
| MS-09 | smarthome-bridge.ts | 主进程服务 | NS-09      | P1     |
| MS-10 | hwDeviceBridge.ts   | IPC Bridge | IPC-01~05  | P0     |
| MS-11 | hwSensorBridge.ts   | IPC Bridge | IPC-08~10  | P1     |
| MS-12 | DevicePanel.tsx     | React 页面 | RC-02      | P1     |
| MS-13 | Dashboard.tsx       | React 页面 | RC-03      | P1     |
| MS-14 | SmartHome.tsx       | React 页面 | RC-04      | P1     |
| MS-15 | NotifySettings.tsx  | React 页面 | RC-05      | P1     |

---

## MS-01: serial-bridge.ts

**路径**：`src/services/serial-bridge.ts`
**对应**：NS-01 → DS-01, DS-02 → UC-02
**依赖**：serialport ^12, usb-detection ^4

### 导出接口

```typescript
export class SerialBridge implements IService {
  name: 'serial-bridge';
  dependencies: [];

  initialize(): Promise<void>;
  shutdown(): Promise<void>;

  listPorts(): Promise<PortInfo[]>;
  open(path: string, options?: OpenOptions): Promise<SerialConnection>;
  close(path: string): Promise<void>;
  write(path: string, data: string | Buffer): Promise<void>;
  read(path: string, timeout?: number): Promise<Buffer>;
  onData(path: string, callback: (data: Buffer) => void): Disposable;
  onDeviceChange(callback: (event: DeviceChangeEvent) => void): Disposable;
  getStatus(): Map<string, ConnectionStatus>;
}

export interface PortInfo {
  path;
  vendorId;
  productId;
  manufacturer?;
  serialNumber?;
}
export interface OpenOptions {
  baudRate;
  dataBits?;
  stopBits?;
  parity?;
}
export interface SerialConnection {
  port;
  isOpen;
  baudRate;
}
export type DeviceChangeEvent = { type: 'add' | 'remove'; port: PortInfo };
export type ConnectionStatus = 'open' | 'closed' | 'error';
```

### 内部实现要点

- 使用 `SerialPort.list()` 扫描，`new SerialPort()` 打开
- USB 监听：Windows `usb-detection`，macOS/Linux `/dev` 监听
- 操作队列：写入操作串行执行，防止数据交错
- 自动重连：端口断开后 3 秒重试，最多 3 次

### 错误码

| 错误码                     | 含义       |
| -------------------------- | ---------- |
| SERIAL_PORT_NOT_FOUND      | 串口不存在 |
| SERIAL_PORT_BUSY           | 串口被占用 |
| SERIAL_WRITE_FAILED        | 写入失败   |
| SERIAL_READ_TIMEOUT        | 读取超时   |
| SERIAL_DEVICE_DISCONNECTED | 设备断开   |

### 测试要求 → TS-01

---

## MS-02: device-detector.ts

**路径**：`src/services/device-detector.ts`
**对应**：NS-02 → DS-02 → UC-02
**依赖**：MS-01 (SerialBridge)

### 导出接口

```typescript
export class DeviceDetector implements IService {
  name: 'device-detector';
  dependencies: ['serial-bridge'];

  initialize(): Promise<void>;
  shutdown(): Promise<void>;

  startWatching(): void;
  stopWatching(): void;
  scanNow(): Promise<DetectedDevice[]>;
  identify(port: PortInfo): Promise<DeviceIdentity | null>;
  onDeviceFound(callback: (device: DetectedDevice) => void): Disposable;
  onDeviceLost(callback: (port: string) => void): Disposable;
}

export interface DetectedDevice {
  port;
  chipModel;
  hasFirmware;
  firmwareVersion?;
}
export interface DeviceIdentity {
  chipModel;
  firmwareVersion?;
  macAddress?;
}
```

### VID/PID 识别表

```typescript
export const KNOWN_DEVICES = [
  { vid: '303A', pid: '1001', chip: 'ESP32-S3' },
  { vid: '10C4', pid: 'EA60', chip: 'CP210x' },
  { vid: '1A86', pid: '7523', chip: 'CH340' },
  { vid: '1A86', pid: '55D4', chip: 'CH9102' },
] as const;
```

### 固件检测协议

```
发送: \x03                           // Ctrl+C 中断
等待: 100ms
发送: import hwos; print(hwos.version())\r\n
读取: "HW-OS v1.2.0"                // 有固件
或:   报错 / 无响应                   // 无固件
```

### 测试要求 → TS-02

---

## MS-03: driver-installer.ts

**路径**：`src/services/driver-installer.ts`
**对应**：NS-03 → AS-01 → UC-01

### 导出接口

```typescript
export class DriverInstaller implements IService {
  name: 'driver-installer';
  dependencies: [];

  initialize(): Promise<void>;
  shutdown(): Promise<void>;

  checkInstalled(): Promise<DriverStatus>;
  install(): Promise<InstallResult>;
  getDriverPath(): string;
}

export interface DriverStatus {
  cp210x: boolean;
  ch340: boolean;
  needsInstall: boolean;
}
export interface InstallResult {
  success;
  driversInstalled;
  errors?;
  rebootRequired;
}
```

### 平台差异

| 平台    | 实现                                                |
| ------- | --------------------------------------------------- |
| Windows | `child_process.execFile` 运行 CP210x/CH340 安装程序 |
| macOS   | 直接返回 `{ needsInstall: false }`                  |
| Linux   | 检查 `/lib/modules/*/kernel/drivers/usb/serial/`    |

---

## MS-04: firmware-flasher.ts

**路径**：`src/services/firmware-flasher.ts`
**对应**：NS-04 → DS-01 → UC-02, UC-09

### 导出接口

```typescript
export class FirmwareFlasher implements IService {
  name: 'firmware-flasher';
  dependencies: ['serial-bridge'];

  initialize(): Promise<void>;
  shutdown(): Promise<void>;

  flash(options: FlashOptions): Promise<FlashResult>;
  otaUpdate(deviceIp: string, firmware: Buffer): Promise<OtaResult>;
  onProgress(callback: (progress: FlashProgress) => void): Disposable;
  listFirmware(): FirmwareInfo[];
  getEsptoolPath(): string;
}

export interface FlashOptions {
  port;
  firmwarePath;
  chipType;
  baudRate?;
  eraseFlash?;
}
export interface FlashResult {
  success;
  version;
  duration;
}
export interface FlashProgress {
  stage;
  percent;
  bytesWritten;
  totalBytes;
}
export interface FirmwareInfo {
  version;
  chipType;
  path;
  size;
  releaseDate;
}
```

### esptool 命令

```bash
# 烧录
esptool.exe --chip esp32s3 --port COM3 --baud 921600 write_flash 0x0 firmware.bin

# OTA
curl -X POST http://{ip}/api/ota --data-binary @firmware.bin
```

### 测试要求 → TS-03

---

## MS-05: mcp-embedded.ts

**路径**：`src/services/mcp-embedded.ts`
**对应**：NS-05 → DS-04, DS-05 → UC-03
**复用**：AionUi `src/process/services/mcpServices/` 模式

### 导出接口

```typescript
export class McpEmbedded implements IService {
  name: 'mcp-embedded';
  dependencies: ['database'];

  initialize(): Promise<void>;
  shutdown(): Promise<void>;

  startAll(): Promise<void>;
  stopAll(): Promise<void>;
  getStatus(): McpServerInfo[];
  restart(name: string): Promise<void>;
  register(config: McpServerConfig): void;
}

export interface McpServerConfig {
  name;
  command;
  args;
  env?;
  transport;
}
export interface McpServerInfo {
  name;
  status;
  pid?;
  uptime?;
  tools;
}
```

### 测试要求 → TS-04

---

## MS-07: lan-discovery.ts

**路径**：`src/services/lan-discovery.ts`
**对应**：NS-07 → DS-09 → UC-06

### 导出接口

```typescript
export class LanDiscovery implements IService {
  name: 'lan-discovery';
  dependencies: ['database'];

  initialize(): Promise<void>;
  shutdown(): Promise<void>;

  scan(protocols?: SmartProtocol[]): Promise<DiscoveredDevice[]>;
  startBackgroundRefresh(intervalMs?: number): void;
  stopBackgroundRefresh(): void;
  ping(device: DiscoveredDevice): Promise<boolean>;
  registerDevice(deviceId: string, name: string): Promise<SmartDevice>;
  onDeviceFound(callback: (device: DiscoveredDevice) => void): Disposable;
  onDeviceLost(callback: (deviceId: string) => void): Disposable;
}
```

---

## MS-08: notify-center.ts

**路径**：`src/services/notify-center.ts`
**对应**：NS-08 → DS-08 → UC-05, UC-08
**复用**：AionUi Channels 子系统的 Telegram 插件（`src/channels/plugins/`）

### 导出接口

```typescript
export class NotifyCenter implements IService {
  name: 'notify-center';
  dependencies: ['database'];

  initialize(): Promise<void>;
  shutdown(): Promise<void>;

  dispatch(message: NotifyMessage, level: AlertLevel): Promise<DispatchResult[]>;
  sendTo(channelType: ChannelType, message: NotifyMessage): Promise<SendResult>;
  configure(channelType: ChannelType, config: ChannelConfig): Promise<void>;
  test(channelType: ChannelType): Promise<TestResult>;
  getChannels(): ChannelInfo[];
  setEnabled(channelType: ChannelType, enabled: boolean): void;
}
```

---

## MS-10: hwDeviceBridge.ts（IPC Bridge）

**路径**：`src/process/bridge/hwDeviceBridge.ts`
**对应**：IPC-01 ~ IPC-05
**模式**：复用 AionUi 的 bridge init 模式（参考 `src/process/bridge/conversationBridge.ts`）

### 导出

```typescript
import { ipcBridge } from '@/common';

export function initHwDeviceBridge(): void {
  // Provider: hw.device.detect
  ipcBridge.hwDevice.detect.provider(async () => {
    const detector = getService<DeviceDetector>('device-detector');
    return detector.scanNow();
  });

  // Provider: hw.device.provision
  ipcBridge.hwDevice.provision.provider(async (req: ProvisionRequest) => {
    // ... 配网逻辑
  });

  // Emitter: hw.device.event
  const detector = getService<DeviceDetector>('device-detector');
  detector.onDeviceFound((device) => {
    ipcBridge.hwDevice.event.emit({ type: 'discovered', ...device });
  });
}
```

---

## 文件结构映射（基于 AionUi 实际结构）

```
src/
├── index.ts                          # Electron 入口（AionUi 已有）
├── preload.ts                        # contextBridge（AionUi 已有，不修改）
│
├── common/
│   └── ipcBridge.ts                  # IPC 通道定义（追加 hwDevice 等命名空间）
│
├── services/                         # ← 新增目录
│   ├── serial-bridge.ts              # MS-01
│   ├── device-detector.ts            # MS-02
│   ├── driver-installer.ts           # MS-03
│   ├── firmware-flasher.ts           # MS-04
│   ├── mcp-embedded.ts               # MS-05
│   ├── lan-discovery.ts              # MS-07
│   ├── notify-center.ts              # MS-08
│   └── smarthome-bridge.ts           # MS-09
│
├── agent/
│   ├── acp/                          # AionUi 已有
│   ├── codex/                        # AionUi 已有
│   ├── gemini/                       # AionUi 已有
│   └── hw/                           # ← 新增
│       └── acp-hw-adapter.ts         # MS-06
│
├── process/
│   ├── bridge/
│   │   ├── index.ts                  # initAllBridges()（追加 HW bridge 初始化）
│   │   ├── (AionUi 已有 20 个 bridge)
│   │   ├── hwDeviceBridge.ts         # MS-10 ← 新增
│   │   ├── hwSensorBridge.ts         # MS-11 ← 新增
│   │   ├── hwFirmwareBridge.ts       # ← 新增
│   │   ├── hwNotifyBridge.ts         # ← 新增
│   │   ├── hwSmartHomeBridge.ts      # ← 新增
│   │   ├── hwSolutionBridge.ts       # ← 新增
│   │   ├── hwAlertBridge.ts          # ← 新增
│   │   └── hwDriverBridge.ts         # ← 新增
│   │
│   ├── database/
│   │   ├── index.ts                  # AionUi 已有
│   │   ├── schema.ts                 # 修改：CURRENT_DB_VERSION = 9
│   │   ├── migrations.ts            # 追加：migration_v9（HW Studio 表）
│   │   └── types.ts                  # 追加：HW Studio 行类型
│   │
│   ├── task/
│   │   ├── (AionUi 已有 5 个 Manager)
│   │   └── HwAgentManager.ts         # ← 新增
│   │
│   └── services/                     # AionUi 已有（不修改）
│
├── renderer/
│   ├── router.tsx                    # 修改：追加 HW Studio 路由
│   ├── pages/
│   │   ├── conversation/             # AionUi 已有（在 acp/ 下扩展硬件消息类型）
│   │   ├── device/                   # ← 新增
│   │   │   └── DevicePanel.tsx       # MS-12 / RC-02
│   │   ├── dashboard/                # ← 新增
│   │   │   └── Dashboard.tsx         # MS-13 / RC-03
│   │   ├── smarthome/                # ← 新增
│   │   │   └── SmartHome.tsx         # MS-14 / RC-04
│   │   ├── notify/                   # ← 新增
│   │   │   └── NotifySettings.tsx    # MS-15 / RC-05
│   │   └── editor/                   # ← 新增
│   │       └── ScriptEditor.tsx      # RC-06
│   │
│   ├── components/
│   │   ├── (AionUi 已有组件)
│   │   ├── DeviceStatusBar.tsx       # ← 新增
│   │   ├── DeviceInfoCard.tsx        # ← 新增
│   │   ├── SensorModuleCard.tsx      # ← 新增
│   │   ├── SensorChart.tsx           # ← 新增
│   │   ├── SmartDeviceCard.tsx       # ← 新增
│   │   ├── NotifyChannelCard.tsx     # ← 新增
│   │   ├── DeviceInitDialog.tsx      # RC-07 ← 新增
│   │   ├── WifiSetupDialog.tsx       # RC-08 ← 新增
│   │   ├── FirmwareFlashDialog.tsx   # RC-09 ← 新增
│   │   ├── DeviceNotification.tsx    # RC-10 ← 新增
│   │   └── HwNavigationMenu.tsx      # ← 新增
│   │
│   ├── context/
│   │   ├── AuthContext.tsx           # AionUi 已有
│   │   ├── ConversationContext.tsx    # AionUi 已有
│   │   ├── LayoutContext.tsx         # AionUi 已有
│   │   ├── ThemeContext.tsx          # AionUi 已有
│   │   ├── DeviceContext.tsx         # ← 新增
│   │   ├── SensorDataContext.tsx     # ← 新增
│   │   ├── SmartHomeContext.tsx      # ← 新增
│   │   └── NotifyContext.tsx         # ← 新增
│   │
│   └── hooks/
│       ├── (AionUi 已有 30+ hooks)
│       ├── useDevice.ts              # ← 新增
│       ├── useSensorData.ts          # ← 新增
│       ├── useSmartDevices.ts        # ← 新增
│       ├── useNotifyChannels.ts      # ← 新增
│       └── useDeviceDetection.ts     # ← 新增
│
└── tests/
    ├── serial-bridge.test.ts         # TS-01
    ├── device-detector.test.ts       # TS-02
    ├── firmware-flasher.test.ts      # TS-03
    ├── mcp-embedded.test.ts          # TS-04
    ├── notify-center.test.ts         # TS-05
    ├── lan-discovery.test.ts         # TS-06
    ├── smarthome-bridge.test.ts      # TS-07
    ├── hw-device-bridge.test.ts      # TS-08
    ├── database.test.ts              # TS-09
    └── e2e-provision.test.ts         # TS-10
```
