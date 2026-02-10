# PIM-04: 领域事件（Domain Events）

> 层级：PIM（平台无关模型）
> DDD 核心：领域事件驱动上下文间通信
> 追溯：DE → DS（领域服务）→ BC（限界上下文）→ UC（用例）

## 事件总览

```
BC-01 设备管理                BC-02 方案自动化               BC-04 通知
┌─────────────────┐          ┌──────────────────┐          ┌─────────────────┐
│ DE-01 DeviceOn  │──────────│ DE-09 SolCreated │          │ DE-14 NotifySent│
│ DE-02 DeviceOff │──┐       │ DE-11 SolPushed  │──────────│ DE-15 NotifyFail│
│ DE-03 FwFlashed │  │       │ DE-12 SolFailed  │    ┌─────│                 │
│ DE-04 DevDiscov │  │       │ DE-13 AutoTrigg  │────┤     └─────────────────┘
│ DE-05 ModDiscov │  │       └──────────────────┘    │
│ DE-06 DevDiscon │  │                               │     BC-05 智能家居
│ DE-07 DataRecvd │──┼───────── BC-03 角色 ──────────┤     ┌─────────────────┐
│ DE-08 DataAbnom │  │                               ├─────│ DE-16 SmDiscov  │
│ DE-10 ProvFail  │  │                               │     │ DE-17 SmRegistd │
└─────────────────┘  └───────────────────────────────┘     │ DE-18 SmOffline │
                                                           │ DE-19 SmControl │
                                                           │ DE-20 SmCtlFail │
                                                           └─────────────────┘
```

## 事件基类

```
DomainEvent {
  eventId: UUID          // 事件唯一 ID
  eventType: string      // 事件类型名
  occurredAt: DateTime   // 发生时间
  sourceContext: string   // 来源限界上下文
  aggregateId: string    // 关联聚合根 ID
  payload: object        // 事件数据
}
```

---

## BC-01: 设备管理上下文事件

### DE-01: DeviceOnline（设备上线）

| 项           | 描述                            |
| ------------ | ------------------------------- |
| **来源**     | DS-01 DeviceProvisioningService |
| **触发条件** | 设备配网成功 或 WiFi 重连成功   |
| **聚合根**   | BaseDevice (DM-01)              |
| **关联用例** | UC-02                           |

**Payload**:
| 字段 | 类型 | 说明 |
|------|------|------|
| deviceId | DeviceId | 设备 ID |
| ipAddress | string | 设备 IP |
| firmwareVersion | string | HW-OS 版本 |
| isFirstConnect | boolean | 是否首次联网 |

**消费者**:
| 消费者 | 处理 |
|--------|------|
| BC-02 SolutionContext | 允许推送方案 |
| BC-04 NotifyContext | 如从离线恢复，发送"设备恢复在线"通知 |

---

### DE-02: DeviceOffline（设备离线）

| 项           | 描述                                     |
| ------------ | ---------------------------------------- |
| **来源**     | DS-02 DeviceDetectionService（心跳超时） |
| **触发条件** | WiFi 心跳连续 3 次无响应（30 秒无响应）  |
| **聚合根**   | BaseDevice (DM-01)                       |
| **关联用例** | UC-04                                    |

**Payload**:
| 字段 | 类型 | 说明 |
|------|------|------|
| deviceId | DeviceId | 设备 ID |
| lastSeenAt | DateTime | 最后在线时间 |
| offlineReason | string | 推测原因（heartbeat_timeout） |

**消费者**:
| 消费者 | 处理 |
|--------|------|
| BC-04 NotifyContext | 发送"设备离线"WARNING 通知 |

---

### DE-03: FirmwareFlashed（固件烧录完成）

| 项           | 描述                            |
| ------------ | ------------------------------- |
| **来源**     | DS-01 DeviceProvisioningService |
| **触发条件** | esptool 烧录成功                |
| **聚合根**   | BaseDevice (DM-01)              |
| **关联用例** | UC-02, UC-09                    |

**Payload**:
| 字段 | 类型 | 说明 |
|------|------|------|
| deviceId | DeviceId | 设备 ID |
| firmwareVersion | string | 新固件版本 |
| flashMethod | string | USB / OTA |

---

### DE-04: DeviceDiscovered（设备发现）

