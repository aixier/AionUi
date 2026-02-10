# PIM-01: 领域模型（Domain Model）

> 层级：PIM（平台无关模型）
> DDD 核心：聚合根、实体、值对象
> 追溯：DM → BC（限界上下文）→ UC（用例）

## 聚合根与实体总览

```
BC-01 设备管理            BC-02 方案自动化          BC-03 角色显示
┌─────────────────┐      ┌─────────────────┐      ┌────────────────┐
│ DM-01 BaseDevice│      │ DM-06 Solution  │      │ DM-10 Character│
│   (聚合根)      │      │   (聚合根)      │      │   (聚合根)     │
│                 │      │                 │      │                │
│ DM-02 SensorMod │      │ DM-07 Config    │      │ DM-11 Expression│
│ DM-03 SensorData│      │ DM-08 Script    │      │ DM-12 Animation │
│ DM-04 Connection│      │ DM-09 AutoRule  │      └────────────────┘
│ DM-05 DeviceInfo│      └─────────────────┘
└─────────────────┘
                          BC-04 通知                BC-05 智能家居
                         ┌────────────────┐        ┌────────────────┐
                         │ DM-13 NotifyCh │        │ DM-15 SmartDev │
                         │   (聚合根)     │        │   (聚合根)     │
                         │                │        │                │
                         │ DM-14 NotifyMsg│        │ DM-16 DeviceCap│
                         └────────────────┘        └────────────────┘
```

## DM-01: BaseDevice（基座设备）— 聚合根

**上下文**：BC-01 设备管理
**关联用例**：UC-02, UC-04, UC-09, UC-11, UC-12

| 属性            | 类型            | 说明                           |
| --------------- | --------------- | ------------------------------ |
| id              | DeviceId (UUID) | 唯一标识                       |
| name            | string          | 用户自定义名称（如"客厅基座"） |
| model           | DeviceModel     | 硬件型号（ESP32-S3-N16R8 等）  |
| status          | DeviceStatus    | 在线/离线/已发现               |
| ipAddress       | IPAddress?      | WiFi 连接后的 IP               |
| serialPort      | SerialPort?     | USB 连接时的串口               |
| firmwareVersion | SemVer          | HW-OS 版本                     |
| connection      | Connection      | 当前连接方式                   |
| sensorModules   | SensorModule[]  | 已注册的传感器模块             |
| activeSolution  | SolutionId?     | 当前运行的方案                 |
| systemInfo      | DeviceInfo      | 内存/CPU/运行时长              |
| createdAt       | DateTime        | 首次注册时间                   |
| updatedAt       | DateTime        | 最后更新时间                   |

**不变量**：

- 一个基座设备同一时间只运行一个 Solution
- 设备状态转换：已发现 → 在线（配网成功后）→ 离线（失联后）
- 只有在线状态的设备才能推送配置/脚本

**行为**：

- `provision(wifi: WifiCredential)` → 配网
- `pushSolution(solution: Solution)` → 推送方案
- `getStatus()` → 获取实时状态
- `updateFirmware(firmware: Firmware)` → OTA 更新

---

## DM-02: SensorModule（传感器模块）— 实体

**上下文**：BC-01 设备管理
**关联用例**：UC-03, UC-04

| 属性         | 类型            | 说明                           |
| ------------ | --------------- | ------------------------------ |
| id           | ModuleId (UUID) | 唯一标识                       |
| macAddress   | MACAddress      | ESP-NOW 地址                   |
| type         | SensorType      | 温湿度/CO2/土壤/PIR 等         |
| name         | string          | 用户自定义名称（如"卧室温度"） |
| status       | ModuleStatus    | 在线/离线/已发现/已注册        |
| battery      | BatteryLevel    | 电池电量百分比                 |
| lastSeen     | DateTime        | 最后心跳时间                   |
| parentDevice | DeviceId        | 所属基座设备                   |

**不变量**：

- 传感器模块必须属于某个基座设备
- 状态转换：已发现 → 已注册（用户确认后）→ 在线/离线

---

## DM-03: SensorData（传感器数据）— 值对象

**上下文**：BC-01 设备管理
**关联用例**：UC-04, UC-10

| 属性      | 类型                | 说明                                      |
| --------- | ------------------- | ----------------------------------------- |
| moduleId  | ModuleId            | 数据来源模块                              |
| readings  | Map<string, number> | 键值对（temperature: 25.5, humidity: 60） |
| timestamp | DateTime            | 采集时间                                  |
| quality   | DataQuality         | 正常/异常/过期                            |

**不变量**：

- 数据一旦采集不可修改（不可变值对象）
- 超过心跳间隔 3 倍的数据标记为"过期"

---

## DM-04: Connection（连接）— 值对象

**上下文**：BC-01 设备管理
**关联用例**：UC-02

