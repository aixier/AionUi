# PIM-03: 领域服务（Domain Services）

> 层级：PIM（平台无关模型）
> DDD 核心：封装不属于单一实体的领域逻辑
> 追溯：DS → BC（限界上下文）→ UC（用例）

## 领域服务总览

| ID    | 服务名                      | 限界上下文 | 关联用例     | 职责                     |
| ----- | --------------------------- | ---------- | ------------ | ------------------------ |
| DS-01 | DeviceProvisioningService   | BC-01      | UC-02        | 设备配网（USB→WiFi）     |
| DS-02 | DeviceDetectionService      | BC-01      | UC-02        | USB/ESP-NOW 设备检测     |
| DS-03 | SensorDataService           | BC-01      | UC-04, UC-10 | 传感器数据收集与流式传输 |
| DS-04 | SolutionGenerationService   | BC-02      | UC-03        | AI 驱动的方案生成        |
| DS-05 | SolutionDeployService       | BC-02      | UC-03, UC-07 | 方案推送到设备           |
| DS-06 | AutomationEvalService       | BC-02      | UC-03, UC-08 | 自动化规则评估           |
| DS-07 | CharacterMappingService     | BC-03      | UC-03        | 传感器数据→角色表情映射  |
| DS-08 | NotificationDispatchService | BC-04      | UC-05, UC-08 | 多渠道通知分发           |
| DS-09 | LanDiscoveryService         | BC-05      | UC-06        | 局域网智能设备扫描       |
| DS-10 | SmartHomeControlService     | BC-05      | UC-06        | 智能设备控制             |

---

## DS-01: DeviceProvisioningService

**限界上下文**：BC-01 设备管理
**关联用例**：UC-02 设备初始化与配网
**关联用户故事**：US-03, US-04
**关联业务流程**：BP-02
**关联 ADR**：ADR-009

### 职责

管理设备从"已发现"到"在线"的完整配网流程。

### 接口

```
DeviceProvisioningService {
  // 检查设备是否需要烧录固件
  checkFirmware(device: BaseDevice): FirmwareCheckResult

  // 烧录 HW-OS 固件（调用 esptool）
  flashFirmware(device: BaseDevice, firmware: Firmware): Result<void, FlashError>

  // 通过 USB 串口写入 WiFi 凭证
  provisionWifi(device: BaseDevice, wifi: WifiCredential): Result<IPAddress, ProvisionError>

  // 验证设备 WiFi 连接成功
  verifyConnection(device: BaseDevice): Result<DeviceInfo, ConnectionError>

  // 完整配网流程（编排以上步骤）
  provision(device: BaseDevice, wifi: WifiCredential): Result<BaseDevice, ProvisionError>
}
```

### 业务规则

1. 检查固件：无 HW-OS → 烧录；已有 → 跳过
2. WiFi 凭证通过 USB 串口写入（JSON 格式）
3. 写入后等待设备上报 IP（超时 30 秒）
4. 连接失败 → 重试 2 次 → 启动 AP 热点兜底
5. 配网成功后发布 `DeviceOnline` 事件

### 发布事件

| 事件                  | 条件                 |
| --------------------- | -------------------- |
| DE-01 DeviceOnline    | 配网成功             |
| DE-03 FirmwareFlashed | 固件烧录完成         |
| DE-10 ProvisionFailed | 配网失败（通知用户） |

---

## DS-02: DeviceDetectionService

**限界上下文**：BC-01 设备管理
**关联用例**：UC-02 设备初始化
**关联用户故事**：US-03, US-06
**关联业务流程**：BP-02

### 职责

监听 USB 插拔事件和 ESP-NOW 广播，自动发现新设备和模块。

### 接口

```
DeviceDetectionService {
  // 开始监听 USB 插拔
  startUsbWatch(): void

  // 停止监听
  stopUsbWatch(): void

  // 扫描当前已连接的串口
  scanSerialPorts(): SerialPortInfo[]

  // 验证串口是否是 ESP32 设备
  identifyDevice(port: SerialPortInfo): Result<BaseDevice, IdentifyError>

  // 获取已发现但未初始化的设备列表
  getPendingDevices(): BaseDevice[]
}
```

### 业务规则

1. USB 监听：VID/PID 匹配 ESP32-S3 (0x303A:0x1001) 或常见 USB-UART (CP210x, CH340)
2. 插入后 3 秒内弹出检测提示
3. 已知设备（已有 DeviceId）自动跳过发现流程
4. ESP-NOW 模块发现由基座设备处理，结果通过 WiFi HTTP 上报给 HW Studio