| 项           | 描述                         |
| ------------ | ---------------------------- |
| **来源**     | DS-02 DeviceDetectionService |
| **触发条件** | USB 检测到新 ESP32 设备      |
| **聚合根**   | BaseDevice (DM-01)           |
| **关联用例** | UC-02                        |

**Payload**:
| 字段 | 类型 | 说明 |
|------|------|------|
| serialPort | string | 串口路径（如 COM3） |
| vendorId | string | USB VID |
| productId | string | USB PID |
| chipModel | string | ESP32-S3 / ESP32-C3 等 |

**消费者**:
| 消费者 | 处理 |
|--------|------|
| HW Studio UI | 弹出"检测到新设备"通知 |

---

### DE-05: SensorModuleDiscovered（传感器模块发现）

| 项           | 描述                                     |
| ------------ | ---------------------------------------- |
| **来源**     | DS-02 DeviceDetectionService（基座上报） |
| **触发条件** | 基座设备通过 ESP-NOW 发现新传感器模块    |
| **聚合根**   | BaseDevice (DM-01)                       |
| **关联用例** | UC-03                                    |

**Payload**:
| 字段 | 类型 | 说明 |
|------|------|------|
| parentDeviceId | DeviceId | 基座设备 ID |
| moduleId | ModuleId | 模块 ID |
| macAddress | string | ESP-NOW MAC |
| sensorType | SensorType | 传感器类型 |
| battery | number | 电池电量 % |

**消费者**:
| 消费者 | 处理 |
|--------|------|
| BC-02 SolutionContext | 更新可用硬件列表 |
| HW Studio UI | 显示"发现新传感器模块" |

---

### DE-06: DeviceDisconnected（设备断开 USB）

| 项           | 描述                         |
| ------------ | ---------------------------- |
| **来源**     | DS-02 DeviceDetectionService |
| **触发条件** | USB 拔出                     |
| **聚合根**   | BaseDevice (DM-01)           |
| **关联用例** | UC-02                        |

**Payload**:
| 字段 | 类型 | 说明 |
|------|------|------|
| deviceId | DeviceId | 设备 ID |
| serialPort | string | 断开的串口 |
| hasWifi | boolean | 设备是否已配网（拔线后能否 WiFi 通信） |

---

### DE-07: SensorDataReceived（传感器数据到达）

| 项           | 描述                       |
| ------------ | -------------------------- |
| **来源**     | DS-03 SensorDataService    |
| **触发条件** | 从设备获取到新的传感器数据 |
| **聚合根**   | BaseDevice (DM-01)         |
| **关联用例** | UC-04                      |

**Payload**:
| 字段 | 类型 | 说明 |
|------|------|------|
| deviceId | DeviceId | 来源设备 |
| moduleId | ModuleId? | 来源模块（null = 基座内置） |
| readings | Map<string, number> | 数据键值对 |
| timestamp | DateTime | 采集时间 |

**消费者**:
| 消费者 | 处理 |
|--------|------|
| BC-03 CharacterContext | 更新角色表情 |
| HW Studio UI | 更新仪表盘图表 |
| SQLite | 持久化存储 |

---

### DE-08: SensorDataAbnormal（传感器数据异常）

| 项           | 描述                                        |
| ------------ | ------------------------------------------- |
| **来源**     | DS-03 SensorDataService                     |
| **触发条件** | 数据质量检查不通过（超出物理范围/突变过大） |
| **关联用例** | UC-10                                       |

**Payload**:
| 字段 | 类型 | 说明 |
|------|------|------|
| deviceId | DeviceId | 来源设备 |
| moduleId | ModuleId | 来源模块 |
| reading | SensorData | 异常数据 |
| reason | string | 异常原因 |

---

### DE-10: ProvisionFailed（配网失败）

| 项           | 描述                            |
| ------------ | ------------------------------- |
| **来源**     | DS-01 DeviceProvisioningService |
| **触发条件** | WiFi 连接失败（重试耗尽）       |
| **关联用例** | UC-02                           |

**Payload**:
| 字段 | 类型 | 说明 |
|------|------|------|
| deviceId | DeviceId | 设备 ID |
| ssid | string | 尝试连接的 WiFi |
| errorCode | string | 错误码 |
| retryCount | number | 已重试次数 |
| fallbackToAP | boolean | 是否回退到 AP 热点 |

---

