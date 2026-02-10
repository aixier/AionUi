# CIM-04: 业务流程模型

> 层级：CIM（计算无关模型）
> 追溯：BP → UC（用例）→ DS（领域服务）

## BP-01: 应用安装流程

**关联**：UC-01 | US-01, US-02

```
用户下载安装包
  │
  ▼
双击安装
  │
  ├─ 检测操作系统
  ├─ 解压 Electron 应用
  ├─ 安装 USB 驱动（静默）
  │   ├─ Windows: CP210x + CH340 驱动
  │   ├─ macOS: 系统自带，跳过
  │   └─ Linux: 系统自带，跳过
  ├─ 部署捆绑工具（esptool、固件、MCP Server）
  └─ 创建桌面快捷方式
  │
  ▼
首次启动
  │
  ├─ 初始化 SQLite 数据库
  ├─ 检测 Claude Code CLI（ACP 协议）
  │   ├─ 已安装 → 绑定 ACP 通道
  │   └─ 未安装 → 提示安装或使用内置 AI
  ├─ 启动内嵌 MCP Server
  └─ 显示 AI 对话主界面
  │
  ▼
就绪（用户可以开始对话）
```

## BP-02: 设备配网流程

**关联**：UC-02 | US-03, US-04 | ADR-009

```
用户插入 USB 线
  │
  ▼
HW Studio 检测到新设备
  │
  ├─ serialport 扫描 → VID/PID 匹配 ESP32
  ├─ 弹出通知："检测到新设备"
  │
  ▼
用户点击"初始化"
  │
  ├─ 检查设备是否已有 HW-OS
  │   ├─ 无 → 调用 esptool 烧录固件
  │   └─ 有 → 跳过烧录
  │
  ▼
AI 对话引导配网
  │
  ├─ AI："你的 WiFi 名称和密码是？"
  ├─ 用户输入 WiFi 信息
  ├─ MCP Server 通过串口写入 WiFi 凭证
  │
  ▼
设备连接 WiFi
  │
  ├─ 成功 → 显示 IP 地址，提示可拔线
  ├─ 失败 → 重试 → 或启动 AP 热点兜底
  │
  ▼
拔线，设备 WiFi 独立运行
  后续通信切换到 WiFi HTTP
```

## BP-03: 智能设备方案创建流程

**关联**：UC-03 | US-05, US-06, US-07

```
用户描述需求（自然语言）
  │
  ▼
AI 意图解析
  │
  ├─ 识别：感知需求（传感器类型）
  ├─ 识别：触发条件（阈值、时间）
  ├─ 识别：动作（通知、控制）
  │
  ▼
AI 确认硬件和服务
  │
  ├─ 传感器：已有？需要购买？
  ├─ 通知渠道：已配置？→ 未配置则引导配置（应用内）
  ├─ 智能设备：已发现？→ 展示局域网设备列表
  │
  ▼
AI 生成方案
  │
  ├─ config.json（硬件声明 + 集成配置）
  ├─ user_script.py（行为逻辑）
  │
  ▼
MCP Server 推送到设备
  │
  ├─ WiFi HTTP POST /api/config
  ├─ WiFi HTTP POST /api/script
  │
  ▼
设备开始工作
  │
  ├─ 角色表情显示
  ├─ 传感器数据采集
  ├─ 自动化规则生效
```

## BP-04: 通知配置流程

**关联**：UC-05 | US-10, US-11 | ADR-011

```
用户进入通知设置页
  │
  ▼
显示通知渠道列表
  │
  ├─ 桌面通知：默认开启 ✓
  ├─ Telegram：未配置
  ├─ 微信（Server酱）：未配置
  ├─ Bark（iOS）：未配置
  │
  ▼
用户选择配置某渠道（以 Telegram 为例）
  │
  ├─ 应用内显示 Bot 二维码
  ├─ 用户用 Telegram 扫码
  ├─ 绑定完成，Token 保存到本地
  │
  ▼
一键测试通知
  │
  ├─ 发送测试消息
  ├─ 用户确认收到 → 保存配置
  │
  ▼
通知渠道就绪
  （脚本可调用 hwos.notify.telegram()）
```

## BP-05: 局域网智能设备发现流程

**关联**：UC-06 | US-12, US-13 | ADR-011

```
HW Studio 启动（或手动刷新）
  │
  ▼
局域网多协议扫描
  │
  ├─ mDNS → 发现 HomeAssistant/ESPHome
  ├─ miio → 发现米家/Aqara 设备
  ├─ MQTT → 发现 MQTT Broker + 设备
  ├─ SSDP → 发现 UPnP 设备
  │
  ▼
智能家居面板展示结果
  │
  ├─ 设备名称、类型、在线状态
  ├─ 用户确认/重命名设备
  │
  ▼
设备注册到 config.json
  │
  ├─ integrations.smarthome.mijia: [...]
  ├─ integrations.smarthome.mqtt: {...}
  │
  ▼
AI 对话可引用已注册设备
  "检测到你家有米家窗帘-阳台，要用它吗？"
```

## BP-06: 告警通知触发流程

**关联**：UC-08 | US-15

```
传感器模块广播数据
  │
  ▼
基座设备 ESP-NOW 接收
  │
  ▼
用户脚本判断触发条件
  │
  ├─ if temp > 35:
  │
  ▼
执行动作
  │
  ├─ hwos.notify.desktop("温度超标")      → HW Studio 桌面弹窗
  ├─ hwos.notify.telegram("⚠️ 38.5°C")    → Telegram 推送
  ├─ hwos.outputs.smarthome("curtain", "close") → 米家窗帘关闭
  ├─ hwos.face.set("alert")              → 设备角色变警告表情
  │
  ▼
用户收到通知
  （手机 Telegram / 电脑桌面弹窗 / 设备屏幕）
```
