# PSM-02: React 组件设计

> 层级：PSM（平台相关模型）
> 技术：React 19 + Arco Design（基于 AionUi v1.7.9 二开）
> 追溯：RC → EA（Electron 架构）→ AS（应用服务）→ UC（用例）
> 基线：AionUi 路由、布局、对话系统全部复用

## AionUi 实际页面架构

### 路由定义（`src/renderer/router.tsx` 实际代码）

```typescript
// AionUi 已有路由
<HashRouter>
  <Routes>
    <Route path='/login' element={<LoginPage />} />
    <Route element={<ProtectedLayout layout={layout} />}>
      <Route index element={<Navigate to='/guid' />} />
      <Route path='/guid' element={<Guid />} />
      <Route path='/conversation/:id' element={<Conversation />} />
      <Route path='/settings/gemini' element={<GeminiSettings />} />
      <Route path='/settings/model' element={<ModeSettings />} />
      <Route path='/settings/agent' element={<AgentSettings />} />
      <Route path='/settings/display' element={<DisplaySettings />} />
      <Route path='/settings/webui' element={<WebuiSettings />} />
      <Route path='/settings/system' element={<SystemSettings />} />
      <Route path='/settings/about' element={<About />} />
      <Route path='/settings/tools' element={<ToolsSettings />} />
      <Route path='/test/components' element={<ComponentsShowcase />} />

      {/* HW Studio 新增路由 */}
      <Route path='/device' element={<DevicePanel />} />
      <Route path='/dashboard' element={<Dashboard />} />
      <Route path='/smarthome' element={<SmartHome />} />
      <Route path='/notify-settings' element={<NotifySettings />} />
      <Route path='/editor' element={<ScriptEditor />} />
    </Route>
  </Routes>
</HashRouter>
```

### 布局结构（`src/renderer/layout.tsx` 实际代码）

```
Layout（Arco Design Layout）
├── Titlebar                    ← 自定义标题栏（frameless window）
│   ├── Logo + "AionUi"        ← 改为 "HW Studio"
│   ├── SiderToggle             ← 侧边栏展开/收起
│   └── WindowControls          ← 最小化/最大化/关闭
│
├── ArcoLayout.Sider            ← 可折叠侧边栏 (250px / 64px / 0 mobile)
│   ├── SiderHeader (Logo)      ← 复用
│   └── SiderContent            ← 对话列表 + HW Studio 导航
│       ├── ConversationList    ← 复用 AionUi（ChatSider）
│       └── HwNavigationMenu   ← 新增（设备/仪表盘/智能家居/通知）
│
├── ArcoLayout.Content          ← 主内容区（路由 Outlet）
│   ├── (各页面组件)
│   ├── UpdateModal             ← 复用 AionUi
│   └── PwaPullToRefresh        ← 复用 AionUi
│
└── (全局 Modal/Toast)
    ├── RC-07 DeviceInitDialog
    ├── RC-08 WifiSetupDialog
    ├── RC-09 FirmwareFlashDialog
    └── RC-10 DeviceNotification
```

### AionUi 已有页面（`src/renderer/pages/`）

```
pages/
├── conversation/               # 对话页（复杂子目录结构）
│   ├── index.tsx               # 入口，路由到 ChatLayout
│   ├── ChatLayout.tsx          # 对话主布局
│   ├── ChatSider.tsx           # 对话列表侧边栏
│   ├── ConversationTabs.tsx    # 多标签对话
│   ├── hooks.ts                # 对话相关 hooks
│   │
│   ├── acp/                    # ACP 对话组件
│   ├── codex/                  # Codex 对话组件
│   ├── gemini/                 # Gemini 对话组件
│   │
│   ├── components/             # 对话通用组件
│   │   ├── MessageList.tsx
│   │   ├── SendBox.tsx
│   │   ├── ConfirmationPanel.tsx
│   │   └── ...
│   │
│   ├── context/                # 对话上下文
│   ├── preview/                # 预览面板
│   └── workspace/              # 工作区面板
│
├── guid/                       # 引导/首页
├── login/                      # 登录页
├── settings/                   # 设置页（7 个子页面）
│   ├── GeminiSettings.tsx
│   ├── ModeSettings.tsx
│   ├── AgentSettings.tsx
│   ├── DisplaySettings.tsx
│   ├── WebuiSettings.tsx
│   ├── SystemSettings.tsx
│   ├── About.tsx
│   └── ToolsSettings.tsx
└── test/                       # 测试/展示
    └── ComponentsShowcase.tsx
```