## BC-02: 方案自动化上下文事件

### DE-09: SolutionCreated（方案创建）

| 项           | 描述                            |
| ------------ | ------------------------------- |
| **来源**     | DS-04 SolutionGenerationService |
| **触发条件** | AI 生成方案完成                 |
| **聚合根**   | Solution (DM-06)                |
| **关联用例** | UC-03                           |

**Payload**:
| 字段 | 类型 | 说明 |
|------|------|------|
| solutionId | SolutionId | 方案 ID |
| name | string | 方案名称 |
| createdBy | CreationMethod | AI 生成 / 手动 |
| targetDeviceId | DeviceId | 目标设备 |

---

### DE-11: SolutionPushed（方案推送成功）

| 项           | 描述                           |
| ------------ | ------------------------------ |
| **来源**     | DS-05 SolutionDeployService    |
| **触发条件** | Config + Script 推送到设备成功 |
| **聚合根**   | Solution (DM-06)               |
| **关联用例** | UC-03, UC-07                   |

**Payload**:
| 字段 | 类型 | 说明 |
|------|------|------|
| solutionId | SolutionId | 方案 ID |
| deviceId | DeviceId | 目标设备 |
| configVersion | number | 配置版本 |
| scriptVersion | number | 脚本版本 |

**消费者**:
| 消费者 | 处理 |
|--------|------|
| BC-01 DeviceContext | 更新 activeSolution |
| BC-03 CharacterContext | 加载新角色配置 |

---

### DE-12: SolutionDeployFailed（方案推送失败）

| 项           | 描述                        |
| ------------ | --------------------------- |
| **来源**     | DS-05 SolutionDeployService |
| **触发条件** | 推送超时或设备拒绝          |
| **聚合根**   | Solution (DM-06)            |

**Payload**:
| 字段 | 类型 | 说明 |
|------|------|------|
| solutionId | SolutionId | 方案 ID |
| deviceId | DeviceId | 目标设备 |
| errorCode | string | 错误码 |
| errorMessage | string | 错误信息 |

**消费者**:
| 消费者 | 处理 |
|--------|------|
| BC-04 NotifyContext | 发送"推送失败"通知 |

---

### DE-13: AutomationTriggered（自动化规则触发）

| 项           | 描述                                                      |
| ------------ | --------------------------------------------------------- |
| **来源**     | DS-06 AutomationEvalService（设备端触发，上报 HW Studio） |
| **触发条件** | 用户脚本中的条件满足（如 temp > 35）                      |
| **聚合根**   | Solution (DM-06)                                          |
| **关联用例** | UC-08                                                     |

**Payload**:
| 字段 | 类型 | 说明 |
|------|------|------|
| deviceId | DeviceId | 设备 ID |
| ruleId | string | 规则标识 |
| condition | string | 触发条件描述 |
| triggerValue | number | 触发时的实际值 |
| actions | string[] | 待执行的动作列表 |

**消费者**:
| 消费者 | 处理 |
|--------|------|
| BC-04 NotifyContext | 发送告警通知 |
| BC-05 SmartHomeContext | 执行智能设备控制 |
| BC-03 CharacterContext | 切换警告表情 |

---

## BC-04: 通知上下文事件

### DE-14: NotifySent（通知发送成功）

| 项           | 描述                              |
| ------------ | --------------------------------- |
| **来源**     | DS-08 NotificationDispatchService |
| **触发条件** | 通知成功送达渠道                  |
| **聚合根**   | NotificationChannel (DM-13)       |

**Payload**:
| 字段 | 类型 | 说明 |
|------|------|------|
| channelId | ChannelId | 渠道 ID |
| channelType | ChannelType | 渠道类型 |
| messageId | string | 消息 ID |
| latency | number | 发送延迟 (ms) |

---

### DE-15: NotifyFailed（通知发送失败）

| 项           | 描述                              |
| ------------ | --------------------------------- |
| **来源**     | DS-08 NotificationDispatchService |
| **触发条件** | 所有重试后仍失败                  |
| **聚合根**   | NotificationChannel (DM-13)       |

**Payload**:
| 字段 | 类型 | 说明 |
|------|------|------|
| channelId | ChannelId | 渠道 ID |
| channelType | ChannelType | 渠道类型 |
| errorCode | string | 错误码 |
| retryCount | number | 已重试次数 |

