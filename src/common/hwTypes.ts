/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - IPC Type Definitions
 * @mda CIM: UC-01~UC-12 -> PIM: DS-01~DS-10 -> PSM: IPC-01~IPC-26 -> CODE: hwTypes.ts
 *
 * HW Studio IPC 通道的 Request/Response/Event 类型定义。
 * 所有类型均从 PSM-05 IPC 通信协议文档中提取。
 */

// ==================== 枚举/联合类型 ====================

/** 通知渠道类型 */
export type ChannelType = 'DESKTOP' | 'TELEGRAM' | 'SERVERCHAN' | 'BARK' | 'EMAIL' | 'WEBHOOK';

/** 智能家居协议类型 */
export type SmartProtocol = 'MIIO' | 'MQTT' | 'HOME_ASSISTANT' | 'SSDP';

// ==================== IPC-01: hw.device.detect ====================

/** 设备检测响应（IPC-01） */
export interface DetectResponse {
  devices: {
    port: string; // COM3
    vendorId: string; // 303A
    productId: string; // 1001
    chipModel: string; // ESP32-S3
    hasFirmware: boolean;
    firmwareVersion?: string;
  }[];
}

// ==================== IPC-02: hw.device.provision ====================

/** 设备配网请求（IPC-02） */
export interface ProvisionRequest {
  port: string; // 串口路径
  ssid: string; // WiFi 名称
  password: string; // WiFi 密码
}

/** 设备配网响应（IPC-02） */
export interface ProvisionResponse {
  success: boolean;
  deviceId: string; // 分配的设备 ID
  ipAddress?: string; // 设备 IP
  error?: string;
  /** WiFi 连接失败时的可能原因列表，供前端展示 */
  reasons?: string[];
}

// ==================== IPC-03: hw.device.list ====================

/** 设备列表响应（IPC-03） */
export interface DeviceListResponse {
  devices: {
    id: string;
    name: string;
    model: string;
    status: 'online' | 'offline' | 'discovered';
    ipAddress?: string;
    serialPort?: string;
    firmwareVersion: string;
    activeSolution?: {
      id: string;
      name: string;
    };
  }[];
}

// ==================== IPC-04: hw.device.status ====================

/** 设备状态请求（IPC-04） */
export interface StatusRequest {
  deviceId: string;
}

/** 设备状态响应（IPC-04） */
export interface StatusResponse {
  deviceId: string;
  status: 'online' | 'offline';
  ipAddress: string;
  firmwareVersion: string;
  freeMemory: number;
  cpuFreq: number;
  uptime: number;
  chipTemp: number;
  activeSolution?: {
    id: string;
    name: string;
  };
  sensorModules: {
    id: string;
    name: string;
    type: string;
    status: string;
    battery: number;
    lastReading: Record<string, number>;
  }[];
}

// ==================== IPC-05: hw.device.event ====================

/** 设备事件推送（IPC-05，扩展支持设备注册/移除/配网进度事件） */
export interface DeviceEvent {
  type: 'discovered' | 'online' | 'offline' | 'disconnected' | 'module_found' | 'registered' | 'removed' | 'provision_progress';
  deviceId?: string;
  port?: string;
  data: Record<string, any>;
  timestamp: number;
}

// ==================== IPC-06: hw.firmware.flash ====================

/** 固件烧录请求（IPC-06） */
export interface FlashRequest {
  port: string;
  firmwareId: string; // 固件版本标识
  eraseFlash?: boolean;
}

/** 固件烧录响应（IPC-06） */
export interface FlashResponse {
  success: boolean;
  version: string;
  error?: string;
}

// ==================== IPC-07: hw.firmware.progress ====================

/** 烧录进度推送（IPC-07） */
export interface FlashProgress {
  stage: 'connecting' | 'erasing' | 'writing' | 'verifying' | 'done' | 'error';
  percent: number;
  message: string;
}

// ==================== IPC-08: hw.sensor.subscribe ====================

/** 传感器订阅请求（IPC-08） */
export interface SubscribeRequest {
  deviceId: string;
  interval?: number; // 轮询间隔 ms，默认 2000
}

/** 传感器订阅响应（IPC-08） */
export interface SubscribeResponse {
  subscriptionId: string; // 用于取消订阅
  success: boolean;
}

// ==================== IPC-09: hw.sensor.data ====================

/** 传感器数据推送（IPC-09） */
export interface SensorDataPush {
  deviceId: string;
  moduleId?: string; // null = 基座内置
  moduleName?: string;
  readings: Record<string, number>;
  quality: 'normal' | 'abnormal' | 'expired';
  timestamp: number;
}

// ==================== IPC-10: hw.sensor.history ====================

/** 传感器历史数据请求（IPC-10） */
export interface HistoryRequest {
  deviceId: string;
  moduleId?: string;
  startTime: number; // Unix ms
  endTime: number;
  limit?: number; // 最大条数，默认 1000
}