| 属性         | 类型            | 说明                     |
| ------------ | --------------- | ------------------------ |
| type         | ConnectionType  | USB_SERIAL / WIFI_HTTP   |
| phase        | ConnectionPhase | PROVISIONING / OPERATING |
| serialPath   | string?         | USB 串口路径（如 COM3）  |
| httpEndpoint | URL?            | WiFi HTTP 地址           |

**业务规则**：

- 首次连接必须是 USB_SERIAL（配网阶段）
- 配网完成后切换为 WIFI_HTTP（运行阶段）
- 两种连接不同时存在

---

## DM-05: DeviceInfo（设备信息）— 值对象

**上下文**：BC-01 设备管理

| 属性        | 类型   | 说明               |
| ----------- | ------ | ------------------ |
| freeMemory  | number | 剩余内存 (bytes)   |
| cpuFreq     | number | CPU 频率 (MHz)     |
| uptime      | number | 运行时长 (seconds) |
| flashSize   | number | Flash 大小         |
| temperature | number | 芯片温度           |

---

## DM-06: Solution（方案）— 聚合根

**上下文**：BC-02 方案自动化
**关联用例**：UC-03, UC-07

| 属性         | 类型              | 说明                       |
| ------------ | ----------------- | -------------------------- |
| id           | SolutionId (UUID) | 唯一标识                   |
| name         | string            | 方案名称（如"温度报警器"） |
| description  | string            | 用户原始描述（自然语言）   |
| config       | Config            | 硬件配置（config.json）    |
| script       | Script            | 行为脚本（user_script.py） |
| targetDevice | DeviceId          | 目标设备                   |
| status       | SolutionStatus    | 草稿/已推送/运行中         |
| createdBy    | CreationMethod    | AI_GENERATED / MANUAL      |
| createdAt    | DateTime          | 创建时间                   |

**不变量**：

- 每个 Solution 必须包含 Config 和 Script
- Solution 只能推送到一个设备
- 推送后设备状态变为"运行中"

**行为**：

- `generate(intent: UserIntent)` → AI 生成配置+脚本
- `push(device: BaseDevice)` → 推送到设备
- `update(config: Config, script: Script)` → 更新方案

---

## DM-07: Config（配置）— 值对象

**上下文**：BC-02 方案自动化

| 属性         | 类型                | 说明                     |
| ------------ | ------------------- | ------------------------ |
| hardware     | HardwareDeclaration | 硬件声明（传感器、屏幕） |
| display      | DisplayConfig       | 角色 + 显示布局          |
| integrations | IntegrationConfig   | 通知渠道 + 智能家居      |
| metadata     | ConfigMetadata      | 版本、作者、描述         |

**结构**（对应 config.json）：

```
{
  "device": { "name", "sensors_builtin", "modules" },
  "display": { "character", "layout" },
  "integrations": {
    "notify": { "desktop", "telegram", "serverchan", "bark" },
    "smarthome": { "mijia": [], "mqtt": {}, "homeassistant": {} }
  }
}
```

---

## DM-08: Script（脚本）— 值对象

**上下文**：BC-02 方案自动化

| 属性          | 类型     | 说明                       |
| ------------- | -------- | -------------------------- |
| source        | string   | Python 源码                |
| entryFunction | string   | 入口函数名（默认 on_data） |
| dependencies  | string[] | 使用的 hwos API 列表       |
| version       | number   | 脚本版本号                 |

---

## DM-09: AutomationRule（自动化规则）— 实体

**上下文**：BC-02 方案自动化
**关联用例**：UC-03（包含在 Script 中）

| 属性      | 类型      | 说明                           |
| --------- | --------- | ------------------------------ |
| id        | RuleId    | 规则标识                       |
| condition | Condition | 触发条件（传感器 > 阈值）      |
| actions   | Action[]  | 执行动作列表（通知、控制设备） |
| cooldown  | Duration  | 冷却时间（避免重复触发）       |
| enabled   | boolean   | 是否启用                       |

**条件类型**：

- `ThresholdCondition`: sensor.value > threshold
- `TimeCondition`: cron 表达式
- `CompositeCondition`: AND/OR 组合

**动作类型**：

- `NotifyAction`: 发送通知
- `SmartHomeAction`: 控制智能设备
- `CharacterAction`: 改变角色表情
- `LogAction`: 记录日志

---

## DM-10: Character（角色）— 聚合根

**上下文**：BC-03 角色显示
**关联用例**：UC-03

| 属性              | 类型        | 说明                 |
| ----------------- | ----------- | -------------------- |
| id                | CharacterId | 角色标识             |
| name              | string      | 角色名称（如"小温"） |
| baseExpression    | Expression  | 默认表情             |
| currentExpression | Expression  | 当前表情             |
| animations        | Animation[] | 可用动画列表         |

---

## DM-11: Expression（表情）— 值对象

