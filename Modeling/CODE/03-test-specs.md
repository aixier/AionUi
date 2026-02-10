# CODE-03: 测试规格（Test Specifications）

> 层级：CODE（代码级规格）
> 框架：Vitest（与 AionUi 一致）
> 追溯：TS → MS（模块规格）→ NS（Node 服务）→ DS（领域服务）→ UC（用例）
> 基线：AionUi v1.7.9 的测试模式

## 测试策略

| 测试层       | 工具                      | 覆盖目标             | 运行频率 |
| ------------ | ------------------------- | -------------------- | -------- |
| 单元测试     | Vitest                    | 领域逻辑、工具函数   | 每次提交 |
| 集成测试     | Vitest + mock             | IPC Bridge、服务交互 | 每次提交 |
| 硬件模拟测试 | Vitest + serial-port-mock | 串口通信、设备检测   | 每次提交 |
| E2E 测试     | Playwright                | 关键用户流程         | 每次发布 |

## 测试规格总览

| ID    | 测试文件                 | 对应 MS  | 对应 DS        | 优先级 |
| ----- | ------------------------ | -------- | -------------- | ------ |
| TS-01 | serial-bridge.test.ts    | MS-01    | DS-01, DS-02   | P0     |
| TS-02 | device-detector.test.ts  | MS-02    | DS-02          | P0     |
| TS-03 | firmware-flasher.test.ts | MS-04    | DS-01          | P0     |
| TS-04 | mcp-embedded.test.ts     | MS-05    | DS-04, DS-05   | P0     |
| TS-05 | notify-center.test.ts    | MS-08    | DS-08          | P1     |
| TS-06 | lan-discovery.test.ts    | MS-07    | DS-09          | P1     |
| TS-07 | smarthome-bridge.test.ts | MS-09    | DS-10          | P1     |
| TS-08 | hw-device-bridge.test.ts | MS-10    | IPC-01~05      | P0     |
| TS-09 | database.test.ts         | DB-01~08 | -              | P0     |
| TS-10 | e2e-provision.test.ts    | -        | UC-02 完整流程 | P1     |

---

## TS-01: serial-bridge.test.ts

**模块**：MS-01 `src/services/serial-bridge.ts`
**领域服务**：DS-01 DeviceProvisioningService, DS-02 DeviceDetectionService
**用例**：UC-02 设备初始化与配网
**Mock**：serialport → @serialport/binding-mock

### 测试用例

| #   | 用例                                       | 类型 | 验证                           |
| --- | ------------------------------------------ | ---- | ------------------------------ |
| 1.1 | 扫描串口返回 ESP32 设备                    | 单元 | VID/PID 匹配正确               |
| 1.2 | 打开串口成功                               | 单元 | 连接状态 = open                |
| 1.3 | 打开不存在的串口抛出 SERIAL_PORT_NOT_FOUND | 单元 | 错误码正确                     |
| 1.4 | 写入数据到串口                             | 单元 | 数据完整发送                   |
| 1.5 | 读取串口数据（超时）                       | 单元 | 超时后抛出 SERIAL_READ_TIMEOUT |
| 1.6 | USB 设备插入触发 add 事件                  | 集成 | onDeviceChange 回调被调用      |
| 1.7 | USB 设备拔出触发 remove 事件               | 集成 | onDeviceChange 回调被调用      |
| 1.8 | 并发写入操作排队执行                       | 单元 | 数据不交错                     |
| 1.9 | 自动重连：断开后 3 秒重试                  | 集成 | 重连成功后状态恢复             |

### 验收标准对应

- US-03: "插入后 3 秒内弹出检测提示" → 测试 1.6 验证事件触发
- US-04: "通过串口写入 WiFi 凭证" → 测试 1.4 验证数据写入

---

## TS-02: device-detector.test.ts

**模块**：MS-02 `src/services/device-detector.ts`
**领域服务**：DS-02 DeviceDetectionService
**用例**：UC-02 设备初始化

