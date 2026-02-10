# PSM-05: IPC 通信协议

> 层级：PSM（平台相关模型）
> 技术：Electron IPC（`@office-ai/platform` bridge 库）
> 追溯：IPC → EA（Electron 架构）→ NS（Node 服务）→ RC（React 组件）
> 基线：AionUi v1.7.9 的 ipcBridge 模式

## IPC 架构模式（AionUi 实际实现）

### Bridge 库

AionUi 使用 `@office-ai/platform` 提供的 `bridge` 工具构建 IPC 通道：

```typescript
// src/common/ipcBridge.ts
import { bridge } from '@office-ai/platform';

// Provider 模式（请求-响应）
export const device = {
  detect: bridge.buildProvider<DetectResponse, void>('hw.device.detect'),
};

// Emitter 模式（事件推送）
export const sensor = {
  data: bridge.buildEmitter<SensorDataPush>('hw.sensor.data'),
};
```

### preload.ts（实际模式）

AionUi 的 preload 使用**统一的单通道代理模式**，NOT 逐个暴露：

```typescript
// src/preload.ts（AionUi 实际代码）
import { ADAPTER_BRIDGE_EVENT_KEY } from '@office-ai/platform';

contextBridge.exposeInMainWorld('electronAPI', {
  emit: (name: string, data: any) => {
    return ipcRenderer.invoke(ADAPTER_BRIDGE_EVENT_KEY, JSON.stringify({ name, data }));
  },
  on: (callback: any) => {
    ipcRenderer.on(ADAPTER_BRIDGE_EVENT_KEY, handler);
  },
});
```

> **关键点**：所有 IPC 通信都通过单个 `ADAPTER_BRIDGE_EVENT_KEY` 通道，由 `@office-ai/platform` 内部做路由分发。渲染进程不需要知道具体的 channel name。

### 通信流程

```
渲染进程 (React)                    @office-ai/platform          主进程 (Node.js)
─────────────────                  ──────────────────           ──────────────────

ipcBridge.device.detect.invoke()
  → electronAPI.emit('hw.device.detect', data)
    → ipcRenderer.invoke(ADAPTER_BRIDGE_EVENT_KEY, ...)
      ─────── IPC ────────→
                                   bridge 路由分发 ──→  deviceBridge.provider(handler)
                                                        return result
      ←────── IPC ────────
    ← resolve(result)

ipcBridge.sensor.data.on(callback)
  → electronAPI.on(handler)
    → ipcRenderer.on(ADAPTER_BRIDGE_EVENT_KEY, ...)
      ←────── IPC ────────
                                   bridge 路由分发 ──→  sensorBridge.emitter.emit(data)
```

### Bridge 初始化（实际模式）

```typescript
// src/process/bridge/index.ts — 主进程统一初始化
export function initAllBridges(): void {
  initDialogBridge();
  initShellBridge();
  initFsBridge();
  // ... 20 个 AionUi 内置 bridge
  initChannelBridge();
  // HW Studio 新增:
  initDeviceBridge(); // ← 新增
  initFirmwareBridge(); // ← 新增
  initSensorBridge(); // ← 新增
  initNotifyBridge(); // ← 新增
  initSmartHomeBridge(); // ← 新增
  initSolutionBridge(); // ← 新增
  initAlertBridge(); // ← 新增
  initDriverBridge(); // ← 新增
}
```

---

## AionUi 复用通道

AionUi v1.7.9 已有的 IPC 通道（定义在 `src/common/ipcBridge.ts`）：

