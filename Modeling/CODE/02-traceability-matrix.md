# CODE-02: 全局追溯矩阵（Traceability Matrix）

> 层级：CODE（代码级规格）
> 职责：从业务需求到代码文件的完整追溯链
> 方向：CIM → PIM → PSM → CODE
> 基线：AionUi v1.7.9 代码已 clone，hw-studio 分支

## 完整追溯矩阵

### UC-01: 安装与首次启动

| CIM                  | PIM                   | PSM                                           | CODE                      |
| -------------------- | --------------------- | --------------------------------------------- | ------------------------- |
| UC-01 安装与首次启动 | AS-01 SetupAppService | EA-01 初始化与数据库                          | -                         |
| US-01 双击安装       | -                     | EA-04 DriverInstaller                         | MS-03 driver-installer.ts |
| US-02 启动后对话可用 | -                     | EA-05 McpEmbedded + AcpAdapter                | MS-05 mcp-embedded.ts     |
| BP-01 应用安装流程   | -                     | DB-00a~c AionUi 表初始化 + DB-01~08 (v9 迁移) | migrations.ts             |

**追溯链**：

```
UC-01 → US-01 → BP-01 → AS-01 → EA-01/EA-04/EA-05 → MS-03/MS-05 → TS-03/TS-04
```

---

### UC-02: 设备初始化与配网

| CIM              | PIM                             | PSM                      | CODE                      |
| ---------------- | ------------------------------- | ------------------------ | ------------------------- |
| UC-02 设备初始化 | DM-01 BaseDevice                | DB-01 devices            | migrations.ts (v9)        |
| US-03 插上就识别 | DS-02 DeviceDetectionService    | NS-02 DeviceDetector     | MS-02 device-detector.ts  |
| US-04 对话配WiFi | DS-01 DeviceProvisioningService | NS-01 SerialBridge       | MS-01 serial-bridge.ts    |
| BP-02 配网流程   | DE-01 DeviceOnline              | IPC-01~05 hw.device.\*   | MS-10 hwDeviceBridge.ts   |
| -                | DE-04 DeviceDiscovered          | EA-04 FirmwareFlasher    | MS-04 firmware-flasher.ts |
| -                | DM-04 Connection                | RC-07 DeviceInitDialog   | DeviceInitDialog.tsx      |
| -                | -                               | RC-08 WifiSetupDialog    | WifiSetupDialog.tsx       |
| -                | -                               | RC-10 DeviceNotification | DeviceNotification.tsx    |

**追溯链**：

```
UC-02 → US-03 → BP-02 → DS-02 → DE-04
  └→ US-04 → DS-01 → DE-01

DS-02 → NS-02 → MS-02 → TS-02
DS-01 → NS-01/NS-04 → MS-01/MS-04 → TS-01/TS-03
IPC-01~05 → MS-10 hwDeviceBridge.ts
RC-07/RC-08 → DeviceInitDialog/WifiSetupDialog
```

---

### UC-03: 创建智能设备方案

| CIM                  | PIM                             | PSM                     | CODE                        |
| -------------------- | ------------------------------- | ----------------------- | --------------------------- |
| UC-03 创建方案       | DM-06 Solution                  | DB-04 solutions         | migrations.ts (v9)          |
| US-05 一句话做温度计 | DS-04 SolutionGenerationService | EA-05 McpEmbedded       | MS-05 mcp-embedded.ts       |
| US-06 自动发现传感器 | DS-02 DeviceDetectionService    | NS-02 DeviceDetector    | MS-02 device-detector.ts    |
| US-07 自动配规则     | DS-05 SolutionDeployService     | NS-05 McpEmbedded       | MS-05 mcp-embedded.ts       |
| BP-03 方案创建流程   | DM-07 Config                    | IPC-21 hw.solution.push | hwSolutionBridge.ts         |
| -                    | DM-08 Script                    | RC-01 ChatPage          | conversation/ (AionUi 扩展) |
| -                    | DM-09 AutomationRule            | EA-03 HwAgentManager    | MS-06 acp-hw-adapter.ts     |
| -                    | DE-09 SolutionCreated           | -                       | -                           |
| -                    | DE-11 SolutionPushed            | -                       | -                           |
| -                    | AS-03 SolutionAppService        | -                       | -                           |

