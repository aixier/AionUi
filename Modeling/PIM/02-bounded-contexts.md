# PIM-02: 限界上下文（Bounded Contexts）

> 层级：PIM（平台无关模型）
> DDD 核心：限界上下文划分、上下文映射
> 追溯：BC → DM（领域模型）→ UC（用例）

## 上下文映射总览

```
┌─────────────────────────────────────────────────────────────────────┐
│                       HW Studio 限界上下文图                          │
│                                                                      │
│  ┌─────────────┐    OHS/ACL     ┌─────────────┐                    │
│  │  BC-01      │───────────────→│  BC-02      │                    │
│  │  设备管理   │                │  方案自动化  │                    │
│  │             │←───────────────│             │                    │
│  │  Device     │    依赖设备    │  Solution   │                    │
│  │  Context    │    推送方案    │  Context    │                    │
│  └──────┬──────┘               └──────┬──────┘                    │
│         │                             │                            │
│         │ 发布事件                     │ 包含                      │
│         ▼                             ▼                            │
│  ┌─────────────┐              ┌─────────────┐                     │
│  │  BC-04      │              │  BC-03      │                     │
│  │  通知       │←─────────────│  角色显示   │                     │
│  │             │  触发通知    │             │                     │
│  │  Notify     │              │  Character  │                     │
│  │  Context    │              │  Context    │                     │
│  └─────────────┘              └─────────────┘                     │
│         ▲                                                          │
│         │ 触发通知                                                  │
│  ┌─────────────┐                                                   │
│  │  BC-05      │                                                   │
│  │  智能家居   │                                                   │
│  │             │                                                   │
│  │  SmartHome  │                                                   │
│  │  Context    │                                                   │
│  └─────────────┘                                                   │
│                                                                      │
│  ┌─────────────┐    共享内核                                        │
│  │  BC-00      │─────────────→ 所有上下文共享                      │
│  │  共享内核   │                                                    │
│  │  Shared     │                                                    │
│  │  Kernel     │                                                    │
│  └─────────────┘                                                   │
└─────────────────────────────────────────────────────────────────────┘
```

## BC-00: 共享内核（Shared Kernel）

**职责**：所有上下文共享的基础类型和工具

**共享类型**：
| 类型 | 说明 |
|------|------|
| DeviceId | 设备唯一标识 |
| SolutionId | 方案唯一标识 |
| ModuleId | 模块唯一标识 |
| DateTime | 统一时间类型 |
| Result<T, E> | 操作结果（成功/失败） |
| DomainEvent | 领域事件基类 |

**共享规则**：

- ID 生成策略：UUID v4
- 时间格式：ISO 8601
- 错误码规范：`{CONTEXT}_{CATEGORY}_{CODE}`（如 DEVICE_CONNECTION_TIMEOUT）

---

## BC-01: 设备管理上下文（Device Context）

**职责**：管理基座设备和传感器模块的生命周期

| 项               | 描述                                                       |
| ---------------- | ---------------------------------------------------------- |
| **关联用例**     | UC-02, UC-04, UC-09, UC-11, UC-12                          |
| **关联用户故事** | US-03, US-04, US-06, US-08, US-16, US-18, US-19            |
| **关联业务流程** | BP-02                                                      |
| **聚合根**       | BaseDevice (DM-01)                                         |
| **实体**         | SensorModule (DM-02)                                       |
| **值对象**       | SensorData (DM-03), Connection (DM-04), DeviceInfo (DM-05) |

### 领域规则

1. **设备发现规则**
   - USB 插入 → 3 秒内识别 VID/PID → 弹出通知
   - ESP-NOW 广播 → 基座自动接收 → 传感器模块"已发现"

2. **配网规则**（ADR-009）
   - 首次连接必须通过 USB 串口
   - AI 对话引导用户输入 WiFi 信息
   - 配网成功后设备状态 → "在线"
   - 后续通信切换为 WiFi HTTP

3. **状态转换**

   ```
   [已发现] ──配网──→ [在线] ←──重连──→ [离线]
                        │
                    推送方案
                        │
                        ▼
                    [运行中]
   ```

4. **多设备管理**
   - 每个设备有独立的 DeviceId
   - 用户可在设备间切换上下文
   - 设备列表按位置分组（客厅、卧室等）

### 输出事件

| 事件                   | 触发条件           | 消费者       |
| ---------------------- | ------------------ | ------------ |
| DeviceDiscovered       | USB 检测到新设备   | BC-02        |
| DeviceOnline           | 配网成功/重连成功  | BC-02, BC-04 |
| DeviceOffline          | 心跳超时           | BC-04        |
| SensorModuleDiscovered | ESP-NOW 发现新模块 | BC-02        |
| SensorDataReceived     | 传感器数据到达     | BC-02, BC-03 |
| FirmwareUpdated        | OTA 完成           | -            |

