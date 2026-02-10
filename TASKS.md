# HW Studio 二开任务列表

> 基于 AionUi v1.7.9 (hw-studio 分支) 二次开发
> 参考：`Modeling/` 全套 MDA 文档 (CIM → PIM → PSM → CODE)
> 状态：待开始 / 进行中 / 已完成 / 阻塞

---

## 一、基础设施（Infrastructure）

| #   | 状态   | 任务目标                                                                                                                                                                                  | 参考文档                          | 修改/新增文件                             |
| --- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- | ----------------------------------------- |
| 001 | 已完成 | 安装 HW Studio 新增 npm 依赖（serialport, usb-detection, miio, mqtt, bonjour-service, node-ssdp, nodemailer, echarts, monaco-editor）                                                     | PSM-03 npm依赖表                  | `package.json`                            |
| 002 | 已完成 | 数据库 schema 版本号升级 CURRENT_DB_VERSION = 9                                                                                                                                           | PSM-04 迁移策略                   | 修改 `src/process/database/schema.ts`     |
| 003 | 已完成 | 实现 v9 数据库迁移：创建 8 张 HW Studio 新表（devices, sensor_modules, sensor_data, solutions, notification_channels, notification_logs, smart_devices, alert_history）+ 默认通知渠道数据 | PSM-04 DB-01~DB-08                | 修改 `src/process/database/migrations.ts` |
| 004 | 已完成 | 新增 HW Studio 数据库行类型定义（DeviceRow, SensorModuleRow, SensorDataRow, SolutionRow 等）                                                                                              | PSM-04 各表定义                   | 修改 `src/process/database/types.ts`      |
| 005 | 已完成 | 在 ipcBridge.ts 中新增 HW Studio IPC 通道定义（hwDevice, hwFirmware, hwSensor, hwNotify, hwSmartHome, hwSolution, hwAlert, hwDriver 共 26 个通道）                                        | PSM-05 通道定义                   | 修改 `src/common/ipcBridge.ts`            |
| 006 | 已完成 | 新增 HW Studio IPC 类型定义文件（所有 Request/Response/Event 接口）                                                                                                                       | PSM-05 各通道详细定义             | 新增 `src/common/hwTypes.ts`              |
| 007 | 已完成 | 在 initAllBridges() 中注册 8 个 HW bridge 初始化调用                                                                                                                                      | PSM-05 Bridge初始化, PSM-01 EA-02 | 修改 `src/process/bridge/index.ts`        |
| 008 | 已完成 | 在 initializeProcess() 中追加 initHwServices() 调用                                                                                                                                       | PSM-01 EA-01                      | 修改 `src/process/index.ts`               |
| 009 | 已完成 | 新增 HW 服务初始化入口（按依赖顺序启动 8 个服务）                                                                                                                                         | PSM-01 服务启动顺序               | 新增 `src/services/index.ts`              |
| 010 | 已完成 | 新增 IService 接口定义和服务注册/获取工具                                                                                                                                                 | CODE-01 MS各模块                  | 新增 `src/services/types.ts`              |

---

## 二、核心硬件服务 P0（Core Hardware Services）

| #   | 状态   | 任务目标                                                                               | 参考文档                    | 修改/新增文件                                         |
| --- | ------ | -------------------------------------------------------------------------------------- | --------------------------- | ----------------------------------------------------- |
| 011 | 已完成 | 实现 SerialBridge 串口管理服务：串口扫描、连接、读写、USB 插拔监听、操作队列、自动重连 | PSM-03 NS-01, CODE-01 MS-01 | 新增 `src/services/serial-bridge.ts`                  |
| 012 | 已完成 | 实现 DeviceDetector 设备检测服务：VID/PID 识别、固件版本检测、设备发现/丢失事件        | PSM-03 NS-02, CODE-01 MS-02 | 新增 `src/services/device-detector.ts`                |
| 013 | 已完成 | 实现 DriverInstaller 驱动安装服务：CP210x/CH340 检测与静默安装（Windows UAC）          | PSM-03 NS-03, CODE-01 MS-03 | 新增 `src/services/driver-installer.ts`               |
| 014 | 已完成 | 实现 FirmwareFlasher 固件烧录服务：esptool 调用、进度解析、OTA HTTP 更新               | PSM-03 NS-04, CODE-01 MS-04 | 新增 `src/services/firmware-flasher.ts`               |
| 015 | 已完成 | 捆绑 esptool 可执行文件（PyInstaller 打包版），配置 extraResources 路径                | PSM-03 NS-04                | 新增 `resources/esptool/`，修改 electron-builder 配置 |
| 016 | 已完成 | 捆绑 CP210x/CH340 驱动安装程序（仅 Windows）                                           | PSM-03 NS-03, CODE-01 MS-03 | 新增 `resources/drivers/`                             |