**追溯链**：

```
UC-03 → US-05/US-07 → BP-03 → AS-03 → DS-04 + DS-05

DS-04 → EA-05 McpEmbedded → MS-05 → TS-04
DS-05 → IPC-21 → hwSolutionBridge.ts
AS-03 → RC-01 conversation/ + MS-06 acp-hw-adapter.ts
DM-06 → DB-04 solutions
```

---

### UC-04: 查看设备状态与数据

| CIM              | PIM                           | PSM                     | CODE                                |
| ---------------- | ----------------------------- | ----------------------- | ----------------------------------- |
| UC-04 查看状态   | DM-05 DeviceInfo              | IPC-04 hw.device.status | hwDeviceBridge.ts                   |
| US-08 面板看全局 | DS-03 SensorDataService       | RC-02 DevicePanelPage   | MS-12 pages/device/DevicePanel.tsx  |
| US-09 实时图表   | DM-03 SensorData              | RC-03 DashboardPage     | MS-13 pages/dashboard/Dashboard.tsx |
| -                | AS-04 DeviceMonitorAppService | DB-03 sensor_data       | migrations.ts (v9)                  |
| -                | DE-07 SensorDataReceived      | IPC-08~10 hw.sensor.\*  | MS-11 hwSensorBridge.ts             |
| -                | -                             | SensorChart (ECharts)   | components/SensorChart.tsx          |

**追溯链**：

```
UC-04 → US-08 → AS-04 → DS-03 → DE-07
  └→ US-09

DS-03 → IPC-08~10 → MS-11 hwSensorBridge.ts
RC-02 → MS-12 pages/device/DevicePanel.tsx
RC-03 → MS-13 pages/dashboard/Dashboard.tsx + SensorChart.tsx
DM-03 → DB-03 sensor_data
```

---

### UC-05: 配置通知渠道

| CIM                  | PIM                               | PSM                         | CODE                                  |
| -------------------- | --------------------------------- | --------------------------- | ------------------------------------- |
| UC-05 配置通知       | DM-13 NotificationChannel         | DB-05 notification_channels | migrations.ts (v9)                    |
| US-10 应用内配微信   | DS-08 NotificationDispatchService | NS-08 NotifyCenter          | MS-08 notify-center.ts                |
| US-11 桌面通知零配置 | AS-05 NotifyConfigAppService      | RC-05 NotifySettingsPage    | MS-15 pages/notify/NotifySettings.tsx |
| BP-04 通知配置流程   | BC-04 通知上下文                  | IPC-11~14 hw.notify.\*      | hwNotifyBridge.ts                     |
| -                    | -                                 | DB-06 notification_logs     | -                                     |

**追溯链**：

```
UC-05 → US-10/US-11 → BP-04 → AS-05 → DS-08

DS-08 → NS-08 → MS-08 → TS-05
RC-05 → MS-15 pages/notify/NotifySettings.tsx
IPC-11~14 → hwNotifyBridge.ts
DM-13 → DB-05 notification_channels
```

---

### UC-06: 管理局域网智能设备

| CIM                | PIM                           | PSM                       | CODE                                |
| ------------------ | ----------------------------- | ------------------------- | ----------------------------------- |
| UC-06 管理智能设备 | DM-15 SmartDevice             | DB-07 smart_devices       | migrations.ts (v9)                  |
| US-12 自动发现米家 | DS-09 LanDiscoveryService     | NS-07 LanDiscovery        | MS-07 lan-discovery.ts              |
| US-13 对话引用设备 | DS-10 SmartHomeControlService | NS-09 SmartHomeBridge     | MS-09 smarthome-bridge.ts           |
| BP-05 设备发现流程 | DM-16 DeviceCapability        | RC-04 SmartHomePage       | MS-14 pages/smarthome/SmartHome.tsx |
| -                  | AS-06 SmartHomeAppService     | IPC-15~19 hw.smarthome.\* | hwSmartHomeBridge.ts                |
| -                  | DE-16~20 SmartDevice 事件     | -                         | -                                   |

