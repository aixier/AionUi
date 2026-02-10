# HW Studio MDA 建模

> 基于 MDA（Model-Driven Architecture）+ DDD（Domain-Driven Design）的系统建模。
> 每个需求从业务到代码全程可追溯。

## MDA 四层模型

```
CIM（计算无关模型）    业务视角：用户要什么？
  │  追溯：UC → US → BP
  ▼
PIM（平台无关模型）    领域视角：系统是什么？
  │  追溯：DM → BC → DS → DE
  ▼
PSM（平台相关模型）    技术视角：怎么实现？
  │  追溯：EA → RC → NS → DB → IPC
  ▼
CODE（代码规格）       实现视角：每个文件做什么？
     追溯：MS → FM → TS
```

## 需求编号规则

| 层级 | 前缀 | 含义          | 示例                            |
| ---- | ---- | ------------- | ------------------------------- |
| CIM  | UC   | 用例          | UC-01 首次设备初始化            |
| CIM  | US   | 用户故事      | US-01 作为新用户我想一键安装    |
| CIM  | BP   | 业务流程      | BP-01 设备配网流程              |
| PIM  | DM   | 领域模型实体  | DM-01 Device 设备聚合根         |
| PIM  | BC   | 限界上下文    | BC-01 设备管理上下文            |
| PIM  | DS   | 领域服务      | DS-01 DeviceProvisioningService |
| PIM  | DE   | 领域事件      | DE-01 DeviceConnected           |
| PSM  | EA   | Electron 架构 | EA-01 主进程服务注册            |
| PSM  | RC   | React 组件    | RC-01 DevicePanel 页面          |
| PSM  | NS   | Node 服务     | NS-01 SerialBridge 实现         |
| PSM  | DB   | 数据库        | DB-01 devices 表                |
| PSM  | IPC  | 进程通信      | IPC-01 device:detect 通道       |
| CODE | MS   | 模块规格      | MS-01 serial-bridge.ts          |
| CODE | FM   | 文件映射      | FM-01 文件→需求追溯表           |
| CODE | TS   | 测试规格      | TS-01 串口检测测试              |

## 文件清单

```
Modeling/
├── README.md                          # 本文件
│
├── CIM/                               # 计算无关模型（业务层）
│   ├── 01-business-context.md         # 业务上下文图
│   ├── 02-use-cases.md                # 用例模型（UC-01 ~ UC-12）
│   ├── 03-user-stories.md             # 用户故事（US-01 ~ US-20）
│   ├── 04-business-processes.md       # 业务流程（BP-01 ~ BP-06）
│   └── 05-ubiquitous-language.md      # 统一语言/领域术语
│
├── PIM/                               # 平台无关模型（设计层）
│   ├── 01-domain-model.md             # 领域模型（DM-01 ~ DM-15）
│   ├── 02-bounded-contexts.md         # 限界上下文（BC-01 ~ BC-05）
│   ├── 03-domain-services.md          # 领域服务（DS-01 ~ DS-10）
│   ├── 04-domain-events.md            # 领域事件（DE-01 ~ DE-15）
│   └── 05-application-services.md     # 应用服务层
│
├── PSM/                               # 平台相关模型（技术层）
│   ├── 01-electron-architecture.md    # Electron 进程架构（EA-01 ~ EA-06）
│   ├── 02-react-components.md         # React 组件设计（RC-01 ~ RC-12）
│   ├── 03-node-services.md            # Node.js 服务设计（NS-01 ~ NS-08）
│   ├── 04-database-schema.md          # SQLite 数据库设计（DB-01 ~ DB-08）
│   └── 05-ipc-protocol.md             # IPC 通信协议（IPC-01 ~ IPC-15）
│
└── CODE/                              # 代码级规格
    ├── 01-module-specs.md             # 模块接口规格（MS-01 ~ MS-10）
    ├── 02-traceability-matrix.md      # 全局追溯矩阵（CIM→PIM→PSM→CODE）
    └── 03-test-specs.md               # 测试规格（TS-01 ~ TS-10）
```

## 追溯示例

以「快递柜温控」场景为例：

```
UC-03 创建自动化方案
  └→ US-07 作为用户我想说一句话就配置好温度报警
      └→ BP-03 自动化创建流程
          └→ DM-03 AutomationRule（聚合根）
              └→ BC-02 自动化上下文
                  └→ DS-04 AutomationService.create()
                      └→ DE-05 AutomationRuleCreated
                          └→ EA-02 主进程：脚本生成+推送
                              └→ RC-01 Chat.tsx（对话触发）
                                  └→ NS-04 mcp-embedded.ts（MCP调用）
                                      └→ MS-04 mcp-embedded 模块规格
                                          └→ TS-04 自动化创建测试
```