| 命名空间           | 代表性通道                                                           | 模式               | HW Studio 使用  |
| ------------------ | -------------------------------------------------------------------- | ------------------ | --------------- |
| shell              | `open-external`, `show-item-in-folder`                               | Provider           | 直接复用        |
| conversation       | `create-conversation`, `chat.send.message`, `chat.response.stream`   | Provider + Emitter | 直接复用 + 扩展 |
| geminiConversation | 复用 conversation                                                    | Provider + Emitter | 直接复用        |
| acpConversation    | `acp.detect-cli-path`, `acp.get-available-agents`                    | Provider           | 直接复用        |
| codexConversation  | 复用 conversation                                                    | Provider           | 直接复用        |
| application        | `restart-app`, `system.info`, `app.set-zoom-factor`                  | Provider           | 直接复用        |
| update             | `update.check`, `update.download`, `update.download.progress`        | Provider + Emitter | 直接复用        |
| dialog             | `show-open`                                                          | Provider           | 直接复用        |
| fs                 | `read-file`, `write-file`, `get-file-by-dir` 等 20+                  | Provider           | 直接复用        |
| fileWatch          | `file-watch-start/stop`, `file-changed`                              | Provider + Emitter | 直接复用        |
| fileStream         | `file-stream-content-update`                                         | Emitter            | 直接复用        |
| googleAuth         | `google.auth.login/logout/status`                                    | Provider           | 直接复用        |
| gemini             | `gemini.subscription-status`                                         | Provider           | 直接复用        |
| mode               | `mode.get-model-list`, `mode.save-model-config`                      | Provider           | 直接复用        |
| mcpService         | `mcp.get-agent-configs`, `mcp.test-connection`, `mcp.sync-to-agents` | Provider           | 直接复用 + 扩展 |
| database           | `database.get-conversation-messages`                                 | Provider           | 直接复用        |
| previewHistory     | `preview-history.list/save/get-content`                              | Provider           | 直接复用        |
| preview            | `preview.open`                                                       | Emitter            | 直接复用        |
| document           | `document.convert`                                                   | Provider           | 直接复用        |
| windowControls     | `window-controls:minimize/maximize/close`                            | Provider + Emitter | 直接复用        |
| webui              | `webui.start/stop/get-status`                                        | Provider + Emitter | 直接复用        |
| channel            | `channel.enable-plugin`, `channel.approve-pairing` 等                | Provider + Emitter | 直接复用        |

---

## HW Studio 新增通道

### 命名规范

HW Studio 新增通道统一使用 `hw.` 前缀，避免与 AionUi 现有通道冲突：

```typescript
// 格式: hw.{domain}.{action}
'hw.device.detect'; // ✓
'hw.sensor.subscribe'; // ✓
'device:detect'; // ✗ 不使用冒号格式（与 AionUi 风格不一致）
```

### 通道定义

在 `src/common/ipcBridge.ts` 末尾新增 HW Studio 命名空间：

```typescript
// ==================== HW Studio API ====================

// 设备管理
export const hwDevice = {
  detect: bridge.buildProvider<DetectResponse, void>('hw.device.detect'),
  provision: bridge.buildProvider<ProvisionResponse, ProvisionRequest>('hw.device.provision'),
  list: bridge.buildProvider<DeviceListResponse, void>('hw.device.list'),
  status: bridge.buildProvider<StatusResponse, StatusRequest>('hw.device.status'),
  event: bridge.buildEmitter<DeviceEvent>('hw.device.event'),
};

// 固件管理
export const hwFirmware = {
  flash: bridge.buildProvider<FlashResponse, FlashRequest>('hw.firmware.flash'),
  progress: bridge.buildEmitter<FlashProgress>('hw.firmware.progress'),
};

// 传感器数据
export const hwSensor = {
  subscribe: bridge.buildProvider<SubscribeResponse, SubscribeRequest>('hw.sensor.subscribe'),
  unsubscribe: bridge.buildProvider<void, string>('hw.sensor.unsubscribe'),
  data: bridge.buildEmitter<SensorDataPush>('hw.sensor.data'),
  history: bridge.buildProvider<HistoryResponse, HistoryRequest>('hw.sensor.history'),
};

// 通知管理
export const hwNotify = {
  list: bridge.buildProvider<NotifyListResponse, void>('hw.notify.list'),
  configure: bridge.buildProvider<ConfigureResponse, ConfigureRequest>('hw.notify.configure'),
  test: bridge.buildProvider<TestResponse, TestRequest>('hw.notify.test'),
  toggle: bridge.buildProvider<void, ToggleRequest>('hw.notify.toggle'),
};

// 智能家居
export const hwSmartHome = {
  scan: bridge.buildProvider<ScanResponse, ScanRequest>('hw.smarthome.scan'),
  list: bridge.buildProvider<SmartDeviceListResponse, void>('hw.smarthome.list'),
  register: bridge.buildProvider<RegisterResponse, RegisterRequest>('hw.smarthome.register'),
  control: bridge.buildProvider<ControlResponse, ControlRequest>('hw.smarthome.control'),
  event: bridge.buildEmitter<SmartHomeEvent>('hw.smarthome.event'),
};

// 方案管理
export const hwSolution = {
  list: bridge.buildProvider<SolutionListResponse, SolutionListRequest>('hw.solution.list'),
  push: bridge.buildProvider<PushResponse, PushRequest>('hw.solution.push'),
  getScript: bridge.buildProvider<ScriptResponse, ScriptRequest>('hw.solution.get-script'),
};

// 告警
export const hwAlert = {
  history: bridge.buildProvider<AlertHistoryResponse, AlertHistoryRequest>('hw.alert.history'),
  event: bridge.buildEmitter<AlertEvent>('hw.alert.event'),
};

// 驱动
export const hwDriver = {
  check: bridge.buildProvider<DriverStatusResponse, void>('hw.driver.check'),
  install: bridge.buildProvider<InstallResultResponse, void>('hw.driver.install'),
};
```