### 上游依赖

无（核心上下文）

### 下游消费者

- BC-02：需要设备状态来推送方案
- BC-03：需要传感器数据来改变角色表情
- BC-04：需要设备事件来触发通知

---

## BC-02: 方案自动化上下文（Solution Context）

**职责**：管理智能设备方案的创建、配置和自动化规则

| 项               | 描述                           |
| ---------------- | ------------------------------ |
| **关联用例**     | UC-03, UC-07                   |
| **关联用户故事** | US-05, US-07, US-14            |
| **关联业务流程** | BP-03                          |
| **聚合根**       | Solution (DM-06)               |
| **值对象**       | Config (DM-07), Script (DM-08) |
| **实体**         | AutomationRule (DM-09)         |

### 领域规则

1. **方案创建流程**
   - 用户自然语言 → AI 意图解析 → 确认硬件 → 生成 Config + Script → 推送
   - Config 声明"设备是什么"，Script 描述"设备做什么"

2. **配置生成规则**
   - 必须包含 hardware 声明（使用的传感器）
   - display 声明角色和布局
   - integrations 声明通知和智能家居

3. **脚本生成规则**
   - 必须有 on_data 入口函数
   - 只能使用 hwos.\* API
   - 自动化规则编码在脚本中（if condition then action）

4. **推送规则**
   - 目标设备必须在线
   - Config 通过 HTTP POST /api/config
   - Script 通过 HTTP POST /api/script
   - 推送后设备 2 秒内热重载

### 输入事件

| 事件                    | 来源  | 处理                 |
| ----------------------- | ----- | -------------------- |
| DeviceOnline            | BC-01 | 允许推送方案         |
| SensorModuleDiscovered  | BC-01 | 更新可用硬件列表     |
| SmartDeviceRegistered   | BC-05 | 更新可用智能设备列表 |
| NotifyChannelConfigured | BC-04 | 更新可用通知渠道列表 |

### 输出事件

| 事件                | 触发条件     | 消费者       |
| ------------------- | ------------ | ------------ |
| SolutionCreated     | AI 生成方案  | -            |
| SolutionPushed      | 推送到设备   | BC-01, BC-03 |
| AutomationTriggered | 规则条件满足 | BC-04, BC-05 |
| ScriptError         | 脚本执行异常 | BC-04        |

### 与 AI 层的协作

| MCP Tool               | 职责                |
| ---------------------- | ------------------- |
| device-mcp.push_config | 推送 config.json    |
| device-mcp.push_script | 推送 user_script.py |
| device-mcp.status      | 检查设备就绪        |
| sensor-mcp.list_ports  | 列出可用传感器      |

---

## BC-03: 角色显示上下文（Character Context）

**职责**：管理设备屏幕上的角色表情和动画

| 项               | 描述                                  |
| ---------------- | ------------------------------------- |
| **关联用例**     | UC-03（角色是方案的一部分）           |
| **关联用户故事** | US-05                                 |
| **关联业务流程** | BP-03（角色显示是最终效果）           |
| **聚合根**       | Character (DM-10)                     |
| **值对象**       | Expression (DM-11), Animation (DM-12) |

### 领域规则

1. **表情映射规则**
   - 传感器数据 → 条件判断 → 表情类型
   - 默认映射（可覆盖）：
     | 条件 | 表情 | 示例 |
     |------|------|------|
     | 温度正常 | Happy | ^_^ |
     | 温度偏高 | Sweat | >_< 💦 |
     | 温度过高 | Alert | ⚠️ ! |
     | 温度偏低 | Shiver | (((°*°))) |
     | 空气好 | Happy | ^*^ |
     | 空气差 | Sad | T*T |
     | 夜间/无人 | Sleep | -*- zzz |

2. **角色是产品的病毒传播点**
   - 角色让硬件有"灵魂"
   - 用户拍照/录视频分享的核心元素

### 输入事件

| 事件                | 来源  | 处理             |
| ------------------- | ----- | ---------------- |
| SensorDataReceived  | BC-01 | 根据数据更新表情 |
| SolutionPushed      | BC-02 | 加载新角色配置   |
| AutomationTriggered | BC-02 | 显示警告表情     |

### 输出事件

无（纯展示上下文，不产生领域事件）

---

## BC-04: 通知上下文（Notification Context）

**职责**：管理通知渠道配置和消息推送

| 项               | 描述                        |
| ---------------- | --------------------------- |
| **关联用例**     | UC-05, UC-08                |
| **关联用户故事** | US-10, US-11, US-15         |
| **关联业务流程** | BP-04, BP-06                |
| **聚合根**       | NotificationChannel (DM-13) |
| **值对象**       | NotifyMessage (DM-14)       |

### 领域规则

