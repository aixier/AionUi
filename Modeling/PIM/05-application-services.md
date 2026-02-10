# PIM-05: 应用服务层（Application Services）

> 层级：PIM（平台无关模型）
> DDD 核心：编排领域服务、处理用例事务
> 追溯：AS → DS（领域服务）→ UC（用例）

## 应用服务 vs 领域服务

|      | 应用服务                          | 领域服务                 |
| ---- | --------------------------------- | ------------------------ |
| 职责 | 编排流程、管理事务、处理 DTO 转换 | 封装领域逻辑             |
| 知识 | 知道"做什么"（用例流程）          | 知道"怎么做"（业务规则） |
| 依赖 | 依赖领域服务 + 仓储               | 不依赖应用服务           |
| 对应 | 1 个用例 ≈ 1 个应用服务方法       | 可被多个应用服务复用     |

## 应用服务总览

| ID    | 服务名                   | 对应用例 | 编排的领域服务                    |
| ----- | ------------------------ | -------- | --------------------------------- |
| AS-01 | SetupAppService          | UC-01    | 驱动安装、AI 检测、数据库初始化   |
| AS-02 | DeviceInitAppService     | UC-02    | DS-02, DS-01                      |
| AS-03 | SolutionAppService       | UC-03    | DS-04, DS-05, DS-02, DS-09, DS-08 |
| AS-04 | DeviceMonitorAppService  | UC-04    | DS-03                             |
| AS-05 | NotifyConfigAppService   | UC-05    | DS-08                             |
| AS-06 | SmartHomeAppService      | UC-06    | DS-09, DS-10                      |
| AS-07 | ScriptEditAppService     | UC-07    | DS-05                             |
| AS-08 | AlertAppService          | UC-08    | DS-06, DS-08, DS-10               |
| AS-09 | FirmwareUpdateAppService | UC-09    | DS-01                             |
| AS-10 | DataAnalysisAppService   | UC-10    | DS-03                             |
| AS-11 | MultiDeviceAppService    | UC-11    | DS-02                             |
| AS-12 | DebugAppService          | UC-12    | 设备 REPL 通信                    |

---

## AS-01: SetupAppService（安装与启动）

**对应用例**：UC-01 安装与首次启动
**关联用户故事**：US-01, US-02
**关联业务流程**：BP-01

### 流程编排

```
SetupAppService.firstLaunch()
│
├── 1. 检测操作系统类型
├── 2. 检查 USB 驱动是否已安装
│   ├── 未安装 → 静默安装捆绑驱动
│   └── 已安装 → 跳过
├── 3. 初始化 SQLite 数据库
│   ├── 创建 tables（devices, solutions, sensor_data, notifications, smart_devices）
│   └── 写入默认配置（桌面通知=开启）
├── 4. 检测 Claude Code CLI
│   ├── 已安装 → 绑定 ACP 通道
│   └── 未安装 → 提示安装或使用内置 AI
├── 5. 启动内嵌 MCP Servers（device-mcp, sensor-mcp）
└── 6. 显示 AI 对话主界面
```

### 接口

```
SetupAppService {
  // 首次启动完整流程
  firstLaunch(): Result<AppState, SetupError>

  // 正常启动（非首次）
  launch(): Result<AppState, LaunchError>

  // 检查系统环境
  checkEnvironment(): EnvironmentStatus
}
```

### 依赖

| 依赖            | 说明                 |
| --------------- | -------------------- |
| DriverInstaller | USB 驱动安装         |
| DatabaseManager | SQLite 初始化        |
| AcpDetector     | Claude Code CLI 检测 |
| McpEmbedded     | MCP Server 启动      |

---

## AS-02: DeviceInitAppService（设备初始化）

**对应用例**：UC-02 设备初始化与配网
**关联用户故事**：US-03, US-04
**关联业务流程**：BP-02

### 流程编排