**追溯链**：

```
UC-06 → US-12/US-13 → BP-05 → AS-06 → DS-09 + DS-10

DS-09 → NS-07 → MS-07 → TS-06
DS-10 → NS-09 → MS-09 → TS-07
RC-04 → MS-14 pages/smarthome/SmartHome.tsx
IPC-15~19 → hwSmartHomeBridge.ts
DM-15 → DB-07 smart_devices
```

---

### UC-07: 编辑与推送脚本

| CIM              | PIM                         | PSM                           | CODE                          |
| ---------------- | --------------------------- | ----------------------------- | ----------------------------- |
| UC-07 编辑脚本   | DM-08 Script                | RC-06 ScriptEditorPage        | pages/editor/ScriptEditor.tsx |
| US-14 应用内编辑 | AS-07 ScriptEditAppService  | IPC-22 hw.solution.get-script | hwSolutionBridge.ts           |
| -                | DS-05 SolutionDeployService | Monaco Editor                 | -                             |

---

### UC-08: 接收告警通知

| CIM                | PIM                               | PSM                     | CODE                      |
| ------------------ | --------------------------------- | ----------------------- | ------------------------- |
| UC-08 接收告警     | DM-14 NotifyMessage               | DB-06 notification_logs | migrations.ts (v9)        |
| US-15 手机收到通知 | DS-06 AutomationEvalService       | NS-08 NotifyCenter      | MS-08 notify-center.ts    |
| BP-06 告警触发流程 | DS-08 NotificationDispatchService | NS-09 SmartHomeBridge   | MS-09 smarthome-bridge.ts |
| -                  | DE-13 AutomationTriggered         | IPC-26 hw.alert.event   | hwAlertBridge.ts          |
| -                  | AS-08 AlertAppService             | DB-08 alert_history     | migrations.ts (v9)        |

**追溯链**：

```
UC-08 → US-15 → BP-06 → AS-08 → DS-06 → DE-13

DE-13 → DS-08 (通知) + DS-10 (控制) + DS-07 (角色)
DS-08 → NS-08 → MS-08 → TS-05
IPC-26 → hwAlertBridge.ts
DB-08 alert_history
```

---

### UC-09 ~ UC-12

| UC               | PIM          | PSM                        | CODE                           |
| ---------------- | ------------ | -------------------------- | ------------------------------ |
| UC-09 固件更新   | AS-09, DS-01 | NS-04, RC-09, IPC-06~07    | MS-04, FirmwareFlashDialog.tsx |
| UC-10 AI数据分析 | AS-10, DS-03 | EA-05 (sensor-mcp.analyze) | mcp-embedded.ts                |
| UC-11 多设备管理 | AS-11        | RC-02 (DeviceSelector)     | pages/device/DevicePanel.tsx   |
| UC-12 REPL调试   | AS-12        | device-mcp.repl, IPC       | - (P2)                         |

---

## 需求覆盖度统计

### CIM → PIM 覆盖

| CIM ID | PIM 覆盖                          | 状态   |
| ------ | --------------------------------- | ------ |
| UC-01  | AS-01                             | 已建模 |
| UC-02  | AS-02, DS-01, DS-02, DM-01, DM-04 | 已建模 |
| UC-03  | AS-03, DS-04, DS-05, DM-06~09     | 已建模 |
| UC-04  | AS-04, DS-03, DM-03, DM-05        | 已建模 |
| UC-05  | AS-05, DS-08, DM-13, DM-14        | 已建模 |
| UC-06  | AS-06, DS-09, DS-10, DM-15, DM-16 | 已建模 |
| UC-07  | AS-07, DS-05                      | 已建模 |
| UC-08  | AS-08, DS-06, DS-08               | 已建模 |
| UC-09  | AS-09, DS-01                      | 已建模 |
| UC-10  | AS-10, DS-03                      | 已建模 |
| UC-11  | AS-11                             | 已建模 |
| UC-12  | AS-12                             | 已建模 |

### PIM → PSM 覆盖