---

## 三、IPC Bridge P0（Core Bridges）

| #   | 状态   | 任务目标                                                                                                  | 参考文档                        | 修改/新增文件                                 |
| --- | ------ | --------------------------------------------------------------------------------------------------------- | ------------------------------- | --------------------------------------------- |
| 017 | 已完成 | 实现 hwDeviceBridge：hw.device.detect / provision / list / status（Provider）+ hw.device.event（Emitter） | PSM-05 IPC-01~05, CODE-01 MS-10 | 新增 `src/process/bridge/hwDeviceBridge.ts`   |
| 018 | 已完成 | 实现 hwFirmwareBridge：hw.firmware.flash（Provider）+ hw.firmware.progress（Emitter）                     | PSM-05 IPC-06~07                | 新增 `src/process/bridge/hwFirmwareBridge.ts` |
| 019 | 已完成 | 实现 hwSensorBridge：hw.sensor.subscribe / unsubscribe / history（Provider）+ hw.sensor.data（Emitter）   | PSM-05 IPC-08~10, CODE-01 MS-11 | 新增 `src/process/bridge/hwSensorBridge.ts`   |
| 020 | 已完成 | 实现 hwDriverBridge：hw.driver.check / install（Provider）                                                | PSM-05 IPC-23~24                | 新增 `src/process/bridge/hwDriverBridge.ts`   |
| 021 | 已完成 | 实现 hwSolutionBridge：hw.solution.list / push / get-script（Provider）                                   | PSM-05 IPC-20~22                | 新增 `src/process/bridge/hwSolutionBridge.ts` |
| 022 | 已完成 | 实现 hwAlertBridge：hw.alert.history（Provider）+ hw.alert.event（Emitter）                               | PSM-05 IPC-25~26                | 新增 `src/process/bridge/hwAlertBridge.ts`    |

---

## 四、前端基础（Frontend Foundation）