```
DeviceInitAppService.initializeDevice(port)
│
├── 1. DS-02.identifyDevice(port)        → 确认是 ESP32 设备
├── 2. DS-01.checkFirmware(device)       → 检查是否需要烧录
│   ├── 需要 → DS-01.flashFirmware()
│   └── 不需要 → 跳过
├── 3. [等待用户通过 AI 对话输入 WiFi 信息]
├── 4. DS-01.provisionWifi(device, wifi) → 写入 WiFi 凭证
├── 5. DS-01.verifyConnection(device)    → 验证连接
│   ├── 成功 → 显示 IP，提示可拔线
│   └── 失败 → 重试 → AP 热点兜底
└── 6. 发布 DeviceOnline 事件
```

### 接口

```
DeviceInitAppService {
  // 完整初始化流程
  initializeDevice(port: SerialPortInfo): Result<BaseDevice, InitError>

  // 仅配网（设备已有固件）
  provisionOnly(device: BaseDevice, wifi: WifiCredential): Result<BaseDevice, ProvisionError>

  // 获取待初始化设备列表
  getPendingDevices(): BaseDevice[]
}
```

### 依赖

| 依赖          | 领域服务                        |
| ------------- | ------------------------------- |
| 设备识别      | DS-02 DeviceDetectionService    |
| 固件烧录+配网 | DS-01 DeviceProvisioningService |

---

## AS-03: SolutionAppService（方案创建与管理）

**对应用例**：UC-03 创建智能设备方案
**关联用户故事**：US-05, US-06, US-07
**关联业务流程**：BP-03

### 流程编排

```
SolutionAppService.createFromNaturalLanguage(userInput)
│
├── 1. DS-04.parseIntent(userInput)           → 解析意图
├── 2. DS-04.checkHardwareReady(intent)       → 检查硬件就绪
│   ├── 传感器：DS-02.getPendingDevices()     → 列出可用模块
│   ├── 通知：DS-08.getChannelStatuses()      → 列出可用渠道
│   └── 智能设备：DS-09.getDiscoveredDevices() → 列出可用设备
├── 3. [与用户确认硬件和服务]
│   ├── 缺少传感器 → 提示购买
│   ├── 缺少通知渠道 → 引导配置（转 AS-05）
│   └── 缺少智能设备 → 展示发现列表（转 AS-06）
├── 4. DS-04.generateConfig(intent, hardware)  → 生成 config.json
├── 5. DS-04.generateScript(intent, config)    → 生成 user_script.py
├── 6. [预览方案，等待用户确认]
├── 7. DS-05.deploy(solution)                  → 推送到设备
└── 8. 发布 SolutionPushed 事件
```

### 接口

```
SolutionAppService {
  // 从自然语言创建方案（核心流程）
  createFromNaturalLanguage(userInput: string, deviceId: DeviceId): Result<Solution, CreateError>

  // 获取方案列表
  listSolutions(deviceId?: DeviceId): Solution[]

  // 获取方案详情
  getSolution(solutionId: SolutionId): Solution

  // 重新推送方案
  redeploy(solutionId: SolutionId): Result<void, DeployError>

  // 删除方案
  deleteSolution(solutionId: SolutionId): Result<void, DeleteError>
}
```

### 依赖

| 依赖         | 领域服务                          |
| ------------ | --------------------------------- |
| 方案生成     | DS-04 SolutionGenerationService   |
| 方案推送     | DS-05 SolutionDeployService       |
| 硬件检查     | DS-02 DeviceDetectionService      |
| 通知检查     | DS-08 NotificationDispatchService |
| 智能设备检查 | DS-09 LanDiscoveryService         |

---

## AS-04: DeviceMonitorAppService（设备监控）

**对应用例**：UC-04 查看设备状态与数据
**关联用户故事**：US-08, US-09

### 流程编排