### AionUi 已有组件（`src/renderer/components/`）

```
components/
├── base/                       # 基础组件
├── Titlebar/                   # 标题栏
├── WindowControls/             # 窗口控制按钮
├── UpdateModal/                # 更新对话框
├── SettingsModal/              # 设置对话框
├── Markdown.tsx                # Markdown 渲染
├── sendbox.tsx                 # 发送框
├── EmojiPicker/                # 表情选择
├── FilePreview.tsx             # 文件预览
├── DirectorySelectionModal.tsx # 目录选择
└── ...
```

### AionUi 已有 Context 和 Hooks

```
context/
├── AuthContext.tsx              # 认证状态（login/checking/authenticated）
├── ConversationContext.tsx      # 全局对话管理
├── LayoutContext.tsx            # 布局状态（isMobile, siderCollapsed）
└── ThemeContext.tsx             # 主题（light/dark）

hooks/（30+ hooks）
├── useAutoScroll.ts            # 自动滚动
├── useMultiAgentDetection.ts   # 多 Agent 检测
├── useDirectorySelection.ts    # 目录选择
├── useConversation.ts          # 对话操作
└── ...
```

---

## 组件架构总览

```
App.tsx (根组件，复用 AionUi)
├── Layout (复用 AionUi layout.tsx)
│   ├── Titlebar              ← 复用（改 branding）
│   ├── Sider
│   │   ├── ChatSider          ← 复用 AionUi
│   │   └── HwNavigationMenu   ← 新增（硬件功能导航）
│   │
│   └── MainContent (路由 Outlet)
│       ├── /guid               ← 复用 AionUi
│       ├── /conversation/:id   ← 复用 AionUi + RC-01 硬件扩展
│       ├── /device             ← RC-02 新增
│       ├── /dashboard          ← RC-03 新增
│       ├── /smarthome          ← RC-04 新增
│       ├── /notify-settings    ← RC-05 新增
│       ├── /editor             ← RC-06 新增
│       └── /settings/*         ← 复用 AionUi
│
├── RC-07 DeviceInitDialog     ← 新增（模态框）
├── RC-08 WifiSetupDialog      ← 新增（模态框）
├── RC-09 FirmwareFlashDialog  ← 新增（模态框）
└── RC-10 DeviceNotification   ← 新增（Toast 通知）
```

## 页面组件

### RC-01: ChatPage（AI 对话页 — 复用 + 扩展）

**追溯**：AS-03 SolutionAppService → UC-03 创建方案
**基础**：复用 AionUi `pages/conversation/` 整个子目录
**新增**：硬件上下文注入、设备事件消息

| 项           | 描述                                    |
| ------------ | --------------------------------------- |
| **路由**     | `/conversation/:id`（AionUi 原有）      |
| **关联 IPC** | conversation:_, acp:_, hw.device.status |
| **状态**     | ConversationContext (复用 AionUi)       |

**AionUi 复用部分**：

- 对话列表侧边栏（ChatSider）
- 多标签对话（ConversationTabs）
- ACP/Gemini/Codex 对话组件
- MCP 工具调用展示
- 权限请求确认弹窗
- 预览面板（preview/）
- 工作区面板（workspace/）

**HW Studio 扩展**：
| 扩展点 | 说明 |
|--------|------|
| 硬件状态栏 | 对话页顶部显示当前设备状态（在线/离线/IP） |
| 设备事件消息 | 设备发现、配网成功等事件显示为系统消息 |
| 快捷操作 | "推送到设备" 按钮集成到 SendBox 旁 |
| 预设 Prompt | "帮我做一个温度计" 等硬件场景快捷入口 |

**子组件**：