### 新增通道总览

| ID     | 通道名                 | 模式     | Bridge 文件       | 服务  |
| ------ | ---------------------- | -------- | ----------------- | ----- |
| IPC-01 | hw.device.detect       | Provider | hwDeviceBridge    | NS-02 |
| IPC-02 | hw.device.provision    | Provider | hwDeviceBridge    | NS-01 |
| IPC-03 | hw.device.list         | Provider | hwDeviceBridge    | NS-02 |
| IPC-04 | hw.device.status       | Provider | hwDeviceBridge    | NS-02 |
| IPC-05 | hw.device.event        | Emitter  | hwDeviceBridge    | NS-02 |
| IPC-06 | hw.firmware.flash      | Provider | hwFirmwareBridge  | NS-04 |
| IPC-07 | hw.firmware.progress   | Emitter  | hwFirmwareBridge  | NS-04 |
| IPC-08 | hw.sensor.subscribe    | Provider | hwSensorBridge    | NS-01 |
| IPC-09 | hw.sensor.data         | Emitter  | hwSensorBridge    | NS-01 |
| IPC-10 | hw.sensor.history      | Provider | hwSensorBridge    | DB-03 |
| IPC-11 | hw.notify.list         | Provider | hwNotifyBridge    | NS-08 |
| IPC-12 | hw.notify.configure    | Provider | hwNotifyBridge    | NS-08 |
| IPC-13 | hw.notify.test         | Provider | hwNotifyBridge    | NS-08 |
| IPC-14 | hw.notify.toggle       | Provider | hwNotifyBridge    | NS-08 |
| IPC-15 | hw.smarthome.scan      | Provider | hwSmartHomeBridge | NS-07 |
| IPC-16 | hw.smarthome.list      | Provider | hwSmartHomeBridge | NS-07 |
| IPC-17 | hw.smarthome.register  | Provider | hwSmartHomeBridge | NS-07 |
| IPC-18 | hw.smarthome.control   | Provider | hwSmartHomeBridge | NS-09 |
| IPC-19 | hw.smarthome.event     | Emitter  | hwSmartHomeBridge | NS-07 |
| IPC-20 | hw.solution.list       | Provider | hwSolutionBridge  | DB-04 |
| IPC-21 | hw.solution.push       | Provider | hwSolutionBridge  | NS-05 |
| IPC-22 | hw.solution.get-script | Provider | hwSolutionBridge  | DB-04 |
| IPC-23 | hw.driver.check        | Provider | hwDriverBridge    | NS-03 |
| IPC-24 | hw.driver.install      | Provider | hwDriverBridge    | NS-03 |
| IPC-25 | hw.alert.history       | Provider | hwAlertBridge     | DB-08 |
| IPC-26 | hw.alert.event         | Emitter  | hwAlertBridge     | NS-05 |

---

## 通道详细定义

### IPC-01: hw.device.detect（设备检测）

| 项          | 描述                        |
| ----------- | --------------------------- |
| **模式**    | Provider (Request-Response) |
| **方向**    | Renderer → Main → Renderer  |
| **关联 RC** | RC-07 DeviceInitDialog      |
| **关联 NS** | NS-02 DeviceDetector        |
| **关联 DS** | DS-02                       |

**请求**：无参数（扫描所有串口）

**响应**：

```typescript
interface DetectResponse {
  devices: {
    port: string; // COM3
    vendorId: string; // 303A
    productId: string; // 1001
    chipModel: string; // ESP32-S3
    hasFirmware: boolean;
    firmwareVersion?: string;
  }[];
}
```

---

### IPC-02: hw.device.provision（设备配网）

| 项          | 描述                  |
| ----------- | --------------------- |
| **模式**    | Provider              |
| **关联 RC** | RC-08 WifiSetupDialog |
| **关联 NS** | NS-01 SerialBridge    |
| **关联 DS** | DS-01                 |

**请求**：

```typescript
interface ProvisionRequest {
  port: string; // 串口路径
  ssid: string; // WiFi 名称
  password: string; // WiFi 密码
}
```

**响应**：

```typescript
interface ProvisionResponse {
  success: boolean;
  deviceId: string; // 分配的设备 ID
  ipAddress?: string; // 设备 IP
  error?: string;
}
```

---

### IPC-04: hw.device.status（设备状态）