---

## BC-05: 智能家居上下文事件

### DE-16: SmartDeviceDiscovered（智能设备发现）

| 项           | 描述                      |
| ------------ | ------------------------- |
| **来源**     | DS-09 LanDiscoveryService |
| **触发条件** | 局域网扫描发现新设备      |
| **聚合根**   | SmartDevice (DM-15)       |
| **关联用例** | UC-06                     |

**Payload**:
| 字段 | 类型 | 说明 |
|------|------|------|
| deviceId | SmartDeviceId | 设备 ID |
| name | string | 设备名称 |
| protocol | SmartProtocol | 发现协议 |
| model | string | 设备型号 |
| address | string | 设备地址 |
| capabilities | string[] | 能力列表 |

---

### DE-17: SmartDeviceRegistered（智能设备注册）

| 项           | 描述                      |
| ------------ | ------------------------- |
| **来源**     | DS-09 LanDiscoveryService |
| **触发条件** | 用户确认注册设备          |
| **聚合根**   | SmartDevice (DM-15)       |

**Payload**:
| 字段 | 类型 | 说明 |
|------|------|------|
| deviceId | SmartDeviceId | 设备 ID |
| name | string | 用户自定义名称 |
| protocol | SmartProtocol | 协议 |

**消费者**:
| 消费者 | 处理 |
|--------|------|
| BC-02 SolutionContext | 更新 config.json 的 integrations.smarthome |

---

### DE-18: SmartDeviceOffline（智能设备离线）

| 项           | 描述                      |
| ------------ | ------------------------- |
| **来源**     | DS-09 LanDiscoveryService |
| **触发条件** | 心跳检测失败              |

**Payload**:
| 字段 | 类型 | 说明 |
|------|------|------|
| deviceId | SmartDeviceId | 设备 ID |
| lastSeenAt | DateTime | 最后在线时间 |

---

### DE-19: SmartDeviceControlled（智能设备控制成功）

| 项           | 描述                          |
| ------------ | ----------------------------- |
| **来源**     | DS-10 SmartHomeControlService |
| **触发条件** | 控制指令执行成功              |

**Payload**:
| 字段 | 类型 | 说明 |
|------|------|------|
| deviceId | SmartDeviceId | 设备 ID |
| action | string | 执行的动作 |
| params | object? | 动作参数 |

---

### DE-20: SmartDeviceControlFailed（智能设备控制失败）

| 项           | 描述                          |
| ------------ | ----------------------------- |
| **来源**     | DS-10 SmartHomeControlService |
| **触发条件** | 控制超时或失败                |

**Payload**:
| 字段 | 类型 | 说明 |
|------|------|------|
| deviceId | SmartDeviceId | 设备 ID |
| action | string | 尝试的动作 |
| errorCode | string | 错误码 |
| errorMessage | string | 错误信息 |

**消费者**:
| 消费者 | 处理 |
|--------|------|
| BC-04 NotifyContext | 发送"控制失败"WARNING 通知 |

---

## 事件流转场景

### 场景：快递柜温控（完整事件链）

```
1. DE-07 SensorDataReceived (temp=38.5°C)
   │
   └→ user_script.py 评估 temp > 35
      │
      └→ 2. DE-13 AutomationTriggered (rule="temp>35", actions=["notify","curtain"])
            │
            ├→ 3a. DE-14 NotifySent (channel=telegram, "⚠️ 快递柜 38.5°C")
            │
            ├→ 3b. DE-14 NotifySent (channel=desktop, "温度超标")
            │
            ├→ 3c. DE-19 SmartDeviceControlled (device="阳台窗帘", action="close")
            │
            └→ 3d. [BC-03] 角色表情切换为 Alert
```

### 场景：新设备初始化（完整事件链）

```
1. DE-04 DeviceDiscovered (COM3, ESP32-S3)
   │
   └→ 用户点击"初始化"
      │
      ├→ 2. DE-03 FirmwareFlashed (v1.0.0, USB)
      │
      └→ 3. DE-01 DeviceOnline (192.168.1.100, firstConnect=true)
            │
            └→ 用户说"帮我做一个温度计"
               │
               ├→ 4. DE-09 SolutionCreated (name="温度计")
               │
               └→ 5. DE-11 SolutionPushed (device=192.168.1.100)
```