```
conversation/（复用 AionUi + 扩展）
├── ChatLayout.tsx              ← 复用
├── ChatSider.tsx               ← 复用
├── ConversationTabs.tsx        ← 复用
├── acp/AcpChat.tsx             ← 复用
│   ├── MessageList             ← 复用
│   ├── DeviceEventMessage      ← 新增（设备事件消息类型）
│   └── SolutionPreview         ← 新增（方案预览卡片）
├── components/SendBox          ← 复用
│   └── PushButton              ← 新增（推送快捷按钮）
├── DeviceStatusBar.tsx         ← 新增（设备状态指示）
└── HardwarePrompts.tsx         ← 新增（硬件场景快捷入口）
```

---

### RC-02: DevicePanelPage（设备管理面板）

**追溯**：AS-04 DeviceMonitorAppService → UC-04 查看设备状态
**全新**
**路径**：`src/renderer/pages/device/DevicePanel.tsx`

| 项           | 描述                                             |
| ------------ | ------------------------------------------------ |
| **路由**     | `/device`                                        |
| **关联 IPC** | hw.device.status, hw.device.list, hw.sensor.data |
| **状态**     | DeviceContext (新增)                             |

**子组件**：

```
DevicePanelPage
├── DeviceSelector           ← 多设备切换下拉
├── DeviceInfoCard           ← 设备基本信息
│   ├── 设备名称、型号
│   ├── 在线状态指示灯
│   ├── IP 地址
│   ├── 固件版本
│   ├── 内存使用率
│   └── 运行时长
├── SensorModuleList         ← 传感器模块列表
│   └── SensorModuleCard     ← 单个模块卡片
├── ActiveSolutionCard       ← 当前运行方案
└── QuickActions             ← 快捷操作（重启/更新/REPL）
```

---

### RC-03: DashboardPage（传感器数据仪表盘）

**追溯**：AS-04 DeviceMonitorAppService → UC-04 查看数据
**全新**
**路径**：`src/renderer/pages/dashboard/Dashboard.tsx`

| 项           | 描述                                   |
| ------------ | -------------------------------------- |
| **路由**     | `/dashboard`                           |
| **关联 IPC** | hw.sensor.subscribe, hw.sensor.history |
| **图表库**   | ECharts (推荐) 或 Chart.js             |
| **刷新**     | IPC Emitter 实时推送                   |

**子组件**：

```
DashboardPage
├── TimeRangeSelector        ← 时间范围选择（1h/6h/24h/7d）
├── SensorChartGrid          ← 图表网格布局
│   └── SensorChart          ← 单个传感器折线图
├── DataSummary              ← 数据摘要
└── ExportButton             ← 导出 CSV
```

---

### RC-04: SmartHomePage（智能家居面板）

**追溯**：AS-06 SmartHomeAppService → UC-06 管理智能设备
**全新**
**路径**：`src/renderer/pages/smarthome/SmartHome.tsx`

| 项           | 描述                                                       |
| ------------ | ---------------------------------------------------------- |
| **路由**     | `/smarthome`                                               |
| **关联 IPC** | hw.smarthome.scan, hw.smarthome.list, hw.smarthome.control |

**子组件**：

```
SmartHomePage
├── ScanButton               ← "刷新扫描" 按钮
├── SmartDeviceGrid          ← 设备网格
│   └── SmartDeviceCard      ← 单个设备卡片
├── RegisteredDeviceList     ← 已注册设备列表
└── EmptyState               ← 无设备时的引导
```

---

### RC-05: NotifySettingsPage（通知设置页）

**追溯**：AS-05 NotifyConfigAppService → UC-05 配置通知渠道
**全新**
**路径**：`src/renderer/pages/notify/NotifySettings.tsx`

| 项           | 描述                                                |
| ------------ | --------------------------------------------------- |
| **路由**     | `/notify-settings`                                  |
| **关联 IPC** | hw.notify.list, hw.notify.configure, hw.notify.test |

**子组件**：

```
NotifySettingsPage
├── NotifyChannelList         ← 渠道列表
│   └── NotifyChannelCard     ← 单个渠道卡片
├── DesktopNotifyCard         ← 桌面通知（默认开启）
├── TelegramConfigPanel       ← Telegram 配置面板
├── ServerchanConfigPanel     ← Server酱配置
├── BarkConfigPanel           ← Bark 配置
└── NotifyTestResult          ← 测试结果展示
```