### 测试用例

| #   | 用例                              | 类型 | 验证                             |
| --- | --------------------------------- | ---- | -------------------------------- |
| 2.1 | VID=303A PID=1001 识别为 ESP32-S3 | 单元 | chipModel = 'ESP32-S3'           |
| 2.2 | VID=10C4 PID=EA60 识别为 CP210x   | 单元 | chipModel 正确                   |
| 2.3 | 未知 VID/PID 返回 null            | 单元 | identify() 返回 null             |
| 2.4 | 检测到已有 HW-OS 固件             | 单元 | hasFirmware = true, version 正确 |
| 2.5 | 检测到无固件设备                  | 单元 | hasFirmware = false              |
| 2.6 | 同时插入多个设备，全部被发现      | 集成 | 返回正确数量                     |
| 2.7 | startWatching 后新设备触发回调    | 集成 | onDeviceFound 被调用             |
| 2.8 | stopWatching 后不再触发回调       | 集成 | 回调不被调用                     |

### 验收标准对应

- US-03: "无需手动选串口" → 测试 2.1~2.3 验证自动识别
- US-06: "3 秒内被基座发现" → 需要硬件模拟测试

---

## TS-03: firmware-flasher.test.ts

**模块**：MS-04 `src/services/firmware-flasher.ts`
**领域服务**：DS-01 DeviceProvisioningService
**用例**：UC-02 设备初始化, UC-09 固件更新
**Mock**：child_process.spawn → mock 替代 esptool

### 测试用例

| #   | 用例                          | 类型        | 验证                       |
| --- | ----------------------------- | ----------- | -------------------------- |
| 3.1 | 烧录固件成功                  | 集成        | FlashResult.success = true |
| 3.2 | 烧录进度回调正确              | 集成        | percent 从 0 递增到 100    |
| 3.3 | 串口被占用时烧录失败          | 单元        | 错误码正确                 |
| 3.4 | 固件文件不存在时报错          | 单元        | 错误码正确                 |
| 3.5 | OTA 更新（WiFi HTTP）         | 集成 (mock) | HTTP POST 成功             |
| 3.6 | listFirmware 返回捆绑固件列表 | 单元        | 至少包含 1 个固件          |
| 3.7 | getEsptoolPath 返回有效路径   | 单元        | 文件存在                   |

---

## TS-04: mcp-embedded.test.ts

**模块**：MS-05 `src/services/mcp-embedded.ts`
**领域服务**：DS-04 SolutionGenerationService, DS-05 SolutionDeployService
**用例**：UC-03 创建方案

### 测试用例

| #   | 用例                         | 类型 | 验证                             |
| --- | ---------------------------- | ---- | -------------------------------- |
| 4.1 | startAll 启动所有 MCP Server | 集成 | 所有 Server 状态 = running       |
| 4.2 | stopAll 停止所有 Server      | 集成 | 所有 Server 状态 = stopped       |
| 4.3 | getStatus 返回正确信息       | 单元 | 包含 name, status, tools         |
| 4.4 | Server 崩溃后自动重启        | 集成 | 3 秒内重启成功                   |
| 4.5 | restart 重启指定 Server      | 集成 | PID 变化，状态恢复 running       |
| 4.6 | device-mcp Tools 列表正确    | 集成 | 包含 push_config, push_script 等 |
| 4.7 | sensor-mcp Tools 列表正确    | 集成 | 包含 list_sensors, read_data 等  |

---

## TS-05: notify-center.test.ts

**模块**：MS-08 `src/services/notify-center.ts`
**领域服务**：DS-08 NotificationDispatchService
**用例**：UC-05, UC-08
**Mock**：grammy Bot API, HTTP 请求

### 测试用例