| #   | 状态   | 任务目标                                                                                               | 参考文档           | 修改/新增文件                                             |
| --- | ------ | ------------------------------------------------------------------------------------------------------ | ------------------ | --------------------------------------------------------- |
| 023 | 已完成 | 在 router.tsx 中追加 5 条 HW Studio 路由（/device, /dashboard, /smarthome, /notify-settings, /editor） | PSM-02 路由定义    | 修改 `src/renderer/router.tsx`                            |
| 024 | 已完成 | 修改 Titlebar branding：AionUi → HW Studio                                                             | PSM-02 布局结构    | 修改 `src/renderer/components/Titlebar/` 相关文件         |
| 025 | 已完成 | 实现 HwNavigationMenu 侧边栏导航组件（设备/仪表盘/智能家居/通知 导航入口）                             | PSM-02 布局结构    | 新增 `src/renderer/components/HwNavigationMenu.tsx`       |
| 026 | 已完成 | 在 sider.tsx 中集成 HwNavigationMenu（对话列表下方追加硬件功能导航）                                   | PSM-02 布局结构    | 修改 `src/renderer/sider.tsx`                             |
| 027 | 已完成 | 实现 DeviceContext（设备列表、当前设备、传感器模块状态管理）                                           | PSM-02 Context设计 | 新增 `src/renderer/context/DeviceContext.tsx`             |
| 028 | 已完成 | 实现 SensorDataContext（实时传感器数据流、订阅管理）                                                   | PSM-02 Context设计 | 新增 `src/renderer/context/SensorDataContext.tsx`         |
| 029 | 已完成 | 实现 SmartHomeContext（智能设备列表和状态管理）                                                        | PSM-02 Context设计 | 新增 `src/renderer/context/SmartHomeContext.tsx`          |
| 030 | 已完成 | 实现 NotifyContext（通知渠道列表和状态管理）                                                           | PSM-02 Context设计 | 新增 `src/renderer/context/NotifyContext.tsx`             |
| 031 | 已完成 | 实现 useDevice hook（设备状态 + 操作封装）                                                             | PSM-02 Hooks       | 新增 `src/renderer/hooks/useDevice.ts`                    |
| 032 | 已完成 | 实现 useSensorData hook（传感器实时数据 + 历史查询）                                                   | PSM-02 Hooks       | 新增 `src/renderer/hooks/useSensorData.ts`                |
| 033 | 已完成 | 实现 useDeviceDetection hook（USB 设备检测事件监听）                                                   | PSM-02 Hooks       | 新增 `src/renderer/hooks/useDeviceDetection.ts`           |
| 034 | 已完成 | 实现 useSmartDevices hook（智能设备列表 + 控制）                                                       | PSM-02 Hooks       | 新增 `src/renderer/hooks/useSmartDevices.ts`              |
| 035 | 已完成 | 实现 useNotifyChannels hook（通知渠道状态 + 配置）                                                     | PSM-02 Hooks       | 新增 `src/renderer/hooks/useNotifyChannels.ts`            |
| 036 | 已完成 | 实现 DeviceNotification 全局 Toast 组件（设备事件通知：插入/在线/离线/告警）                           | PSM-02 RC-10       | 新增 `src/renderer/components/DeviceNotification.tsx`     |
| 037 | 已完成 | 在 App/Layout 层注入 DeviceContext + SensorDataContext + 全局设备事件监听                              | PSM-02 Context     | 修改 `src/renderer/index.ts` 或 `src/renderer/layout.tsx` |

---

## 五、AI/MCP 集成 P0（AI Integration）

| #   | 状态   | 任务目标                                                                                                                               | 参考文档                    | 修改/新增文件                                 |
| --- | ------ | -------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- | --------------------------------------------- |
| 038 | 已完成 | 实现 McpEmbedded 内嵌 MCP Server 管理服务：启动/停止/重启 device-mcp 和 sensor-mcp，复用 AionUi mcpServices 模式                       | PSM-03 NS-05, CODE-01 MS-05 | 新增 `src/services/mcp-embedded.ts`           |
| 039 | 已完成 | 实现 device-mcp Server（MCP 协议，Tools: init_device, scan_modules, push_config, push_script, get_status, repl_exec, update_firmware） | PSM-01 EA-05 MCP Server列表 | 新增 `src/mcp-servers/device-mcp/` 或独立进程 |
| 040 | 已完成 | 实现 sensor-mcp Server（MCP 协议，Tools: list_sensors, read_data, stream_data, analyze_data）                                          | PSM-01 EA-05 MCP Server列表 | 新增 `src/mcp-servers/sensor-mcp/` 或独立进程 |
| 041 | 已完成 | 实现 AcpHwAdapter（扩展 AcpAgentManager，注入硬件上下文到 AI 对话）                                                                    | PSM-03 NS-06, CODE-01 MS-06 | 新增 `src/agent/hw/acp-hw-adapter.ts`         |
| 042 | 已完成 | 实现 HwAgentManager（继承 BaseAgentManager，硬件上下文注入、MCP 自动配置、权限拦截、设备事件转发）                                     | PSM-01 EA-03 HwAgentManager | 新增 `src/process/task/HwAgentManager.ts`     |