---

### RC-06: ScriptEditorPage（脚本编辑器）

**追溯**：AS-07 ScriptEditAppService → UC-07 编辑脚本
**全新**
**路径**：`src/renderer/pages/editor/ScriptEditor.tsx`

| 项           | 描述                                     |
| ------------ | ---------------------------------------- |
| **路由**     | `/editor`                                |
| **编辑器**   | Monaco Editor (VS Code 同款)             |
| **关联 IPC** | hw.solution.get-script, hw.solution.push |

**子组件**：

```
ScriptEditorPage
├── EditorToolbar             ← 工具栏
├── MonacoEditor              ← 代码编辑器（Python + hwos API 补全）
├── ApiDocPanel               ← hwos API 参考面板
└── ConsoleOutput             ← 推送日志/设备输出
```

---

## 对话框组件

### RC-07: DeviceInitDialog（设备初始化引导）

**追溯**：AS-02 DeviceInitAppService → UC-02
**触发**：USB 设备检测到新 ESP32

```
DeviceInitDialog (Modal)
├── 步骤指示器 (Step 1/3)
├── Step 1: 设备确认（型号、串口号）
├── Step 2: 固件烧录（进度条）
└── Step 3: 完成（"开始配网" → AI 对话）
```

### RC-08: WifiSetupDialog（WiFi 配网 fallback）

```
WifiSetupDialog (Modal)
├── WiFi 名称/密码输入
├── 连接进度
└── 成功/失败结果
```

### RC-09: FirmwareFlashDialog（固件烧录进度）

```
FirmwareFlashDialog (Modal)
├── 版本信息（当前 → 目标）
├── 进度条 (0-100%)
├── 日志输出
└── 完成/失败状态
```

### RC-10: DeviceNotification（设备事件 Toast）

```
DeviceNotification (Toast/Notification)
├── 图标（插入/在线/离线/告警）
├── 标题 + 描述
├── 操作按钮（"初始化" / "查看详情"）
└── 自动消失（5秒）
```

---

## 状态管理

### Context 设计

| Context               | 职责                                    | 新增/复用 | 位置                |
| --------------------- | --------------------------------------- | --------- | ------------------- |
| AuthContext           | 认证状态 (login/checking/authenticated) | 复用      | `renderer/context/` |
| ConversationContext   | 全局对话管理                            | 复用      | `renderer/context/` |
| LayoutContext         | 布局状态 (isMobile, collapsed)          | 复用      | `renderer/context/` |
| ThemeContext          | 主题 (light/dark)                       | 复用      | `renderer/context/` |
| **DeviceContext**     | 设备列表、当前设备、传感器模块          | **新增**  | `renderer/context/` |
| **SensorDataContext** | 实时传感器数据流                        | **新增**  | `renderer/context/` |
| **SmartHomeContext**  | 智能设备列表和状态                      | **新增**  | `renderer/context/` |
| **NotifyContext**     | 通知渠道列表和状态                      | **新增**  | `renderer/context/` |

### DeviceContext（新增）

```typescript
interface DeviceContextValue {
  devices: BaseDevice[]; // 所有设备
  activeDevice: BaseDevice | null; // 当前选中设备
  sensorModules: SensorModule[]; // 当前设备的传感器模块
  isConnected: boolean; // 设备在线

  switchDevice(deviceId: string): void;
  refreshDevice(): void;
}
```

### SensorDataContext（新增）

```typescript
interface SensorDataContextValue {
  latestData: Map<string, SensorData>; // 最新数据快照
  isStreaming: boolean; // 是否在流式接收

  subscribe(deviceId: string): void;
  unsubscribe(): void;
  getHistory(range: TimeRange): Promise<SensorData[]>;
}
```

---

## 自定义 Hooks