| #   | 用例                         | 类型        | 验证                                     |
| --- | ---------------------------- | ----------- | ---------------------------------------- |
| 5.1 | 桌面通知默认开启             | 单元        | getChannels() 包含 desktop, enabled=true |
| 5.2 | 配置 Telegram 渠道           | 集成        | Token 加密存储到 DB                      |
| 5.3 | 测试 Telegram 发送           | 集成 (mock) | Bot API 被调用                           |
| 5.4 | 配置 Server酱 渠道           | 集成        | sendKey 加密存储                         |
| 5.5 | 测试 Bark 发送               | 集成 (mock) | HTTP POST 被调用                         |
| 5.6 | dispatch INFO 只发桌面       | 单元        | 仅 desktop 渠道被调用                    |
| 5.7 | dispatch CRITICAL 发所有渠道 | 单元        | 所有启用渠道被调用                       |
| 5.8 | 冷却时间内不重复发送         | 单元        | 60 秒内第二次发送被跳过                  |
| 5.9 | 发送失败重试 2 次            | 集成 (mock) | 重试后最终失败，记录日志                 |

### 验收标准对应

- US-11: "装了就能收桌面通知" → 测试 5.1
- US-15: "告警触发 → 通知发送 < 5 秒" → 测试 5.7 验证延迟

---

## TS-06: lan-discovery.test.ts

**模块**：MS-07 `src/services/lan-discovery.ts`
**领域服务**：DS-09 LanDiscoveryService
**用例**：UC-06
**Mock**：bonjour, miio, mqtt.js, node-ssdp

### 测试用例

| #   | 用例                         | 类型        | 验证                 |
| --- | ---------------------------- | ----------- | -------------------- |
| 6.1 | mDNS 发现 HomeAssistant      | 集成 (mock) | 返回 HA 设备信息     |
| 6.2 | miio 发现米家设备            | 集成 (mock) | 返回米家设备 + token |
| 6.3 | MQTT 发现设备                | 集成 (mock) | 返回 MQTT 设备       |
| 6.4 | SSDP 发现 UPnP 设备          | 集成 (mock) | 返回 UPnP 设备       |
| 6.5 | 多协议并行扫描               | 集成 (mock) | 所有协议结果合并     |
| 6.6 | 设备去重（同一设备不同协议） | 单元        | 合并为一条记录       |
| 6.7 | 后台刷新检测到设备离线       | 集成 (mock) | onDeviceLost 被调用  |
| 6.8 | registerDevice 写入数据库    | 集成        | DB-07 新增记录       |

### 验收标准对应

- US-12: "启动后局域网扫描" → 测试 6.5

---

## TS-07: smarthome-bridge.test.ts

**模块**：MS-09 `src/services/smarthome-bridge.ts`
**领域服务**：DS-10 SmartHomeControlService
**用例**：UC-06
**Mock**：miio device, mqtt client, node-fetch

### 测试用例

| #   | 用例                         | 类型        | 验证                          |
| --- | ---------------------------- | ----------- | ----------------------------- |
| 7.1 | miio 控制米家设备 (power on) | 集成 (mock) | device.call 被调用            |
| 7.2 | miio 控制窗帘 (close)        | 集成 (mock) | 正确参数                      |
| 7.3 | MQTT publish 控制            | 集成 (mock) | publish topic/payload 正确    |
| 7.4 | HA REST API 控制             | 集成 (mock) | HTTP POST 请求正确            |
| 7.5 | 控制超时 5 秒                | 单元        | ControlResult.success = false |
| 7.6 | 设备离线时控制失败           | 单元        | 返回错误信息                  |
| 7.7 | getState 返回设备状态        | 集成 (mock) | 包含 power, position 等       |

---

## TS-08: hw-device-bridge.test.ts

**模块**：MS-10 `src/process/bridge/hwDeviceBridge.ts`
**IPC 通道**：hw.device.detect, hw.device.provision, hw.device.list, hw.device.status, hw.device.event
**模式**：使用 `bridge.buildProvider/buildEmitter` 的 mock

### 测试用例

