# PSM-04: SQLite 数据库设计

> 层级：PSM（平台相关模型）
> 技术：SQLite + better-sqlite3（同步模式，复用 AionUi）
> 追溯：DB → DM（领域模型）→ BC（限界上下文）
> 基线：AionUi v1.7.9，CURRENT_DB_VERSION = 8

## 数据库总览

```
HW Studio 数据库 (hwstudio.db) — 基于 AionUi 二开
│
├── AionUi 已有表（v1~v8 迁移）──────────────
│   ├── DB-00a users                  (用户，v1 创建，v6 加 jwt_secret)
│   ├── DB-00b conversations          (对话，v1 创建，v8 加 source)
│   ├── DB-00c messages               (消息，v1 创建)
│   ├── DB-00d assistant_plugins      (渠道插件，v7 创建)
│   ├── DB-00e assistant_users        (渠道授权用户，v7 创建)
│   ├── DB-00f assistant_sessions     (渠道会话，v7 创建)
│   └── DB-00g assistant_pairing_codes(配对码，v7 创建)
│
├── HW Studio 新增表（v9 迁移）────────────────
│   ├── DB-01 devices                 (基座设备)
│   ├── DB-02 sensor_modules          (传感器模块)
│   ├── DB-03 sensor_data             (传感器数据)
│   ├── DB-04 solutions               (方案)
│   ├── DB-05 notification_channels   (通知渠道)
│   ├── DB-06 notification_logs       (通知日志)
│   ├── DB-07 smart_devices           (智能设备)
│   └── DB-08 alert_history           (告警历史)
```

> **注意**：AionUi 不存在 `config` 表。键值配置通过 `ConfigStorage`（`src/common/storage.ts`）使用 localStorage / electron-store 实现。

---

## AionUi 已有表（DB-00，v1~v8）

以下表直接从 AionUi 继承，HW Studio 不修改其 schema。

> **实际代码位置**：`src/process/database/schema.ts`（建表）+ `src/process/database/migrations.ts`（迁移）
> **版本管理**：使用 SQLite `PRAGMA user_version`，当前 `CURRENT_DB_VERSION = 8`
> **迁移框架**：`IMigration` 接口 `{ version, name, up(), down() }`，事务执行

### DB-00a: users

```sql
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE,
  password_hash TEXT NOT NULL,
  avatar_path TEXT,
  jwt_secret TEXT,                    -- v6 新增
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_login INTEGER
);

CREATE INDEX idx_users_username ON users(username);
CREATE INDEX idx_users_email ON users(email);
```

### DB-00b: conversations

```sql
CREATE TABLE conversations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('gemini','acp','codex')),
  extra TEXT NOT NULL,                -- JSON: 对话扩展配置（workspace, backend, agentName 等）
  model TEXT,                         -- JSON: TProviderWithModel
  status TEXT CHECK(status IN ('pending','running','finished')),
  source TEXT CHECK(source IN ('aionui','telegram')),  -- v8 新增
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX idx_conversations_user_id ON conversations(user_id);
CREATE INDEX idx_conversations_updated_at ON conversations(updated_at);
CREATE INDEX idx_conversations_type ON conversations(type);
CREATE INDEX idx_conversations_user_updated ON conversations(user_id, updated_at DESC);
CREATE INDEX idx_conversations_source ON conversations(source);             -- v8
CREATE INDEX idx_conversations_source_updated ON conversations(source, updated_at DESC); -- v8
```

### DB-00c: messages

```sql
CREATE TABLE messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  msg_id TEXT,
  type TEXT NOT NULL,
  content TEXT NOT NULL,              -- JSON: 消息内容
  position TEXT CHECK(position IN ('left','right','center','pop')),
  status TEXT CHECK(status IN ('finish','pending','error','work')),
  created_at INTEGER NOT NULL,
  FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
);

CREATE INDEX idx_messages_conversation_id ON messages(conversation_id);
CREATE INDEX idx_messages_created_at ON messages(created_at);
CREATE INDEX idx_messages_type ON messages(type);
CREATE INDEX idx_messages_msg_id ON messages(msg_id);
CREATE INDEX idx_messages_conversation_created ON messages(conversation_id, created_at);
-- v2 新增性能索引
CREATE INDEX idx_messages_conv_created_desc ON messages(conversation_id, created_at DESC);
CREATE INDEX idx_messages_type_created ON messages(type, created_at DESC);
```

### DB-00d~g: Personal Assistant 表（v7 新增）

AionUi 的 Channel 子系统（远程接入：Telegram/Slack/Discord）使用以下 4 张表：