| Hook                   | 职责             | 新增/复用 | 备注                          |
| ---------------------- | ---------------- | --------- | ----------------------------- |
| useAutoScroll          | 自动滚动         | 复用      | `renderer/hooks/`             |
| useMultiAgentDetection | 多 Agent 检测    | 复用      | `renderer/hooks/`             |
| useDirectorySelection  | 目录选择         | 复用      | `renderer/hooks/`             |
| useConversation        | 对话操作         | 复用      | `pages/conversation/hooks.ts` |
| **useDevice**          | 设备状态 + 操作  | **新增**  | `renderer/hooks/`             |
| **useSensorData**      | 传感器实时数据   | **新增**  | `renderer/hooks/`             |
| **useSmartDevices**    | 智能设备列表     | **新增**  | `renderer/hooks/`             |
| **useNotifyChannels**  | 通知渠道状态     | **新增**  | `renderer/hooks/`             |
| **useDeviceDetection** | USB 设备检测事件 | **新增**  | `renderer/hooks/`             |

---

## HW Studio 新增文件结构

```
src/renderer/
├── pages/
│   ├── conversation/          ← 复用 AionUi（在 acp/ 下扩展硬件消息类型）
│   ├── guid/                  ← 复用 AionUi
│   ├── login/                 ← 复用 AionUi
│   ├── settings/              ← 复用 AionUi
│   ├── test/                  ← 复用 AionUi
│   │
│   ├── device/                ← 新增
│   │   ├── index.tsx
│   │   ├── DevicePanel.tsx    # RC-02
│   │   ├── DeviceInfoCard.tsx
│   │   ├── SensorModuleCard.tsx
│   │   └── ActiveSolutionCard.tsx
│   │
│   ├── dashboard/             ← 新增
│   │   ├── index.tsx
│   │   ├── Dashboard.tsx      # RC-03
│   │   ├── SensorChart.tsx
│   │   └── DataSummary.tsx
│   │
│   ├── smarthome/             ← 新增
│   │   ├── index.tsx
│   │   ├── SmartHome.tsx      # RC-04
│   │   └── SmartDeviceCard.tsx
│   │
│   ├── notify/                ← 新增
│   │   ├── index.tsx
│   │   ├── NotifySettings.tsx # RC-05
│   │   └── NotifyChannelCard.tsx
│   │
│   └── editor/                ← 新增
│       ├── index.tsx
│       └── ScriptEditor.tsx   # RC-06
│
├── components/
│   ├── (AionUi 已有组件)      ← 不修改
│   │
│   ├── DeviceStatusBar.tsx    ← 新增（全局设备状态）
│   ├── DeviceInitDialog.tsx   ← 新增 (RC-07)
│   ├── WifiSetupDialog.tsx    ← 新增 (RC-08)
│   ├── FirmwareFlashDialog.tsx← 新增 (RC-09)
│   ├── DeviceNotification.tsx ← 新增 (RC-10)
│   └── HwNavigationMenu.tsx   ← 新增（侧边栏导航）
│
├── context/
│   ├── (AionUi 已有 Context)  ← 不修改
│   ├── DeviceContext.tsx       ← 新增
│   ├── SensorDataContext.tsx   ← 新增
│   ├── SmartHomeContext.tsx    ← 新增
│   └── NotifyContext.tsx       ← 新增
│
└── hooks/
    ├── (AionUi 已有 hooks)     ← 不修改
    ├── useDevice.ts            ← 新增
    ├── useSensorData.ts        ← 新增
    ├── useSmartDevices.ts      ← 新增
    ├── useNotifyChannels.ts    ← 新增
    └── useDeviceDetection.ts   ← 新增
```

## 组件复用统计

| 类型     | 复用 AionUi                                           | HW Studio 新增                                   | 合计 |
| -------- | ----------------------------------------------------- | ------------------------------------------------ | ---- |
| 页面组件 | 5 (conversation, guid, login, settings, test)         | 5 (device, dashboard, smarthome, notify, editor) | 10   |
| 对话框   | 若干 (UpdateModal, SettingsModal, DirectorySelection) | 4 (RC-07~10)                                     | ~7   |
| 子组件   | ~20 (Titlebar, Markdown, SendBox, ...)                | ~15                                              | ~35  |
| Context  | 4 (Auth, Conversation, Layout, Theme)                 | 4 (Device, Sensor, SmartHome, Notify)            | 8    |
| Hooks    | ~30                                                   | 5                                                | ~35  |