### 发布事件

| 事件                         | 条件                    |
| ---------------------------- | ----------------------- |
| DE-04 DeviceDiscovered       | USB 检测到新 ESP32      |
| DE-05 SensorModuleDiscovered | 基座上报新 ESP-NOW 模块 |
| DE-06 DeviceDisconnected     | USB 拔出                |

---

## DS-03: SensorDataService

**限界上下文**：BC-01 设备管理
**关联用例**：UC-04 查看设备状态与数据，UC-10 AI 数据分析
**关联用户故事**：US-08, US-09, US-17

### 职责

收集、存储和流式传输传感器数据。

### 接口

```
SensorDataService {
  // 订阅实时数据流（WebSocket/SSE）
  subscribe(deviceId: DeviceId): Observable<SensorData>

  // 获取历史数据
  getHistory(deviceId: DeviceId, range: TimeRange): SensorData[]

  // 获取最新数据快照
  getLatest(deviceId: DeviceId): Map<ModuleId, SensorData>

  // AI 分析数据（调用 LLM）
  analyze(deviceId: DeviceId, range: TimeRange, query: string): AnalysisReport

  // 数据质量检查
  checkQuality(data: SensorData): DataQuality
}
```

### 业务规则

1. 数据通过 WiFi HTTP 轮询（2 秒间隔）或 WebSocket 实时推送
2. 数据存储到 SQLite（保留 7 天，可配置）
3. 异常数据标记但不丢弃
4. AI 分析调用 sensor-mcp.analyze 工具

### 发布事件

| 事件                     | 条件         |
| ------------------------ | ------------ |
| DE-07 SensorDataReceived | 新数据到达   |
| DE-08 SensorDataAbnormal | 数据质量异常 |

---

## DS-04: SolutionGenerationService

**限界上下文**：BC-02 方案自动化
**关联用例**：UC-03 创建智能设备方案
**关联用户故事**：US-05, US-07
**关联业务流程**：BP-03

### 职责

将用户的自然语言描述转化为可执行的 Config + Script 方案。

### 接口

```
SolutionGenerationService {
  // 解析用户意图
  parseIntent(userInput: string): UserIntent

  // 检查所需硬件是否就绪
  checkHardwareReady(intent: UserIntent): HardwareCheckResult

  // 生成 config.json
  generateConfig(intent: UserIntent, hardware: HardwareCheckResult): Config

  // 生成 user_script.py
  generateScript(intent: UserIntent, config: Config): Script

  // 完整生成流程（编排以上步骤）
  generate(userInput: string): Result<Solution, GenerationError>
}
```

### 业务规则

1. AI 解析意图：识别感知需求（传感器）、触发条件（阈值）、动作（通知/控制）
2. 硬件检查：
   - 传感器：已有 → 使用；未有 → 提示购买
   - 通知渠道：已配置 → 使用；未配置 → 引导配置
   - 智能设备：已注册 → 使用；未注册 → 展示发现列表
3. Config 生成遵循 config.json schema（DM-07）
4. Script 生成只使用 hwos.\* API
5. 生成后创建 Draft 状态的 Solution

### 发布事件

| 事件                  | 条件         |
| --------------------- | ------------ |
| DE-09 SolutionCreated | 方案生成完成 |

### 依赖的 MCP Tools

| Tool                  | 用途               |
| --------------------- | ------------------ |
| sensor-mcp.list_ports | 获取可用传感器列表 |
| device-mcp.status     | 获取设备当前状态   |

---

## DS-05: SolutionDeployService

**限界上下文**：BC-02 方案自动化
**关联用例**：UC-03 创建方案，UC-07 编辑推送脚本
**关联用户故事**：US-05, US-14

### 职责

将 Solution（Config + Script）推送到目标设备。

### 接口

```
SolutionDeployService {
  // 推送 config.json 到设备
  pushConfig(device: BaseDevice, config: Config): Result<void, PushError>

  // 推送 user_script.py 到设备
  pushScript(device: BaseDevice, script: Script): Result<void, PushError>

  // 完整推送流程
  deploy(solution: Solution): Result<void, DeployError>

  // 回滚到上一个方案
  rollback(device: BaseDevice): Result<void, RollbackError>
}
```