---

## 六、设备初始化对话框 P0（Device Init Dialogs）

| #   | 状态   | 任务目标                                                                               | 参考文档     | 修改/新增文件                                          |
| --- | ------ | -------------------------------------------------------------------------------------- | ------------ | ------------------------------------------------------ |
| 043 | 已完成 | 实现 DeviceInitDialog 设备初始化引导模态框（3 步：设备确认 → 固件烧录 → 完成配网入口） | PSM-02 RC-07 | 新增 `src/renderer/components/DeviceInitDialog.tsx`    |
| 044 | 已完成 | 实现 WifiSetupDialog WiFi 配网 fallback 模态框（WiFi 名称/密码输入 + 连接进度）        | PSM-02 RC-08 | 新增 `src/renderer/components/WifiSetupDialog.tsx`     |
| 045 | 已完成 | 实现 FirmwareFlashDialog 固件烧录进度模态框（版本信息 + 进度条 + 日志输出）            | PSM-02 RC-09 | 新增 `src/renderer/components/FirmwareFlashDialog.tsx` |

---

## 七、对话页扩展 P0（Chat Extension）

| #   | 状态   | 任务目标                                                                       | 参考文档          | 修改/新增文件                                                     |
| --- | ------ | ------------------------------------------------------------------------------ | ----------------- | ----------------------------------------------------------------- |
| 046 | 已完成 | 实现 DeviceStatusBar 对话页顶部设备状态栏（当前设备在线/离线/IP 指示）         | PSM-02 RC-01 扩展 | 新增 `src/renderer/components/DeviceStatusBar.tsx`                |
| 047 | 已完成 | 实现 DeviceEventMessage 设备事件消息类型（设备发现、配网成功等显示为系统消息） | PSM-02 RC-01 扩展 | 新增 `src/renderer/pages/conversation/acp/DeviceEventMessage.tsx` |
| 048 | 已完成 | 实现 SolutionPreview 方案预览卡片（AI 生成方案后在对话中展示预览）             | PSM-02 RC-01 扩展 | 新增 `src/renderer/pages/conversation/acp/SolutionPreview.tsx`    |
| 049 | 已完成 | 实现 PushButton 推送快捷按钮（集成到 SendBox 旁，一键推送方案到设备）          | PSM-02 RC-01 扩展 | 新增 `src/renderer/pages/conversation/components/PushButton.tsx`  |
| 050 | 已完成 | 实现 HardwarePrompts 硬件场景快捷入口（"帮我做一个温度计" 等预设 Prompt）      | PSM-02 RC-01 扩展 | 新增 `src/renderer/pages/conversation/HardwarePrompts.tsx`        |
| 051 | 已完成 | 在对话页集成 DeviceStatusBar + PushButton + HardwarePrompts                    | PSM-02 RC-01      | 修改 `src/renderer/pages/conversation/ChatLayout.tsx` 或相关文件  |

---

## 八、设备管理页 P1（Device Panel）

| #   | 状态   | 任务目标                                                                                | 参考文档     | 修改/新增文件                                                 |
| --- | ------ | --------------------------------------------------------------------------------------- | ------------ | ------------------------------------------------------------- |
| 052 | 已完成 | 实现 DevicePanel 页面主框架（设备选择器 + 信息卡片 + 传感器列表 + 活动方案 + 快捷操作） | PSM-02 RC-02 | 新增 `src/renderer/pages/device/index.tsx`, `DevicePanel.tsx` |
| 053 | 已完成 | 实现 DeviceInfoCard 子组件（设备名称/型号/在线状态/IP/固件版本/内存/运行时长）          | PSM-02 RC-02 | 新增 `src/renderer/pages/device/DeviceInfoCard.tsx`           |
| 054 | 已完成 | 实现 SensorModuleCard 子组件（单个 ESP-NOW 传感器模块卡片：类型/状态/电量/最新读数）    | PSM-02 RC-02 | 新增 `src/renderer/pages/device/SensorModuleCard.tsx`         |
| 055 | 已完成 | 实现 ActiveSolutionCard 子组件（当前运行方案名称/状态/快捷操作）                        | PSM-02 RC-02 | 新增 `src/renderer/pages/device/ActiveSolutionCard.tsx`       |
| 056 | 已完成 | 实现 DeviceSelector 多设备切换下拉组件                                                  | PSM-02 RC-02 | 新增 `src/renderer/pages/device/DeviceSelector.tsx`           |