| 属性   | 类型           | 说明                                   |
| ------ | -------------- | -------------------------------------- |
| type   | ExpressionType | happy/sad/alert/sleep/sweat/shiver/... |
| eyes   | EyePattern     | 眼睛图案                               |
| mouth  | MouthPattern   | 嘴巴图案                               |
| extras | string[]       | 额外元素（汗滴、颤抖线等）             |

---

## DM-12: Animation（动画）— 值对象

| 属性     | 类型    | 说明        |
| -------- | ------- | ----------- |
| name     | string  | 动画名称    |
| frames   | Frame[] | 帧序列      |
| duration | number  | 总时长 (ms) |
| loop     | boolean | 是否循环    |

---

## DM-13: NotificationChannel（通知渠道）— 聚合根

**上下文**：BC-04 通知
**关联用例**：UC-05, UC-08

| 属性        | 类型              | 说明                                   |
| ----------- | ----------------- | -------------------------------------- |
| id          | ChannelId (UUID)  | 唯一标识                               |
| type        | ChannelType       | DESKTOP/TELEGRAM/SERVERCHAN/BARK/EMAIL |
| name        | string            | 显示名称                               |
| status      | ChannelStatus     | 未配置/已配置/测试通过                 |
| credentials | ChannelCredential | 密钥/Token（加密存储）                 |
| enabled     | boolean           | 是否启用                               |
| lastTestAt  | DateTime?         | 最后测试时间                           |

**不变量**：

- 桌面通知默认启用，无需配置
- 其他渠道必须配置 credentials 后才能启用
- 测试通过后状态才变为"已配置"

**行为**：

- `configure(credential: ChannelCredential)` → 配置密钥
- `test()` → 发送测试通知
- `send(message: NotifyMessage)` → 发送通知

---

## DM-14: NotifyMessage（通知消息）— 值对象

| 属性      | 类型       | 说明                        |
| --------- | ---------- | --------------------------- |
| title     | string     | 通知标题                    |
| body      | string     | 通知内容                    |
| level     | AlertLevel | INFO/WARNING/CRITICAL       |
| source    | string     | 来源（传感器名称/规则名称） |
| timestamp | DateTime   | 触发时间                    |

---

## DM-15: SmartDevice（智能设备）— 聚合根

**上下文**：BC-05 智能家居
**关联用例**：UC-06

| 属性         | 类型                 | 说明                           |
| ------------ | -------------------- | ------------------------------ |
| id           | SmartDeviceId (UUID) | 唯一标识                       |
| name         | string               | 用户自定义名称（如"阳台窗帘"） |
| protocol     | SmartProtocol        | MIIO/MQTT/HOME_ASSISTANT/SSDP  |
| status       | SmartDeviceStatus    | 已发现/已注册/在线/离线        |
| address      | string               | 设备地址（IP/MQTT topic）      |
| model        | string               | 设备型号（如 lumi.curtain.v1） |
| capabilities | DeviceCapability[]   | 设备能力列表                   |
| token        | string?              | 通信令牌（miio token 等）      |
| discoveredAt | DateTime             | 发现时间                       |

**不变量**：

- 已发现 → 已注册（用户确认后）
- 只有已注册的设备才会写入 config.json
- 在线状态依赖定期心跳检测

**行为**：

- `register(name: string)` → 用户确认注册
- `control(action: string, params: any)` → 控制设备
- `getState()` → 获取设备状态

---

## DM-16: DeviceCapability（设备能力）— 值对象

| 属性    | 类型              | 说明                                             |
| ------- | ----------------- | ------------------------------------------------ |
| name    | string            | 能力名称（如 "power", "brightness", "position"） |
| type    | CapabilityType    | SWITCH/RANGE/ENUM/TRIGGER                        |
| range   | [number, number]? | 范围（如亮度 0-100）                             |
| options | string[]?         | 枚举值（如 "open", "close", "pause"）            |

---

## 枚举类型定义

```
DeviceStatus      = Discovered | Online | Offline
ModuleStatus      = Discovered | Registered | Online | Offline
SensorType        = Temperature | Humidity | CO2 | TVOC | Soil | PIR | Light | ...
ConnectionType    = USB_SERIAL | WIFI_HTTP
ConnectionPhase   = PROVISIONING | OPERATING
SolutionStatus    = Draft | Pushed | Running
ChannelType       = DESKTOP | TELEGRAM | SERVERCHAN | BARK | EMAIL | WEBHOOK
ChannelStatus     = NotConfigured | Configured | TestPassed
SmartProtocol     = MIIO | MQTT | HOME_ASSISTANT | SSDP
AlertLevel        = INFO | WARNING | CRITICAL
ExpressionType    = Happy | Sad | Alert | Sleep | Sweat | Shiver | Thinking | ...
CapabilityType    = SWITCH | RANGE | ENUM | TRIGGER
DataQuality       = Normal | Abnormal | Expired
CreationMethod    = AI_GENERATED | MANUAL
```