### 业务规则

1. 推送前检查设备在线
2. Config 通过 WiFi HTTP POST /api/config（JSON 格式）
3. Script 通过 WiFi HTTP POST /api/script（Python 源码）
4. 推送后设备 2 秒内热重载
5. 推送失败时保留原方案（不中断运行）
6. 回滚支持：保留最近 3 个版本

### 发布事件

| 事件                       | 条件     |
| -------------------------- | -------- |
| DE-11 SolutionPushed       | 推送成功 |
| DE-12 SolutionDeployFailed | 推送失败 |

### 依赖的 MCP Tools

| Tool                   | 用途         |
| ---------------------- | ------------ |
| device-mcp.push_config | 推送配置     |
| device-mcp.push_script | 推送脚本     |
| device-mcp.status      | 确认设备就绪 |

---

## DS-06: AutomationEvalService

**限界上下文**：BC-02 方案自动化
**关联用例**：UC-03, UC-08
**关联用户故事**：US-07, US-15
**关联业务流程**：BP-06

### 职责

评估自动化规则条件，触发对应动作。此服务运行在设备端（HW-OS），HW Studio 通过事件了解触发结果。

### 接口

```
AutomationEvalService {
  // 评估规则（在设备端执行）
  // HW Studio 端只接收触发事件

  // 获取规则触发历史
  getTriggerHistory(deviceId: DeviceId, range: TimeRange): TriggerRecord[]

  // 手动触发测试
  testTrigger(rule: AutomationRule): Result<void, TriggerError>
}
```

### 业务规则

1. 规则评估在设备端的 user_script.py 中执行
2. 触发时设备通过 WiFi HTTP 回调通知 HW Studio
3. HW Studio 记录触发历史到 SQLite
4. 冷却时间内不重复触发

### 发布事件

| 事件                      | 条件         |
| ------------------------- | ------------ |
| DE-13 AutomationTriggered | 规则条件满足 |

---

## DS-07: CharacterMappingService

**限界上下文**：BC-03 角色显示
**关联用例**：UC-03

### 职责

将传感器数据映射为角色表情。此服务运行在设备端（HW-OS 角色引擎），HW Studio 只管理映射规则配置。

### 接口

```
CharacterMappingService {
  // 获取默认映射规则
  getDefaultMappings(sensorType: SensorType): ExpressionMapping[]

  // 自定义映射规则
  setMapping(condition: Condition, expression: ExpressionType): void

  // 预览表情效果（在 HW Studio 中预览）
  previewExpression(expression: ExpressionType): ExpressionPreview
}
```

### 默认映射表

| 传感器 | 条件            | 表情   |
| ------ | --------------- | ------ |
| 温度   | < 10°C          | Shiver |
| 温度   | 10-30°C         | Happy  |
| 温度   | 30-35°C         | Sweat  |
| 温度   | > 35°C          | Alert  |
| 湿度   | > 80%           | Sweat  |
| CO2    | > 1000ppm       | Sad    |
| 光照   | < 10lux（夜间） | Sleep  |
| PIR    | 无人 30 分钟    | Sleep  |

---

## DS-08: NotificationDispatchService

**限界上下文**：BC-04 通知
**关联用例**：UC-05, UC-08
**关联用户故事**：US-10, US-11, US-15
**关联业务流程**：BP-04, BP-06

### 职责

接收通知请求，分发到所有启用的渠道。

### 接口

```
NotificationDispatchService {
  // 发送通知（分发到所有启用渠道）
  dispatch(message: NotifyMessage): DispatchResult[]

  // 发送到指定渠道
  sendTo(channelId: ChannelId, message: NotifyMessage): Result<void, SendError>

  // 配置渠道
  configureChannel(channel: NotificationChannel, credential: ChannelCredential): Result<void, ConfigError>

  // 测试渠道
  testChannel(channelId: ChannelId): Result<void, TestError>

  // 获取所有渠道状态
  getChannelStatuses(): Map<ChannelId, ChannelStatus>
}
```

### 业务规则

1. 分发策略（按通知级别）：
   | 级别 | 分发渠道 |
   |------|---------|
   | INFO | 仅桌面通知 |
   | WARNING | 桌面 + 用户配置的首选渠道 |
   | CRITICAL | 所有启用渠道 |

2. 冷却时间：同一来源的同一级别通知，60 秒内不重复发送
3. 失败重试：每个渠道独立重试 2 次，间隔 5 秒
4. 发送延迟 < 5 秒（从触发到通知送达）