1. **渠道配置规则**（ADR-011）
   - 桌面通知：零配置，默认开启
   - Telegram：应用内扫码绑定
   - Server酱：应用内 WebView 注册
   - Bark：应用内输入 Device Key
   - 所有配置在 HW Studio 内完成，不离开应用

2. **通知发送规则**
   - 支持多渠道同时发送
   - 每个渠道有独立的冷却时间
   - 通知级别：INFO（仅桌面）、WARNING（桌面+配置渠道）、CRITICAL（所有渠道）

3. **凭证存储规则**
   - Token/Key 加密存储在本地 SQLite
   - 不上传到云端
   - 配置后必须通过测试发送验证

### 输入事件

| 事件                | 来源  | 处理             |
| ------------------- | ----- | ---------------- |
| AutomationTriggered | BC-02 | 发送告警通知     |
| DeviceOffline       | BC-01 | 发送设备离线通知 |
| ScriptError         | BC-02 | 发送异常通知     |

### 输出事件

| 事件                    | 触发条件          | 消费者 |
| ----------------------- | ----------------- | ------ |
| NotifyChannelConfigured | 渠道配置+测试通过 | BC-02  |
| NotifySent              | 通知发送成功      | -      |
| NotifyFailed            | 通知发送失败      | -      |

---

## BC-05: 智能家居上下文（SmartHome Context）

**职责**：局域网智能设备发现、注册和控制

| 项               | 描述                     |
| ---------------- | ------------------------ |
| **关联用例**     | UC-06                    |
| **关联用户故事** | US-12, US-13             |
| **关联业务流程** | BP-05                    |
| **聚合根**       | SmartDevice (DM-15)      |
| **值对象**       | DeviceCapability (DM-16) |

### 领域规则

1. **设备发现规则**（ADR-011）
   - HW Studio 启动时自动扫描
   - 多协议并行：mDNS、miio、MQTT、SSDP
   - 发现结果展示在智能家居面板
   - 定期后台刷新在线状态

2. **设备注册规则**
   - 用户确认后写入 config.json 的 `integrations.smarthome`
   - 注册后 AI 对话可引用该设备
   - 设备名称可自定义

3. **设备控制规则**
   - 通过 hwos.outputs.smarthome() API 控制
   - 支持：miio 直控、MQTT publish、HA REST API
   - 控制指令由基座设备发出（WiFi 局域网）
   - 控制失败时触发通知

### 输入事件

| 事件                | 来源  | 处理                 |
| ------------------- | ----- | -------------------- |
| AutomationTriggered | BC-02 | 执行智能设备控制动作 |

### 输出事件

| 事件                     | 触发条件           | 消费者 |
| ------------------------ | ------------------ | ------ |
| SmartDeviceDiscovered    | 局域网扫描发现设备 | -      |
| SmartDeviceRegistered    | 用户确认注册       | BC-02  |
| SmartDeviceControlled    | 控制指令执行成功   | -      |
| SmartDeviceControlFailed | 控制指令执行失败   | BC-04  |

---

## 上下文映射关系

| 上游  | 下游  | 关系类型            | 说明                           |
| ----- | ----- | ------------------- | ------------------------------ |
| BC-01 | BC-02 | OHS（开放主机服务） | 设备上下文提供设备状态查询接口 |
| BC-01 | BC-03 | Published Language  | 传感器数据格式共享             |
| BC-01 | BC-04 | 事件驱动            | 设备离线事件触发通知           |
| BC-02 | BC-01 | Customer-Supplier   | 方案推送依赖设备在线           |
| BC-02 | BC-03 | 包含                | 角色配置是方案的一部分         |
| BC-02 | BC-04 | 事件驱动            | 自动化触发通知                 |
| BC-02 | BC-05 | 事件驱动            | 自动化触发智能设备控制         |
| BC-04 | BC-02 | Conformist          | 通知渠道状态反馈给方案         |
| BC-05 | BC-02 | Conformist          | 智能设备注册后更新方案可用设备 |

---

## 防腐层（ACL）

### BC-05 → 外部智能设备协议

```
HW Studio (BC-05)
  │
  ├── MiioAdapter     → miio 协议 → 米家/Aqara 设备
  ├── MqttAdapter     → MQTT 协议 → MQTT Broker + 设备
  ├── HAAdapter       → REST API  → HomeAssistant
  └── SsdpAdapter     → SSDP/UPnP → UPnP 设备
```

每个 Adapter 将外部协议转换为统一的 SmartDevice 领域模型。

### BC-04 → 外部通知服务

```
HW Studio (BC-04)
  │
  ├── DesktopAdapter  → Electron API → 系统通知
  ├── TelegramAdapter → grammy       → Telegram Bot API
  ├── ServerchanAdapter → HTTP POST  → Server酱
  ├── BarkAdapter     → HTTP POST    → Bark iOS
  └── EmailAdapter    → nodemailer   → SMTP 服务
```