---

## 九、数据仪表盘页 P1（Dashboard）

| #   | 状态   | 任务目标                                                               | 参考文档     | 修改/新增文件                                                  |
| --- | ------ | ---------------------------------------------------------------------- | ------------ | -------------------------------------------------------------- |
| 057 | 已完成 | 实现 Dashboard 页面主框架（时间范围选择 + 图表网格 + 数据摘要 + 导出） | PSM-02 RC-03 | 新增 `src/renderer/pages/dashboard/index.tsx`, `Dashboard.tsx` |
| 058 | 已完成 | 实现 SensorChart 传感器折线图组件（ECharts，实时数据 + 历史数据切换）  | PSM-02 RC-03 | 新增 `src/renderer/pages/dashboard/SensorChart.tsx`            |
| 059 | 已完成 | 实现 DataSummary 数据摘要组件（最高/最低/平均值统计）                  | PSM-02 RC-03 | 新增 `src/renderer/pages/dashboard/DataSummary.tsx`            |
| 060 | 已完成 | 实现 CSV 导出功能（导出指定时间范围的传感器数据）                      | PSM-02 RC-03 | 新增 `src/renderer/pages/dashboard/ExportButton.tsx`           |

---

## 十、通知系统 P1（Notification System）

| #   | 状态   | 任务目标                                                                                                                | 参考文档                    | 修改/新增文件                                                    |
| --- | ------ | ----------------------------------------------------------------------------------------------------------------------- | --------------------------- | ---------------------------------------------------------------- |
| 061 | 已完成 | 实现 NotifyCenter 通知中心服务：多渠道分发（desktop/telegram/serverchan/bark/email/webhook）、冷却时间、失败重试        | PSM-03 NS-08, CODE-01 MS-08 | 新增 `src/services/notify-center.ts`                             |
| 062 | 已完成 | 实现 hwNotifyBridge：hw.notify.list / configure / test / toggle（Provider）                                             | PSM-05 IPC-11~14            | 新增 `src/process/bridge/hwNotifyBridge.ts`                      |
| 063 | 已完成 | 实现 NotifySettings 页面主框架（渠道列表 + 各渠道配置面板 + 测试按钮）                                                  | PSM-02 RC-05                | 新增 `src/renderer/pages/notify/index.tsx`, `NotifySettings.tsx` |
| 064 | 已完成 | 实现 NotifyChannelCard 子组件（单个通知渠道卡片：状态/开关/配置/测试）                                                  | PSM-02 RC-05                | 新增 `src/renderer/pages/notify/NotifyChannelCard.tsx`           |
| 065 | 已完成 | 实现各渠道配置面板（TelegramConfigPanel, ServerchanConfigPanel, BarkConfigPanel, EmailConfigPanel, WebhookConfigPanel） | PSM-05 IPC-12               | 新增 `src/renderer/pages/notify/panels/` 目录下各面板            |
| 066 | 已完成 | 实现凭证加密存储（使用 Electron safeStorage 或 AES-256-GCM 加密通知渠道凭证）                                           | PSM-04 凭证加密             | 新增 `src/services/credential-store.ts` 或集成到 notify-center   |

---

## 十一、智能家居 P1（Smart Home）