```sql
-- DB-00d: assistant_plugins（渠道插件配置）
CREATE TABLE assistant_plugins (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK(type IN ('telegram','slack','discord')),
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0,
  config TEXT NOT NULL,                -- JSON: 加密的 bot token 等
  status TEXT CHECK(status IN ('created','initializing','ready','starting','running','stopping','stopped','error')),
  last_connected INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- DB-00e: assistant_users（授权用户白名单）
CREATE TABLE assistant_users (
  id TEXT PRIMARY KEY,
  platform_user_id TEXT NOT NULL,
  platform_type TEXT NOT NULL,
  display_name TEXT,
  authorized_at INTEGER NOT NULL,
  last_active INTEGER,
  session_id TEXT,
  UNIQUE(platform_user_id, platform_type)
);

-- DB-00f: assistant_sessions（用户会话）
CREATE TABLE assistant_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  agent_type TEXT NOT NULL CHECK(agent_type IN ('gemini','acp','codex')),
  conversation_id TEXT,
  workspace TEXT,
  created_at INTEGER NOT NULL,
  last_activity INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES assistant_users(id) ON DELETE CASCADE,
  FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE SET NULL
);

-- DB-00g: assistant_pairing_codes（配对请求）
CREATE TABLE assistant_pairing_codes (
  code TEXT PRIMARY KEY,
  platform_user_id TEXT NOT NULL,
  platform_type TEXT NOT NULL,
  display_name TEXT,
  requested_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','expired'))
);
```

### AionUi 迁移历史

| 版本 | 名称                | 内容                                |
| ---- | ------------------- | ----------------------------------- |
| v1   | Initial schema      | 创建 users, conversations, messages |
| v2   | Performance indexes | 新增复合索引                        |
| v3   | (已跳过)            | FTS 已移除                          |
| v4   | (已跳过)            | user_preferences 已移除             |
| v5   | Remove FTS table    | 清理旧 FTS 表                       |
| v6   | jwt_secret          | users 表增加 jwt_secret 列          |
| v7   | Personal Assistant  | 新增 4 张 assistant\_\* 表          |
| v8   | source column       | conversations 表增加 source 列      |

---

## HW Studio 新增表（v9 迁移）

> HW Studio 的表从 **migration v9** 开始，延续 AionUi 的迁移版本号。

### DB-01: devices（基座设备）

**领域模型**：DM-01 BaseDevice
**限界上下文**：BC-01 设备管理

```sql
CREATE TABLE devices (
  id TEXT PRIMARY KEY,                    -- DeviceId (UUID)
  name TEXT NOT NULL,                     -- 用户自定义名称
  model TEXT NOT NULL,                    -- 硬件型号 (ESP32-S3-N16R8)
  status TEXT NOT NULL DEFAULT 'discovered'
    CHECK(status IN ('discovered','online','offline')),
  ip_address TEXT,                        -- WiFi IP
  serial_port TEXT,                       -- 最后已知串口
  firmware_version TEXT,                  -- HW-OS 版本
  connection_type TEXT
    CHECK(connection_type IN ('usb_serial','wifi_http')),
  active_solution_id TEXT REFERENCES solutions(id),
  free_memory INTEGER,                    -- 剩余内存 bytes
  cpu_freq INTEGER,                       -- CPU MHz
  uptime INTEGER,                         -- 运行时长 seconds
  last_seen_at INTEGER,                   -- 最后心跳时间
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX idx_devices_status ON devices(status);
```

---

### DB-02: sensor_modules（传感器模块）

**领域模型**：DM-02 SensorModule
**限界上下文**：BC-01 设备管理

```sql
CREATE TABLE sensor_modules (
  id TEXT PRIMARY KEY,                    -- ModuleId (UUID)
  device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  mac_address TEXT NOT NULL UNIQUE,       -- ESP-NOW MAC
  type TEXT NOT NULL,                     -- 传感器类型 (temperature, humidity, co2, ...)
  name TEXT NOT NULL,                     -- 用户自定义名称
  status TEXT NOT NULL DEFAULT 'discovered'
    CHECK(status IN ('discovered','registered','online','offline')),
  battery INTEGER,                        -- 电池电量 0-100
  last_seen_at INTEGER,                   -- 最后心跳
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX idx_modules_device ON sensor_modules(device_id);
CREATE INDEX idx_modules_status ON sensor_modules(status);
```

---

### DB-03: sensor_data（传感器数据）

**领域模型**：DM-03 SensorData
**限界上下文**：BC-01 设备管理