| #   | 用例                             | 类型 | 验证                    |
| --- | -------------------------------- | ---- | ----------------------- |
| 8.1 | hw.device.detect 返回设备列表    | 集成 | Provider 响应格式正确   |
| 8.2 | hw.device.provision 配网成功     | 集成 | 返回 deviceId + IP      |
| 8.3 | hw.device.provision 配网失败     | 集成 | 返回错误信息            |
| 8.4 | hw.device.status 返回设备状态    | 集成 | 包含完整 StatusResponse |
| 8.5 | hw.device.event 推送设备发现事件 | 集成 | Emitter 数据格式正确    |

---

## TS-09: database.test.ts

**对应**：DB-01 ~ DB-08（v9 迁移新增表）
**前提**：AionUi v1~v8 迁移已通过

### 测试用例

| #   | 用例                           | 类型 | 验证                         |
| --- | ------------------------------ | ---- | ---------------------------- |
| 9.1 | v9 迁移创建所有 HW Studio 表   | 单元 | 8 张新增表全部创建成功       |
| 9.2 | devices CRUD                   | 单元 | 增删改查正常                 |
| 9.3 | sensor_data 批量插入+范围查询  | 单元 | 索引查询 < 10ms              |
| 9.4 | solutions CRUD                 | 单元 | JSON 字段序列化正确          |
| 9.5 | notification_channels 默认数据 | 单元 | 6 个渠道，desktop 默认启用   |
| 9.6 | smart_devices CRUD             | 单元 | 状态转换正确                 |
| 9.7 | 数据清理（sensor_data 7天）    | 单元 | 过期数据被删除               |
| 9.8 | v9 迁移 rollback               | 集成 | 表全部删除，不影响 AionUi 表 |

---

## TS-10: e2e-provision.test.ts（E2E）

**用例**：UC-02 设备初始化与配网完整流程
**工具**：Playwright + serial-port-mock

### 测试场景

```
1. 启动 HW Studio
2. 模拟 USB 设备插入（ESP32-S3）
3. 验证弹出"检测到新设备"通知
4. 点击"初始化"
5. 验证固件烧录进度条
6. 验证 AI 对话询问 WiFi
7. 输入 WiFi 信息
8. 验证设备在线（显示 IP）
9. 验证设备面板显示设备信息
```

### 验收标准

- US-03: 插入后 3 秒内弹出 → 步骤 3 验证
- US-04: 对话配好 WiFi → 步骤 6~8 验证
- US-20: 不离开 HW Studio → 全程在应用内

---

## 测试覆盖率目标

| 模块类型                | 覆盖率目标   | 说明                |
| ----------------------- | ------------ | ------------------- |
| 主进程服务 (NS-\*)      | >= 80%       | 核心业务逻辑        |
| IPC Bridge (hw\*Bridge) | >= 70%       | 请求-响应格式验证   |
| React 组件              | >= 60%       | 关键交互和状态      |
| 数据库操作 (v9 迁移)    | >= 90%       | CRUD + 迁移         |
| E2E 流程                | 覆盖 P0 用例 | UC-01, UC-02, UC-03 |

## 测试运行命令

```bash
# 全部测试
npm test

# 单元测试
npm run test:unit

# 集成测试
npm run test:integration

# E2E 测试
npm run test:e2e

# 覆盖率报告
npm run test:coverage
```

## 测试文件位置

```
src/tests/                       # HW Studio 测试文件
├── serial-bridge.test.ts        # TS-01
├── device-detector.test.ts      # TS-02
├── firmware-flasher.test.ts     # TS-03
├── mcp-embedded.test.ts         # TS-04
├── notify-center.test.ts        # TS-05
├── lan-discovery.test.ts        # TS-06
├── smarthome-bridge.test.ts     # TS-07
├── hw-device-bridge.test.ts     # TS-08
├── database.test.ts             # TS-09
└── e2e-provision.test.ts        # TS-10
```