| #   | 状态   | 任务目标                                                                                                         | 参考文档                    | 修改/新增文件                                                  |
| --- | ------ | ---------------------------------------------------------------------------------------------------------------- | --------------------------- | -------------------------------------------------------------- |
| 067 | 已完成 | 实现 LanDiscovery 局域网发现服务：mDNS/miio/MQTT/SSDP 多协议并行扫描、去重、后台刷新                             | PSM-03 NS-07, CODE-01 MS-07 | 新增 `src/services/lan-discovery.ts`                           |
| 068 | 已完成 | 实现 SmartHomeBridge 智能家居桥接服务：miio/MQTT/HA REST API 多协议控制                                          | PSM-03 NS-09, CODE-01 MS-09 | 新增 `src/services/smarthome-bridge.ts`                        |
| 069 | 已完成 | 实现 hwSmartHomeBridge：hw.smarthome.scan / list / register / control（Provider）+ hw.smarthome.event（Emitter） | PSM-05 IPC-15~19            | 新增 `src/process/bridge/hwSmartHomeBridge.ts`                 |
| 070 | 已完成 | 实现 SmartHome 页面主框架（扫描按钮 + 设备网格 + 已注册设备列表 + 空状态引导）                                   | PSM-02 RC-04                | 新增 `src/renderer/pages/smarthome/index.tsx`, `SmartHome.tsx` |
| 071 | 已完成 | 实现 SmartDeviceCard 子组件（单个智能设备卡片：协议图标/名称/状态/控制按钮）                                     | PSM-02 RC-04                | 新增 `src/renderer/pages/smarthome/SmartDeviceCard.tsx`        |

---

## 十二、脚本编辑器 P2（Script Editor）

| #   | 状态   | 任务目标                                                               | 参考文档     | 修改/新增文件                                                  |
| --- | ------ | ---------------------------------------------------------------------- | ------------ | -------------------------------------------------------------- |
| 072 | 已完成 | 实现 ScriptEditor 页面（Monaco Editor + hwos API 补全 + 推送日志面板） | PSM-02 RC-06 | 新增 `src/renderer/pages/editor/index.tsx`, `ScriptEditor.tsx` |
| 073 | 已完成 | 配置 Monaco Editor Python 语言支持 + hwos API 自动补全词典             | PSM-02 RC-06 | 新增 `src/renderer/pages/editor/hwosCompletions.ts`            |
| 074 | 已完成 | 实现 ConsoleOutput 控制台组件（显示推送日志和设备返回输出）            | PSM-02 RC-06 | 新增 `src/renderer/pages/editor/ConsoleOutput.tsx`             |

---

## 十三、数据管理（Data Management）

| #   | 状态   | 任务目标                                                                                                | 参考文档            | 修改/新增文件                                                  |
| --- | ------ | ------------------------------------------------------------------------------------------------------- | ------------------- | -------------------------------------------------------------- |
| 075 | 已完成 | 实现传感器数据定时清理（sensor_data 保留 7 天，notification_logs 保留 30 天，alert_history 保留 90 天） | PSM-04 数据清理策略 | 新增 `src/services/data-cleaner.ts` 或集成到 services/index.ts |

---

## 十四、测试（Tests）