```sql
CREATE TABLE sensor_data (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id TEXT NOT NULL REFERENCES devices(id),
  module_id TEXT REFERENCES sensor_modules(id),  -- NULL = 基座内置传感器
  readings TEXT NOT NULL,                  -- JSON: {"temperature":25.5,"humidity":60}
  quality TEXT DEFAULT 'normal'
    CHECK(quality IN ('normal','abnormal','expired')),
  timestamp INTEGER NOT NULL               -- 采集时间 (Unix ms)
);

CREATE INDEX idx_sdata_device_time ON sensor_data(device_id, timestamp);
CREATE INDEX idx_sdata_module ON sensor_data(module_id);
CREATE INDEX idx_sdata_timestamp ON sensor_data(timestamp);
```

**数据保留策略**：

- 默认保留 7 天
- 每日凌晨清理过期数据
- 按 `timestamp` 索引支持范围查询

**预估数据量**：

- 采集频率：2 秒/次
- 每条记录：~100 bytes
- 每天：43,200 条 ≈ 4.3 MB
- 7 天：~30 MB

---

### DB-04: solutions（方案）

**领域模型**：DM-06 Solution
**限界上下文**：BC-02 方案自动化

```sql
CREATE TABLE solutions (
  id TEXT PRIMARY KEY,                     -- SolutionId (UUID)
  name TEXT NOT NULL,                      -- 方案名称
  description TEXT,                        -- 用户原始描述
  device_id TEXT NOT NULL REFERENCES devices(id),
  config TEXT NOT NULL,                    -- JSON: config.json 内容
  script TEXT NOT NULL,                    -- Python 源码: user_script.py
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK(status IN ('draft','pushed','running')),
  created_by TEXT DEFAULT 'ai'
    CHECK(created_by IN ('ai','manual')),
  version INTEGER DEFAULT 1,              -- 版本号
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX idx_solutions_device ON solutions(device_id);
CREATE INDEX idx_solutions_status ON solutions(status);
```

---

### DB-05: notification_channels（通知渠道）

**领域模型**：DM-13 NotificationChannel
**限界上下文**：BC-04 通知

```sql
CREATE TABLE notification_channels (
  id TEXT PRIMARY KEY,                     -- ChannelId (UUID)
  type TEXT NOT NULL UNIQUE
    CHECK(type IN ('desktop','telegram','serverchan','bark','email','webhook')),
  name TEXT NOT NULL,                      -- 显示名称
  status TEXT NOT NULL DEFAULT 'not_configured'
    CHECK(status IN ('not_configured','configured','test_passed')),
  credentials TEXT,                        -- JSON: 加密的凭证 (Token/Key)
  enabled INTEGER NOT NULL DEFAULT 0,      -- 0=禁用, 1=启用
  last_test_at INTEGER,                    -- 最后测试时间
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
```

**默认数据**（v9 迁移时插入）：

```sql
INSERT INTO notification_channels (id, type, name, status, enabled, created_at, updated_at) VALUES
  ('{uuid}', 'desktop',    '桌面通知',         'test_passed', 1, {now}, {now}),
  ('{uuid}', 'telegram',   'Telegram',         'not_configured', 0, {now}, {now}),
  ('{uuid}', 'serverchan', '微信(Server酱)',    'not_configured', 0, {now}, {now}),
  ('{uuid}', 'bark',       'Bark(iOS)',        'not_configured', 0, {now}, {now}),
  ('{uuid}', 'email',      '邮件',             'not_configured', 0, {now}, {now}),
  ('{uuid}', 'webhook',    'Webhook',          'not_configured', 0, {now}, {now});
```

---

### DB-06: notification_logs（通知日志）

**限界上下文**：BC-04 通知

```sql
CREATE TABLE notification_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  channel_id TEXT NOT NULL REFERENCES notification_channels(id),
  channel_type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  level TEXT NOT NULL CHECK(level IN ('info','warning','critical')),
  source TEXT,                             -- 来源（传感器名/规则名）
  status TEXT NOT NULL CHECK(status IN ('sent','failed')),
  error_message TEXT,                      -- 失败原因
  latency INTEGER,                         -- 延迟 ms
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_nlog_channel ON notification_logs(channel_id);
CREATE INDEX idx_nlog_created ON notification_logs(created_at);
CREATE INDEX idx_nlog_level ON notification_logs(level);
```

---

### DB-07: smart_devices（智能设备）

**领域模型**：DM-15 SmartDevice
**限界上下文**：BC-05 智能家居