| PIM ID | PSM 覆盖                   | 状态   |
| ------ | -------------------------- | ------ |
| DS-01  | NS-01/NS-04, IPC-02/06     | 已建模 |
| DS-02  | NS-02, IPC-01/03           | 已建模 |
| DS-03  | IPC-08~10, DB-03           | 已建模 |
| DS-04  | NS-05, EA-05               | 已建模 |
| DS-05  | NS-05, IPC-21              | 已建模 |
| DS-06  | IPC-26, DB-08              | 已建模 |
| DS-07  | (设备端)                   | N/A    |
| DS-08  | NS-08, IPC-11~14, DB-05/06 | 已建模 |
| DS-09  | NS-07, IPC-15~16           | 已建模 |
| DS-10  | NS-09, IPC-18              | 已建模 |

### PSM → CODE 覆盖

| PSM ID    | CODE 覆盖 | 代码路径                                     | 状态   |
| --------- | --------- | -------------------------------------------- | ------ |
| NS-01     | MS-01     | src/services/serial-bridge.ts                | 已建模 |
| NS-02     | MS-02     | src/services/device-detector.ts              | 已建模 |
| NS-03     | MS-03     | src/services/driver-installer.ts             | 已建模 |
| NS-04     | MS-04     | src/services/firmware-flasher.ts             | 已建模 |
| NS-05     | MS-05     | src/services/mcp-embedded.ts                 | 已建模 |
| NS-06     | MS-06     | src/agent/hw/acp-hw-adapter.ts               | 已建模 |
| NS-07     | MS-07     | src/services/lan-discovery.ts                | 已建模 |
| NS-08     | MS-08     | src/services/notify-center.ts                | 已建模 |
| NS-09     | MS-09     | src/services/smarthome-bridge.ts             | 已建模 |
| IPC-01~05 | MS-10     | src/process/bridge/hwDeviceBridge.ts         | 已建模 |
| IPC-08~10 | MS-11     | src/process/bridge/hwSensorBridge.ts         | 已建模 |
| RC-02     | MS-12     | src/renderer/pages/device/DevicePanel.tsx    | 已建模 |
| RC-03     | MS-13     | src/renderer/pages/dashboard/Dashboard.tsx   | 已建模 |
| RC-04     | MS-14     | src/renderer/pages/smarthome/SmartHome.tsx   | 已建模 |
| RC-05     | MS-15     | src/renderer/pages/notify/NotifySettings.tsx | 已建模 |

---

## AionUi 复用追溯

| AionUi 组件     | 实际代码位置                                  | HW Studio 使用方式         |
| --------------- | --------------------------------------------- | -------------------------- |
| Database        | src/process/database/                         | 直接复用，v9 追加 HW 表    |
| IPC Bridge      | src/common/ipcBridge.ts + src/process/bridge/ | 追加 hw.\* 命名空间        |
| preload.ts      | src/preload.ts                                | 不修改（单通道代理模式）   |
| Router          | src/renderer/router.tsx                       | 追加 HW 页面路由           |
| Layout          | src/renderer/layout.tsx                       | 复用，改 branding          |
| Conversation    | src/renderer/pages/conversation/              | 复用 + 扩展硬件消息        |
| Auth            | src/renderer/context/AuthContext.tsx          | 直接复用                   |
| AcpAgentManager | src/process/task/AcpAgentManager.ts           | 继承扩展 → HwAgentManager  |
| mcpServices     | src/process/services/mcpServices/             | 复用管理模式               |
| Channels        | src/channels/                                 | 复用 Telegram 插件基础设施 |

---

## 追溯完整性验证

**12 个用例 → 全部有 PIM 建模**

**20 个用户故事覆盖率**：

- P0 (7 个): 100% 已建模到 CODE
- P1 (8 个): 100% 已建模到 CODE
- P2 (5 个): 已建模到 PIM，CODE 标记为 Phase 2

**6 个业务流程 → 全部有领域服务和应用服务对应**

**20 个领域事件 → 全部有 IPC/Bridge 对应**

**AionUi 复用率 → 基础架构 100% 复用，新增代码仅为硬件业务逻辑**