```
DeviceMonitorAppService.startMonitoring(deviceId)
│
├── 1. 获取设备基本信息（状态、IP、固件版本）
├── 2. 获取传感器模块列表
├── 3. DS-03.subscribe(deviceId)   → 订阅实时数据流
├── 4. DS-03.getHistory(deviceId)  → 获取历史数据（仪表盘图表）
└── 5. 持续监控 → 更新 UI
```

### 接口

```
DeviceMonitorAppService {
  // 开始监控设备
  startMonitoring(deviceId: DeviceId): MonitorSession

  // 停止监控
  stopMonitoring(sessionId: string): void

  // 获取设备概览
  getDeviceOverview(deviceId: DeviceId): DeviceOverview

  // 获取传感器历史数据
  getSensorHistory(deviceId: DeviceId, range: TimeRange): SensorHistory
}
```

---

## AS-05: NotifyConfigAppService（通知配置）

**对应用例**：UC-05 配置通知渠道
**关联用户故事**：US-10, US-11
**关联业务流程**：BP-04

### 流程编排

```
NotifyConfigAppService.configureChannel(channelType, credential)
│
├── 1. DS-08.configureChannel(channel, credential)  → 保存凭证
├── 2. DS-08.testChannel(channelId)                  → 发送测试通知
│   ├── 成功 → 标记渠道为"已配置"
│   └── 失败 → 提示用户检查凭证
└── 3. 发布 NotifyChannelConfigured 事件
```

### 接口

```
NotifyConfigAppService {
  // 获取所有渠道列表和状态
  getChannels(): NotificationChannel[]

  // 配置某个渠道
  configureChannel(type: ChannelType, credential: ChannelCredential): Result<void, ConfigError>

  // 测试某个渠道
  testChannel(channelId: ChannelId): Result<void, TestError>

  // 启用/禁用渠道
  toggleChannel(channelId: ChannelId, enabled: boolean): void
}
```

---

## AS-06: SmartHomeAppService（智能家居管理）

**对应用例**：UC-06 管理局域网智能设备
**关联用户故事**：US-12, US-13
**关联业务流程**：BP-05

### 流程编排

```
SmartHomeAppService.discoverAndRegister()
│
├── 1. DS-09.startScan()                  → 多协议扫描
├── 2. DS-09.getDiscoveredDevices()        → 获取发现结果
├── 3. [展示设备列表，用户选择注册]
├── 4. DS-09.registerDevice(id, name)      → 注册到系统
├── 5. 更新 config.json integrations.smarthome
└── 6. 发布 SmartDeviceRegistered 事件
```

### 接口

```
SmartHomeAppService {
  // 扫描局域网设备
  scanDevices(): SmartDevice[]

  // 注册设备
  registerDevice(deviceId: SmartDeviceId, name: string): Result<SmartDevice, RegisterError>

  // 获取已注册设备列表
  getRegisteredDevices(): SmartDevice[]

  // 手动控制设备（测试用）
  controlDevice(deviceId: SmartDeviceId, action: string, params?: any): Result<void, ControlError>

  // 刷新设备状态
  refreshAll(): SmartDevice[]
}
```

---

## AS-07: ScriptEditAppService（脚本编辑）

**对应用例**：UC-07 编辑与推送脚本
**关联用户故事**：US-14

### 接口

```
ScriptEditAppService {
  // 获取当前方案的脚本
  getScript(solutionId: SolutionId): Script

  // 保存并推送脚本
  saveAndPush(solutionId: SolutionId, source: string): Result<void, PushError>

  // 获取 hwos API 自动补全列表
  getApiCompletions(): CompletionItem[]

  // 语法校验
  validateScript(source: string): ValidationResult
}
```

---

## AS-08: AlertAppService（告警处理）

**对应用例**：UC-08 接收告警通知
**关联用户故事**：US-15
**关联业务流程**：BP-06

### 流程编排（被动触发，由事件驱动）