```sql
CREATE TABLE smart_devices (
  id TEXT PRIMARY KEY,                     -- SmartDeviceId (UUID)
  name TEXT NOT NULL,                      -- 用户自定义名称
  protocol TEXT NOT NULL
    CHECK(protocol IN ('miio','mqtt','homeassistant','ssdp')),
  status TEXT NOT NULL DEFAULT 'discovered'
    CHECK(status IN ('discovered','registered','online','offline')),
  address TEXT NOT NULL,                   -- IP 或 MQTT topic
  port INTEGER,                            -- 端口号
  model TEXT,                              -- 设备型号
  token TEXT,                              -- 通信令牌（加密）
  capabilities TEXT,                       -- JSON: 能力列表
  raw_discovery TEXT,                      -- JSON: 原始发现数据
  discovered_at INTEGER NOT NULL,
  last_seen_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX idx_smart_status ON smart_devices(status);
CREATE INDEX idx_smart_protocol ON smart_devices(protocol);
```

---

### DB-08: alert_history（告警历史）

**限界上下文**：BC-02 方案自动化 + BC-04 通知

```sql
CREATE TABLE alert_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id TEXT NOT NULL REFERENCES devices(id),
  rule_id TEXT,                            -- 自动化规则 ID
  condition TEXT NOT NULL,                 -- 触发条件描述
  trigger_value REAL,                      -- 触发时的实际值
  actions TEXT NOT NULL,                   -- JSON: 执行的动作列表
  results TEXT,                            -- JSON: 执行结果
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_alert_device ON alert_history(device_id);
CREATE INDEX idx_alert_created ON alert_history(created_at);
```

---

## 数据库管理

### 迁移策略（延续 AionUi 模式）

HW Studio 的迁移从 v9 开始，复用 AionUi 的 `IMigration` 接口和 `runMigrations()` 框架：

```typescript
// src/process/database/migrations.ts（在 AionUi 的 ALL_MIGRATIONS 数组末尾追加）

/**
 * Migration v8 -> v9: HW Studio tables
 * 创建硬件开发助手所有新增表
 */
const migration_v9: IMigration = {
  version: 9,
  name: 'Add HW Studio tables',
  up: (db) => {
    // DB-01 ~ DB-08 建表 + 索引
    createDevicesTable(db);
    createSensorModulesTable(db);
    createSensorDataTable(db);
    createSolutionsTable(db);
    createNotificationChannelsTable(db);
    createNotificationLogsTable(db);
    createSmartDevicesTable(db);
    createAlertHistoryTable(db);
    insertDefaultNotifyChannels(db);
  },
  down: (db) => {
    // 按依赖反序删除
    db.exec(`
      DROP TABLE IF EXISTS alert_history;
      DROP TABLE IF EXISTS smart_devices;
      DROP TABLE IF EXISTS notification_logs;
      DROP TABLE IF EXISTS notification_channels;
      DROP TABLE IF EXISTS solutions;
      DROP TABLE IF EXISTS sensor_data;
      DROP TABLE IF EXISTS sensor_modules;
      DROP TABLE IF EXISTS devices;
    `);
  },
};

// schema.ts 中更新
export const CURRENT_DB_VERSION = 9; // 从 8 改为 9
```

### 数据清理策略

| 表                | 清理规则   | 频率 |
| ----------------- | ---------- | ---- |
| sensor_data       | 保留 7 天  | 每日 |
| notification_logs | 保留 30 天 | 每周 |
| alert_history     | 保留 90 天 | 每月 |
| messages          | 不自动清理 | 手动 |

### 凭证加密

通知渠道的 credentials 字段使用 AES-256-GCM 加密：

- 密钥：Electron 的 `safeStorage.encryptString()` 或自生成密钥存于系统 keychain
- 渲染进程不直接接触明文凭证
- 与 AionUi 的 `assistant_plugins.config` 字段加密方式保持一致

---

## ER 关系图

```
AionUi 已有表（不修改）
═══════════════════════════════════════════════
users (1) ──────── (N) conversations ──── (N) messages
                        │
                        └── (N) assistant_sessions
                                    │
assistant_plugins                   │
assistant_users (1) ────────────────┘
assistant_pairing_codes


HW Studio 新增表
═══════════════════════════════════════════════
devices (1) ──────── (N) sensor_modules
   │                        │
   │ (1)                    │ (1)
   │                        │
   ├── (N) solutions        ├── (N) sensor_data
   │                        │
   ├── (N) alert_history
   │
   └── active_solution_id ──→ solutions

notification_channels (1) ── (N) notification_logs

smart_devices (独立表，通过 config.json 关联到 solutions)
```

## 查询模式

| 查询               | 频率     | 索引支持              |
| ------------------ | -------- | --------------------- |
| 获取设备实时数据   | 2 秒/次  | idx_sdata_device_time |
| 获取历史图表数据   | 按需     | idx_sdata_device_time |
| 获取设备传感器列表 | 页面加载 | idx_modules_device    |
| 获取通知日志       | 按需     | idx_nlog_created      |
| 获取告警历史       | 按需     | idx_alert_created     |
| 获取方案列表       | 页面加载 | idx_solutions_device  |