### 发布事件

| 事件               | 条件                       |
| ------------------ | -------------------------- |
| DE-14 NotifySent   | 通知发送成功               |
| DE-15 NotifyFailed | 通知发送失败（所有重试后） |

---

## DS-09: LanDiscoveryService

**限界上下文**：BC-05 智能家居
**关联用例**：UC-06
**关联用户故事**：US-12
**关联业务流程**：BP-05

### 职责

局域网多协议扫描，发现智能家居设备。

### 接口

```
LanDiscoveryService {
  // 启动全协议扫描
  startScan(): void

  // 停止扫描
  stopScan(): void

  // 获取发现的设备列表
  getDiscoveredDevices(): SmartDevice[]

  // 刷新单个设备状态
  refreshDevice(deviceId: SmartDeviceId): Result<SmartDevice, RefreshError>

  // 注册设备（用户确认）
  registerDevice(deviceId: SmartDeviceId, name: string): Result<SmartDevice, RegisterError>
}
```

### 扫描协议

| 协议 | 库        | 发现目标               | 超时 |
| ---- | --------- | ---------------------- | ---- |
| mDNS | bonjour   | HomeAssistant, ESPHome | 5 秒 |
| miio | miio      | 米家, Aqara            | 5 秒 |
| MQTT | mqtt.js   | MQTT Broker + 设备     | 3 秒 |
| SSDP | node-ssdp | UPnP 设备              | 5 秒 |

### 业务规则

1. 启动时自动扫描一次
2. 后台每 5 分钟刷新在线状态
3. 手动刷新可随时触发
4. 设备去重：同一设备不同协议发现，合并为一条记录

### 发布事件

| 事件                        | 条件           |
| --------------------------- | -------------- |
| DE-16 SmartDeviceDiscovered | 扫描发现新设备 |
| DE-17 SmartDeviceRegistered | 用户确认注册   |
| DE-18 SmartDeviceOffline    | 心跳检测失败   |

---

## DS-10: SmartHomeControlService

**限界上下文**：BC-05 智能家居
**关联用例**：UC-06
**关联用户故事**：US-13
**关联业务流程**：BP-06（控制动作）

### 职责

通过适配器控制局域网智能设备。

### 接口

```
SmartHomeControlService {
  // 执行控制动作
  control(deviceId: SmartDeviceId, action: string, params?: any): Result<void, ControlError>

  // 获取设备当前状态
  getState(deviceId: SmartDeviceId): Result<Map<string, any>, StateError>

  // 获取设备能力列表
  getCapabilities(deviceId: SmartDeviceId): DeviceCapability[]
}
```

### 协议适配器

| 协议    | 控制方式       | 示例                                |
| ------- | -------------- | ----------------------------------- |
| miio    | UDP 局域网直控 | `miio.device.setPower(true)`        |
| MQTT    | Broker publish | `mqtt.publish("home/fan", "on")`    |
| HA REST | HTTP API       | `POST /api/services/switch/turn_on` |

### 业务规则

1. 控制前检查设备在线
2. 超时 5 秒视为控制失败
3. 失败时发布 SmartDeviceControlFailed 事件（触发通知）

### 发布事件

| 事件                           | 条件     |
| ------------------------------ | -------- |
| DE-19 SmartDeviceControlled    | 控制成功 |
| DE-20 SmartDeviceControlFailed | 控制失败 |

---

## 服务依赖关系

```
DS-04 SolutionGeneration
  │ 依赖
  ├─→ DS-02 DeviceDetection      （获取可用硬件）
  ├─→ DS-09 LanDiscovery         （获取可用智能设备）
  └─→ DS-08 NotificationDispatch  （获取可用通知渠道）

DS-05 SolutionDeploy
  │ 依赖
  └─→ DS-01 DeviceProvisioning   （设备必须已配网）

DS-06 AutomationEval
  │ 触发
  ├─→ DS-08 NotificationDispatch  （发送通知）
  ├─→ DS-10 SmartHomeControl      （控制设备）
  └─→ DS-07 CharacterMapping      （改变表情）

DS-08 NotificationDispatch
  │ 触发源
  ├── DS-06 AutomationEval        （自动化触发）
  ├── DS-02 DeviceDetection       （设备离线）
  └── DS-05 SolutionDeploy        （推送失败）
```