/** 传感器历史数据响应（IPC-10） */
export interface HistoryResponse {
  data: {
    readings: Record<string, number>;
    timestamp: number;
  }[];
  total: number;
}

// ==================== IPC-11: hw.notify.list ====================

/** 通知渠道列表响应（IPC-11） */
export interface NotifyListResponse {
  channels: {
    type: ChannelType;
    name: string;
    status: 'not_configured' | 'configured' | 'test_passed';
    enabled: boolean;
    lastTestAt?: number;
  }[];
}

// ==================== IPC-12: hw.notify.configure ====================

/** 通知渠道配置请求（IPC-12） */
export interface ConfigureRequest {
  channelType: ChannelType;
  config: {
    // Telegram
    botToken?: string;
    chatId?: string;
    // Server酱
    sendKey?: string;
    // Bark
    deviceKey?: string;
    serverUrl?: string;
    // Email
    smtpHost?: string;
    smtpPort?: number;
    smtpUser?: string;
    smtpPass?: string;
    recipient?: string;
    // Webhook
    url?: string;
    headers?: Record<string, string>;
  };
}

/** 通知渠道配置响应（IPC-12） */
export interface ConfigureResponse {
  success: boolean;
  error?: string;
}

// ==================== IPC-13: hw.notify.test ====================

/** 通知渠道测试请求（IPC-13） */
export interface TestRequest {
  channelType: ChannelType;
}

/** 通知渠道测试响应（IPC-13） */
export interface TestResponse {
  success: boolean;
  latency?: number; // 测试耗时 ms
  error?: string;
}

// ==================== IPC-14: hw.notify.toggle ====================

/** 通知渠道启用/禁用请求（IPC-14） */
export interface ToggleRequest {
  channelType: ChannelType;
  enabled: boolean;
}

// ==================== IPC-15: hw.smarthome.scan ====================

/** 智能设备扫描请求（IPC-15） */
export interface ScanRequest {
  protocols?: SmartProtocol[]; // 可选，默认全部
  timeout?: number; // 超时 ms，默认 5000
}

/** 智能设备扫描响应（IPC-15） */
export interface ScanResponse {
  devices: {
    id: string;
    name: string;
    protocol: SmartProtocol;
    address: string;
    model?: string;
    capabilities: string[];
    isRegistered: boolean;
  }[];
}

// ==================== IPC-16: hw.smarthome.list ====================

/** 已注册智能设备列表响应（IPC-16） */
export interface SmartDeviceListResponse {
  devices: {
    id: string;
    name: string;
    protocol: SmartProtocol;
    status: 'discovered' | 'registered' | 'online' | 'offline';
    address: string;
    model?: string;
    capabilities: string[];
  }[];
}

// ==================== IPC-17: hw.smarthome.register ====================

/** 智能设备注册请求（IPC-17） */
export interface RegisterRequest {
  deviceId: string;
  name: string;
}

/** 智能设备注册响应（IPC-17） */
export interface RegisterResponse {
  success: boolean;
  device?: {
    id: string;
    name: string;
    protocol: SmartProtocol;
    status: 'registered';
  };
  error?: string;
}

// ==================== IPC-18: hw.smarthome.control ====================

/** 智能设备控制请求（IPC-18） */
export interface ControlRequest {
  deviceId: string;
  action: string; // "power_on", "close", "set_brightness" 等
  params?: Record<string, any>;
}

/** 智能设备控制响应（IPC-18） */
export interface ControlResponse {
  success: boolean;
  latency: number;
  error?: string;
}

// ==================== IPC-19: hw.smarthome.event ====================

/** 智能家居事件推送（IPC-19） */
export interface SmartHomeEvent {
  type: 'discovered' | 'online' | 'offline' | 'state_changed';
  deviceId: string;
  data: Record<string, any>;
  timestamp: number;
}

// ==================== IPC-20: hw.solution.list ====================

/** 方案列表请求（IPC-20） */
export interface SolutionListRequest {
  deviceId?: string; // 可选，按设备过滤
  status?: 'draft' | 'pushed' | 'running';
}

/** 方案列表响应（IPC-20） */
export interface SolutionListResponse {
  solutions: {
    id: string;
    name: string;
    description: string;
    status: 'draft' | 'pushed' | 'running';
    targetDevice?: string;
    createdBy: 'AI_GENERATED' | 'MANUAL';
    createdAt: number;
  }[];
}

// ==================== IPC-21: hw.solution.push ====================

/** 方案推送请求（IPC-21） */
export interface PushRequest {
  solutionId: string;
  deviceId: string;
}

/** 方案推送响应（IPC-21） */
export interface PushResponse {
  success: boolean;
  configVersion: number;
  scriptVersion: number;
  error?: string;
}