```
AlertAppService.handleAutomationTrigger(event: AutomationTriggered)
│
├── 1. 解析动作列表
├── 2. 对每个动作：
│   ├── notify → DS-08.dispatch(message)     → 多渠道分发通知
│   ├── smarthome → DS-10.control(device, action) → 控制智能设备
│   └── character → [发送到设备端角色引擎]
├── 3. 记录触发日志到 SQLite
└── 4. 更新 UI 告警列表
```

### 接口

```
AlertAppService {
  // 处理自动化触发事件
  handleAutomationTrigger(event: AutomationTriggered): void

  // 获取告警历史
  getAlertHistory(range: TimeRange): AlertRecord[]

  // 清除告警
  clearAlert(alertId: string): void
}
```

---

## AS-09: FirmwareUpdateAppService（固件更新）

**对应用例**：UC-09 固件更新
**关联用户故事**：US-16

### 接口

```
FirmwareUpdateAppService {
  // 检查更新
  checkUpdate(deviceId: DeviceId): UpdateInfo?

  // 执行 OTA 更新
  performUpdate(deviceId: DeviceId, firmware: Firmware): Result<void, UpdateError>

  // 获取更新进度
  getProgress(deviceId: DeviceId): UpdateProgress
}
```

---

## AS-10: DataAnalysisAppService（数据分析）

**对应用例**：UC-10 AI 数据分析
**关联用户故事**：US-17

### 接口

```
DataAnalysisAppService {
  // 自然语言分析请求
  analyzeByQuery(query: string, deviceId: DeviceId): AnalysisReport

  // 获取趋势报告
  getTrendReport(deviceId: DeviceId, range: TimeRange): TrendReport

  // 获取异常报告
  getAnomalyReport(deviceId: DeviceId, range: TimeRange): AnomalyReport
}
```

---

## AS-11: MultiDeviceAppService（多设备管理）

**对应用例**：UC-11 管理多个基座设备
**关联用户故事**：US-18

### 接口

```
MultiDeviceAppService {
  // 获取所有设备列表
  listDevices(): BaseDevice[]

  // 切换当前活跃设备
  switchDevice(deviceId: DeviceId): void

  // 获取当前活跃设备
  getActiveDevice(): BaseDevice

  // 设备分组管理
  setDeviceGroup(deviceId: DeviceId, group: string): void
}
```

---

## AS-12: DebugAppService（调试）

**对应用例**：UC-12 调试设备
**关联用户故事**：US-19

### 接口

```
DebugAppService {
  // 发送 REPL 命令
  executeCommand(deviceId: DeviceId, command: string): Result<string, ReplError>

  // 获取设备日志
  getDeviceLogs(deviceId: DeviceId, lines: number): string[]

  // 重启设备
  restartDevice(deviceId: DeviceId): Result<void, RestartError>
}
```

---

## 应用服务编排关系

```
用户操作                    应用服务                        领域服务
────────────────────────────────────────────────────────────────────
"帮我做温度计" ──→ AS-03 SolutionApp ──→ DS-04 生成 + DS-05 推送
                       │
                       ├──→ DS-02 检查硬件
                       ├──→ DS-08 检查通知
                       └──→ DS-09 检查智能设备

插入 USB 线 ──────→ AS-02 DeviceInit ──→ DS-02 检测 + DS-01 配网

"看看数据" ───────→ AS-04 DeviceMonitor → DS-03 数据流

温度超标 ─────────→ AS-08 Alert ────────→ DS-08 通知 + DS-10 控制
（设备端触发）
```

## 事务边界

| 应用服务           | 事务范围  | 说明                               |
| ------------------ | --------- | ---------------------------------- |
| AS-02 DeviceInit   | 烧录+配网 | 烧录失败不影响后续重试             |
| AS-03 SolutionApp  | 生成+推送 | 推送失败保留方案草稿               |
| AS-05 NotifyConfig | 配置+测试 | 测试失败不保存配置                 |
| AS-08 Alert        | 通知+控制 | 各动作独立执行，部分失败不阻塞其他 |