| 项          | 描述                  |
| ----------- | --------------------- |
| **模式**    | Provider              |
| **关联 RC** | RC-02 DevicePanelPage |
| **关联 DS** | DS-03                 |

**请求**：

```typescript
interface StatusRequest {
  deviceId: string;
}
```

**响应**：

```typescript
interface StatusResponse {
  deviceId: string;
  status: 'online' | 'offline';
  ipAddress: string;
  firmwareVersion: string;
  freeMemory: number;
  cpuFreq: number;
  uptime: number;
  chipTemp: number;
  activeSolution?: {
    id: string;
    name: string;
  };
  sensorModules: {
    id: string;
    name: string;
    type: string;
    status: string;
    battery: number;
    lastReading: Record<string, number>;
  }[];
}
```

---

### IPC-05: hw.device.event（设备事件推送）

| 项          | 描述                              |
| ----------- | --------------------------------- |
| **模式**    | Emitter (Main → Renderer)         |
| **关联 RC** | RC-10 DeviceNotification          |
| **关联 DE** | DE-01, DE-02, DE-04, DE-05, DE-06 |

**推送数据**：

```typescript
interface DeviceEvent {
  type: 'discovered' | 'online' | 'offline' | 'disconnected' | 'module_found';
  deviceId?: string;
  port?: string;
  data: Record<string, any>;
  timestamp: number;
}
```

---

### IPC-06: hw.firmware.flash（固件烧录）

| 项          | 描述                      |
| ----------- | ------------------------- |
| **模式**    | Provider                  |
| **关联 RC** | RC-09 FirmwareFlashDialog |
| **关联 NS** | NS-04                     |

**请求**：

```typescript
interface FlashRequest {
  port: string;
  firmwareId: string; // 固件版本标识
  eraseFlash?: boolean;
}
```

**响应**：

```typescript
interface FlashResponse {
  success: boolean;
  version: string;
  error?: string;
}
```

---

### IPC-07: hw.firmware.progress（烧录进度推送）

| 项          | 描述    |
| ----------- | ------- |
| **模式**    | Emitter |
| **关联 RC** | RC-09   |

**推送数据**：

```typescript
interface FlashProgress {
  stage: 'connecting' | 'erasing' | 'writing' | 'verifying' | 'done' | 'error';
  percent: number;
  message: string;
}
```

---

### IPC-08: hw.sensor.subscribe（订阅传感器数据）

| 项          | 描述                 |
| ----------- | -------------------- |
| **模式**    | Provider（启动订阅） |
| **关联 RC** | RC-03 DashboardPage  |

**请求**：

```typescript
interface SubscribeRequest {
  deviceId: string;
  interval?: number; // 轮询间隔 ms，默认 2000
}
```

**响应**：

```typescript
interface SubscribeResponse {
  subscriptionId: string; // 用于取消订阅
  success: boolean;
}
```

---

### IPC-09: hw.sensor.data（传感器数据推送）

| 项          | 描述                |
| ----------- | ------------------- |
| **模式**    | Emitter             |
| **关联 RC** | RC-03 DashboardPage |
| **关联 DE** | DE-07               |

**推送数据**：

```typescript
interface SensorDataPush {
  deviceId: string;
  moduleId?: string; // null = 基座内置
  moduleName?: string;
  readings: Record<string, number>;
  quality: 'normal' | 'abnormal' | 'expired';
  timestamp: number;
}
```

---

### IPC-10: hw.sensor.history（传感器历史数据）

| 项          | 描述                |
| ----------- | ------------------- |
| **模式**    | Provider            |
| **关联 RC** | RC-03 DashboardPage |

**请求**：

```typescript
interface HistoryRequest {
  deviceId: string;
  moduleId?: string;
  startTime: number; // Unix ms
  endTime: number;
  limit?: number; // 最大条数，默认 1000
}
```

**响应**：

```typescript
interface HistoryResponse {
  data: {
    readings: Record<string, number>;
    timestamp: number;
  }[];
  total: number;
}
```

---

### IPC-12: hw.notify.configure（配置通知渠道）

| 项          | 描述                     |
| ----------- | ------------------------ |
| **模式**    | Provider                 |
| **关联 RC** | RC-05 NotifySettingsPage |
| **关联 NS** | NS-08                    |

**请求**：

```typescript
interface ConfigureNotifyRequest {
  channelType: ChannelType;
  config: {
    // Telegram
    botToken?: string;
    chatId?: string;
    // Server酱
    sendKey?: string;
    // Bark
    deviceKey?: string;
    serverUrl?: string;
    // Email
    smtpHost?: string;
    smtpPort?: number;
    smtpUser?: string;
    smtpPass?: string;
    recipient?: string;
    // Webhook
    url?: string;
    headers?: Record<string, string>;
  };
}
```