| #   | 状态   | 任务目标                                                                                         | 参考文档      | 修改/新增文件                             |
| --- | ------ | ------------------------------------------------------------------------------------------------ | ------------- | ----------------------------------------- |
| 076 | 待开始 | TS-01: serial-bridge 单元/集成测试（9 个用例：串口扫描、读写、USB 事件、并发队列、自动重连）     | CODE-03 TS-01 | 新增 `src/tests/serial-bridge.test.ts`    |
| 077 | 待开始 | TS-02: device-detector 单元/集成测试（8 个用例：VID/PID 识别、固件检测、多设备、watching）       | CODE-03 TS-02 | 新增 `src/tests/device-detector.test.ts`  |
| 078 | 待开始 | TS-03: firmware-flasher 集成测试（7 个用例：烧录成功/失败、进度、OTA、固件列表）                 | CODE-03 TS-03 | 新增 `src/tests/firmware-flasher.test.ts` |
| 079 | 待开始 | TS-04: mcp-embedded 集成测试（7 个用例：启动/停止、崩溃重启、Tools 列表验证）                    | CODE-03 TS-04 | 新增 `src/tests/mcp-embedded.test.ts`     |
| 080 | 待开始 | TS-05: notify-center 单元/集成测试（9 个用例：默认渠道、各渠道发送、分发策略、冷却、重试）       | CODE-03 TS-05 | 新增 `src/tests/notify-center.test.ts`    |
| 081 | 待开始 | TS-06: lan-discovery 集成测试（8 个用例：各协议发现、并行扫描、去重、后台刷新、DB 写入）         | CODE-03 TS-06 | 新增 `src/tests/lan-discovery.test.ts`    |
| 082 | 待开始 | TS-07: smarthome-bridge 集成测试（7 个用例：miio/MQTT/HA 控制、超时、离线、状态查询）            | CODE-03 TS-07 | 新增 `src/tests/smarthome-bridge.test.ts` |
| 083 | 待开始 | TS-08: hwDeviceBridge IPC 集成测试（5 个用例：detect/provision/status Provider + event Emitter） | CODE-03 TS-08 | 新增 `src/tests/hw-device-bridge.test.ts` |
| 084 | 待开始 | TS-09: database v9 迁移测试（8 个用例：建表、CRUD、默认数据、查询性能、rollback）                | CODE-03 TS-09 | 新增 `src/tests/database.test.ts`         |
| 085 | 待开始 | TS-10: E2E 设备初始化完整流程测试（Playwright：USB 插入 → 通知 → 初始化 → 烧录 → 配网 → 在线）   | CODE-03 TS-10 | 新增 `src/tests/e2e-provision.test.ts`    |

---

## 依赖关系

```
基础设施 (001-010)
  │
  ├──→ 核心硬件服务 (011-016)
  │       │
  │       └──→ IPC Bridge (017-022)
  │               │
  │               ├──→ 设备初始化对话框 (043-045)
  │               └──→ 对话页扩展 (046-051)
  │
  ├──→ 前端基础 (023-037)
  │       │
  │       ├──→ 设备管理页 (052-056)
  │       ├──→ 数据仪表盘 (057-060)
  │       ├──→ 通知设置页 (063-066)
  │       ├──→ 智能家居页 (070-071)
  │       └──→ 脚本编辑器 (072-074)
  │
  ├──→ AI/MCP 集成 (038-042)
  │
  ├──→ 通知服务 (061-062)
  │
  ├──→ 智能家居服务 (067-069)
  │
  └──→ 测试 (076-085) ← 对应服务完成后编写
```

---

## 统计

| 分类                | 任务数 | 新增文件     | 修改文件     |
| ------------------- | ------ | ------------ | ------------ |
| 基础设施            | 10     | 2            | 7            |
| 核心硬件服务 P0     | 6      | 4+资源       | 构建配置     |
| IPC Bridge P0       | 6      | 6            | -            |
| 前端基础            | 15     | 12           | 3            |
| AI/MCP 集成 P0      | 5      | 5            | -            |
| 设备初始化对话框 P0 | 3      | 3            | -            |
| 对话页扩展 P0       | 6      | 5            | 1            |
| 设备管理页 P1       | 5      | 6            | -            |
| 数据仪表盘 P1       | 4      | 4            | -            |
| 通知系统 P1         | 6      | 7+           | -            |
| 智能家居 P1         | 5      | 5            | -            |
| 脚本编辑器 P2       | 3      | 4            | -            |
| 数据管理            | 1      | 1            | -            |
| 测试                | 10     | 10           | -            |
| **合计**            | **85** | **~70 新增** | **~11 修改** |

### 按优先级

| 优先级       | 任务编号         | 数量 |
| ------------ | ---------------- | ---- |
| P0（必须）   | 001-022, 038-051 | 46   |
| P1（重要）   | 052-071, 075     | 21   |
| P2（有价值） | 072-074          | 3    |
| 测试         | 076-085          | 10   |
| 基础设施     | (含在 P0 中)     | 5    |