// ==================== IPC-22: hw.solution.get-script ====================

/** 脚本获取请求（IPC-22） */
export interface ScriptRequest {
  solutionId: string;
}

/** 脚本获取响应（IPC-22） */
export interface ScriptResponse {
  source: string; // Python 源码
  entryFunction: string; // 入口函数名
  version: number; // 脚本版本号
  dependencies: string[]; // 使用的 hwos API 列表
}

// ==================== IPC-25: hw.alert.history ====================

/** 告警历史请求（IPC-25） */
export interface AlertHistoryRequest {
  deviceId?: string;
  startTime?: number; // Unix ms
  endTime?: number;
  limit?: number; // 最大条数，默认 100
}

/** 告警历史响应（IPC-25） */
export interface AlertHistoryResponse {
  alerts: {
    id: string;
    deviceId: string;
    ruleId: string;
    condition: string;
    triggerValue: number;
    actions: string[];
    timestamp: number;
  }[];
  total: number;
}

// ==================== IPC-26: hw.alert.event ====================

/** 告警事件推送（IPC-26） */
export interface AlertEvent {
  deviceId: string;
  ruleId: string;
  condition: string; // "温度 > 35°C"
  triggerValue: number;
  actions: string[]; // ["notify:telegram", "smarthome:curtain:close"]
  timestamp: number;
}

// ==================== IPC-23: hw.driver.check ====================

/** 驱动状态响应（IPC-23） */
export interface DriverStatusResponse {
  cp210x: boolean;
  ch340: boolean;
  needsInstall: boolean;
}

// ==================== IPC-24: hw.driver.install ====================

/** 驱动安装结果响应（IPC-24） */
export interface InstallResultResponse {
  success: boolean;
  driversInstalled: string[];
  errors?: string[];
  rebootRequired: boolean;
}

// ==================== 新增：hw.device.register ====================

/** 设备注册请求 — 将发现的 ESP32 设备写入 SQLite devices 表 */
export interface DeviceRegisterRequest {
  /** 串口路径，如 COM15 或 /dev/ttyUSB0 */
  port: string;
  /** 芯片型号，如 ESP32-S3 */
  chipModel: string;
  /** 固件版本号（可选，未烧录 HW-OS 时为空） */
  firmwareVersion?: string;
  /** USB 桥接芯片描述，如 Espressif Native USB */
  bridgeDesc?: string;
}

/** 设备注册响应 */
export interface DeviceRegisterResponse {
  /** 是否注册成功 */
  success: boolean;
  /** 注册成功时返回分配的设备 UUID */
  deviceId?: string;
  /** 注册失败时的错误信息 */
  error?: string;
}

// ==================== 新增：hw.device.remove ====================

/** 设备移除请求 — 从 SQLite devices 表中物理删除设备记录 */
export interface DeviceRemoveRequest {
  /** 要移除的设备 ID（UUID） */
  deviceId: string;
}

/** 设备移除响应 */
export interface DeviceRemoveResponse {
  /** 是否移除成功 */
  success: boolean;
  /** 移除失败时的错误信息 */
  error?: string;
}

// ==================== 新增：hw.serial.open ====================

/** 串口打开请求 — 用于串口监视器建立连接 */
export interface SerialOpenRequest {
  /** 串口路径，如 COM15 或 /dev/ttyUSB0 */
  port: string;
  /** 波特率，如 115200 */
  baudRate: number;
}

/** 串口打开响应 */
export interface SerialOpenResponse {
  /** 是否打开成功 */
  success: boolean;
  /** 打开失败时的错误信息 */
  error?: string;
}

// ==================== 新增：hw.serial.write ====================

/** 串口写入请求 — 向已打开的串口发送数据 */
export interface SerialWriteRequest {
  /** 串口路径 */
  port: string;
  /** 要发送的文本数据（UTF-8） */
  data: string;
}

/** 串口写入响应 */
export interface SerialWriteResponse {
  /** 是否写入成功 */
  success: boolean;
  /** 写入失败时的错误信息 */
  error?: string;
}

// ==================== 新增：hw.serial.close ====================

/** 串口关闭请求 — 关闭串口监视器连接 */
export interface SerialCloseRequest {
  /** 串口路径 */
  port: string;
}

/** 串口关闭响应 */
export interface SerialCloseResponse {
  /** 是否关闭成功 */
  success: boolean;
  /** 关闭失败时的错误信息 */
  error?: string;
}

// ==================== 新增：hw.serial.data ====================

/** 串口数据事件 — 通过 IPC Emitter 推送到渲染进程的实时串口数据 */
export interface SerialDataEvent {
  /** 串口路径 */
  port: string;
  /** 接收到的文本数据（UTF-8） */
  data: string;
  /** 数据接收时间戳（Unix ms） */
  timestamp: number;
}