**响应**：

```typescript
interface ConfigureNotifyResponse {
  success: boolean;
  error?: string;
}
```

---

### IPC-15: hw.smarthome.scan（扫描智能设备）

| 项          | 描述                |
| ----------- | ------------------- |
| **模式**    | Provider            |
| **关联 RC** | RC-04 SmartHomePage |
| **关联 NS** | NS-07               |

**请求**：

```typescript
interface ScanRequest {
  protocols?: SmartProtocol[]; // 可选，默认全部
  timeout?: number; // 超时 ms，默认 5000
}
```

**响应**：

```typescript
interface ScanResponse {
  devices: {
    id: string;
    name: string;
    protocol: SmartProtocol;
    address: string;
    model?: string;
    capabilities: string[];
    isRegistered: boolean;
  }[];
}
```

---

### IPC-18: hw.smarthome.control（控制智能设备）

| 项          | 描述                |
| ----------- | ------------------- |
| **模式**    | Provider            |
| **关联 RC** | RC-04 SmartHomePage |
| **关联 NS** | NS-09               |

**请求**：

```typescript
interface ControlRequest {
  deviceId: string;
  action: string; // "power_on", "close", "set_brightness" 等
  params?: Record<string, any>;
}
```

**响应**：

```typescript
interface ControlResponse {
  success: boolean;
  latency: number;
  error?: string;
}
```

---

### IPC-21: hw.solution.push（推送方案）

| 项          | 描述           |
| ----------- | -------------- |
| **模式**    | Provider       |
| **关联 RC** | RC-01 ChatPage |
| **关联 NS** | NS-05          |

**请求**：

```typescript
interface PushRequest {
  solutionId: string;
  deviceId: string;
}
```

**响应**：

```typescript
interface PushResponse {
  success: boolean;
  configVersion: number;
  scriptVersion: number;
  error?: string;
}
```

---

### IPC-26: hw.alert.event（告警事件推送）

| 项          | 描述                     |
| ----------- | ------------------------ |
| **模式**    | Emitter                  |
| **关联 RC** | RC-10 DeviceNotification |
| **关联 DE** | DE-13                    |

**推送数据**：

```typescript
interface AlertEvent {
  deviceId: string;
  ruleId: string;
  condition: string; // "温度 > 35°C"
  triggerValue: number;
  actions: string[]; // ["notify:telegram", "smarthome:curtain:close"]
  timestamp: number;
}
```

---

## Bridge 文件结构

```
src/process/bridge/
├── index.ts                         # initAllBridges() 入口
│
├── AionUi 已有 Bridge（20 个）────────
│   ├── acpConversationBridge.ts
│   ├── applicationBridge.ts
│   ├── authBridge.ts
│   ├── channelBridge.ts
│   ├── codexConversationBridge.ts
│   ├── conversationBridge.ts
│   ├── databaseBridge.ts
│   ├── dialogBridge.ts
│   ├── documentBridge.ts
│   ├── fileWatchBridge.ts
│   ├── fsBridge.ts
│   ├── geminiBridge.ts
│   ├── geminiConversationBridge.ts
│   ├── mcpBridge.ts
│   ├── modelBridge.ts
│   ├── previewHistoryBridge.ts
│   ├── shellBridge.ts
│   ├── updateBridge.ts
│   ├── webuiBridge.ts
│   └── windowControlsBridge.ts
│
├── HW Studio 新增 Bridge（8 个）────────
│   ├── hwDeviceBridge.ts            # IPC-01~05
│   ├── hwFirmwareBridge.ts          # IPC-06~07
│   ├── hwSensorBridge.ts            # IPC-08~10
│   ├── hwNotifyBridge.ts            # IPC-11~14
│   ├── hwSmartHomeBridge.ts         # IPC-15~19
│   ├── hwSolutionBridge.ts          # IPC-20~22
│   ├── hwAlertBridge.ts             # IPC-25~26
│   └── hwDriverBridge.ts            # IPC-23~24
│
├── services/
│   └── WebuiService.ts
└── migrationUtils.ts
```

---

## 通道统计

| 类型     | AionUi 已有 | HW Studio 新增 | 合计    |
| -------- | ----------- | -------------- | ------- |
| Provider | ~60         | 19             | ~79     |
| Emitter  | ~12         | 7              | ~19     |
| **合计** | **~72**     | **26**         | **~98** |

> AionUi 实际通道数远多于初始估计，因为 fs、mcpService、channel 等命名空间包含大量子通道。
