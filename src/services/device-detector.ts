/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - DeviceDetector Service
 * @mda CIM: UC-02 设备初始化 → PIM: DS-02 DeviceDetectionService → PSM: NS-02 DeviceDetector → CODE: 本文件
 *
 * 设备检测服务：扫描串口设备，通过 VID/PID 识别 ESP32 芯片型号，
 * 通过串口通信检测 HW-OS 固件版本，提供设备发现/丢失事件。
 *
 * 工作流程：
 * 1. 监听 SerialBridge 的 USB 插拔事件（onDeviceChange）
 * 2. 新设备插入时，通过 VID/PID 表识别芯片型号
 * 3. 打开串口发送固件版本检测命令，判断是否已烧录 HW-OS
 * 4. 触发 onDeviceFound / onDeviceLost 回调通知上层
 *
 * 固件检测协议：
 *   发送: \x03 (Ctrl+C 中断当前执行)
 *   等待: 100ms
 *   发送: import hwos; print(hwos.version())\r\n
 *   读取: "HW-OS v1.2.0" → 有固件，解析版本号
 *   或:   报错/无响应 → 需要烧录
 *
 * 依赖：
 * - SerialBridge (serial-bridge): 串口扫描、连接、读写
 */

import { serviceRegistry } from './types';
import type { IService } from './types';

import type { SerialBridge, PortInfo, Disposable } from './serial-bridge';
import { serialLockManager } from './serial-lock-manager';

// ---------------------------------------------------------------------------
// Exported Interfaces
// ---------------------------------------------------------------------------

/** 已知设备指纹（VID/PID → 芯片型号映射） */
export interface DeviceFingerprint {
  /** USB Vendor ID (hex string) */
  vid: string;
  /** USB Product ID (hex string) */
  pid: string;
  /** 对应的芯片型号 */
  chip: ChipModel;
  /** 芯片/桥接芯片描述 */
  desc: string;
}

/** 支持的芯片型号 */
export type ChipModel = 'ESP32-S3' | 'ESP32-C3' | 'CP210x' | 'CH340' | 'CH9102' | 'unknown';

/** 检测到的设备信息 */
export interface DetectedDevice {
  /** 串口信息 */
  port: PortInfo;
  /** 识别的芯片型号 */
  chipModel: ChipModel;
  /** 是否已烧录 HW-OS 固件 */
  hasFirmware: boolean;
  /** 固件版本号（仅在 hasFirmware=true 时有值） */
  firmwareVersion?: string;
}

/** 设备身份信息（固件检测结果） */
export interface DeviceIdentity {
  /** 芯片型号 */
  chipModel: ChipModel;
  /** 固件版本号（如 "1.2.0"） */
  firmwareVersion?: string;
  /** 设备 MAC 地址（如可获取） */
  macAddress?: string;
}

// ---------------------------------------------------------------------------
// Known Devices Table (VID/PID → Chip Model)
// ---------------------------------------------------------------------------

/**
 * 已知 ESP32 相关设备的 VID/PID 指纹表
 *
 * - 303A: Espressif 官方 USB VID
 * - 10C4: Silicon Labs (CP210x USB-UART 桥接芯片)
 * - 1A86: WCH (CH340/CH9102 USB-UART 桥接芯片)
 *
 * 对于 USB-UART 桥接芯片，无法仅通过 VID/PID 确定连接的 ESP32 具体型号，
 * 需要后续通过固件通信或 esptool 进一步识别。
 */
export const KNOWN_DEVICES: readonly DeviceFingerprint[] = [
  { vid: '303A', pid: '1001', chip: 'ESP32-S3', desc: 'Espressif Native USB' },
  { vid: '10C4', pid: 'EA60', chip: 'CP210x', desc: 'CP210x USB-UART' },
  { vid: '1A86', pid: '7523', chip: 'CH340', desc: 'CH340 USB-UART' },
  { vid: '1A86', pid: '55D4', chip: 'CH9102', desc: 'CH9102 USB-UART' },
] as const;

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const LOG_PREFIX = '[DeviceDetector]';

/** 设备扫描间隔（watching 模式下的轮询间隔，毫秒） */
const WATCH_INTERVAL_MS = 3000;

/** 固件检测：Ctrl+C 发送后等待时间（毫秒） */
const FIRMWARE_INTERRUPT_DELAY_MS = 100;

/** 固件检测：版本查询命令的读取超时（毫秒） */
const FIRMWARE_READ_TIMEOUT_MS = 2000;

/** 固件版本检测命令 */
const FIRMWARE_VERSION_CMD = 'import hwos; print(hwos.version())\r\n';

/** Ctrl+C 中断字符 */
const CTRL_C = '\x03';

/** HW-OS 版本号正则：匹配 "HW-OS v1.2.0" 或 "v1.2.0" 格式 */
const VERSION_REGEX = /(?:HW-OS\s+)?v?(\d+\.\d+\.\d+)/i;

// ---------------------------------------------------------------------------
// DeviceDetector Service
// ---------------------------------------------------------------------------

/**
 * 设备检测服务
 *
 * 负责扫描和识别连接到计算机的 ESP32 设备，检测固件状态，
 * 并通过事件回调通知上层设备的插入和移除。
 *
 * 实现 IService 接口，由 ServiceRegistry 统一管理生命周期。
 * 依赖 SerialBridge 服务进行串口操作。
 */
export class DeviceDetector implements IService {
  readonly name = 'device-detector';
  readonly dependencies: readonly string[] = ['serial-bridge'];

  /** SerialBridge 服务引用（initialize 时获取） */
  private serialBridge: SerialBridge | null = null;

  /** 是否已初始化 */
  private initialized = false;

  /** 设备发现回调集合 */
  private deviceFoundListeners = new Set<(device: DetectedDevice) => void>();

  /** 设备丢失回调集合 */
  private deviceLostListeners = new Set<(port: string) => void>();

  /** 当前已知设备（按端口路径索引） */
  private knownDevices = new Map<string, DetectedDevice>();

  /** watching 模式的轮询定时器 */
  private watchTimer: ReturnType<typeof setInterval> | null = null;

  /** SerialBridge USB 插拔事件订阅（用于 dispose） */
  private deviceChangeSubscription: Disposable | null = null;

  // -------------------------------------------------------------------------
  // IService Lifecycle
  // -------------------------------------------------------------------------

  /**
   * 初始化设备检测服务
   *
   * 从 ServiceRegistry 获取 SerialBridge 引用，
   * 订阅 USB 插拔事件以实时响应设备变化。
   */
  async initialize(): Promise<void> {
    if (this.initialized) {
      console.warn(`${LOG_PREFIX} Already initialized, skipping`);
      return;
    }

    console.log(`${LOG_PREFIX} Initializing device detector...`);

    // 从注册表获取 SerialBridge 服务
    this.serialBridge = serviceRegistry.get<SerialBridge>('serial-bridge');

    // 订阅 USB 插拔事件
    this.deviceChangeSubscription = this.serialBridge.onDeviceChange(async (event) => {
      if (event.type === 'add') {
        await this.handleDeviceAdded(event.port);
      } else {
        this.handleDeviceRemoved(event.port.path);
      }
    });

    this.initialized = true;
    console.log(`${LOG_PREFIX} Initialized successfully`);
  }

  /**
   * 关闭设备检测服务
   *
   * 停止 watching、清理事件订阅和已知设备列表。
   */
  async shutdown(): Promise<void> {
    console.log(`${LOG_PREFIX} Shutting down...`);

    this.stopWatching();

    // 取消 SerialBridge 事件订阅
    if (this.deviceChangeSubscription) {
      this.deviceChangeSubscription.dispose();
      this.deviceChangeSubscription = null;
    }

    // 清理状态
    this.deviceFoundListeners.clear();
    this.deviceLostListeners.clear();
    this.knownDevices.clear();
    this.serialBridge = null;
    this.initialized = false;

    console.log(`${LOG_PREFIX} Shut down successfully`);
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  /**
   * 启动设备监视模式
   *
   * 定期扫描串口设备并与已知设备列表比较，
   * 触发 onDeviceFound / onDeviceLost 回调。
   * 与 SerialBridge 的 USB 插拔事件互补：
   * - USB 插拔事件提供实时通知
   * - 轮询扫描捕获初始化前已连接的设备
   */
  startWatching(): void {
    if (this.watchTimer) {
      console.warn(`${LOG_PREFIX} Already watching, ignoring startWatching() call`);
      return;
    }

    console.log(`${LOG_PREFIX} Starting device watching (interval: ${WATCH_INTERVAL_MS}ms)`);

    // 立即执行一次扫描
    this.scanNow().catch((err) => {
      console.error(`${LOG_PREFIX} Initial scan failed:`, err);
    });

    // 定期扫描
    this.watchTimer = setInterval(() => {
      this.scanNow().catch((err) => {
        console.error(`${LOG_PREFIX} Periodic scan failed:`, err);
      });
    }, WATCH_INTERVAL_MS);
  }

  /**
   * 停止设备监视模式
   */
  stopWatching(): void {
    if (this.watchTimer) {
      clearInterval(this.watchTimer);
      this.watchTimer = null;
      console.log(`${LOG_PREFIX} Stopped device watching`);
    }
  }

  /**
   * 立即扫描所有串口设备
   *
   * 扫描当前可用的串口列表，通过 VID/PID 识别已知设备，
   * 并对每个识别到的设备执行固件检测。
   *
   * 同时维护已知设备列表，触发新设备发现和设备丢失事件。
   *
   * @returns 当前检测到的所有设备列表
   */
  async scanNow(): Promise<DetectedDevice[]> {
    if (!this.serialBridge) {
      console.warn(`${LOG_PREFIX} SerialBridge not available, skipping scan`);
      return [];
    }

    const ports = await this.serialBridge.listPorts();
    const detectedDevices: DetectedDevice[] = [];
    const currentPaths = new Set<string>();

    for (const port of ports) {
      const fingerprint = this.matchFingerprint(port);
      if (!fingerprint) {
        // 非已知 ESP32 相关设备，跳过
        continue;
      }

      currentPaths.add(port.path);

      // 如果设备已在已知列表中，直接使用缓存的信息
      const existing = this.knownDevices.get(port.path);
      if (existing) {
        detectedDevices.push(existing);
        continue;
      }

      // 新设备：仅通过 VID/PID 识别芯片型号，不打开串口
      // 固件检测由用户手动触发（添加设备或配网时）
      const device: DetectedDevice = {
        port,
        chipModel: fingerprint.chip,
        hasFirmware: false,
        firmwareVersion: undefined,
      };

      detectedDevices.push(device);
      this.knownDevices.set(port.path, device);
      this.emitDeviceFound(device);
    }

    // 检测已丢失的设备
    for (const [path] of this.knownDevices) {
      if (!currentPaths.has(path)) {
        this.knownDevices.delete(path);
        this.emitDeviceLost(path);
      }
    }

    return detectedDevices;
  }

  /**
   * 识别单个串口设备的身份信息
   *
   * 首先通过 VID/PID 匹配芯片型号，然后尝试通过串口通信检测固件版本。
   * 固件检测会临时打开串口、发送版本查询命令、读取响应、关闭串口。
   *
   * @param port - 串口信息
   * @returns 设备身份信息，如果无法识别返回 null
   */
  async identify(port: PortInfo): Promise<DeviceIdentity | null> {
    const fingerprint = this.matchFingerprint(port);
    if (!fingerprint) {
      return null;
    }

    const identity: DeviceIdentity = {
      chipModel: fingerprint.chip,
    };

    // 尝试固件版本检测
    const firmwareVersion = await this.detectFirmwareVersion(port.path);
    if (firmwareVersion) {
      identity.firmwareVersion = firmwareVersion;
    }

    console.log(`${LOG_PREFIX} Identified device on ${port.path}: ` + `chip=${identity.chipModel}, firmware=${identity.firmwareVersion ?? 'none'}`);

    return identity;
  }

  /**
   * 订阅设备发现事件
   *
   * 当检测到新的 ESP32 设备时触发回调。
   *
   * @param callback - 设备发现回调
   * @returns Disposable，调用 dispose() 取消订阅
   */
  onDeviceFound(callback: (device: DetectedDevice) => void): Disposable {
    this.deviceFoundListeners.add(callback);
    return {
      dispose: () => {
        this.deviceFoundListeners.delete(callback);
      },
    };
  }

  /**
   * 订阅设备丢失事件
   *
   * 当已知设备从串口列表中消失时触发回调。
   *
   * @param callback - 设备丢失回调，参数为端口路径
   * @returns Disposable，调用 dispose() 取消订阅
   */
  onDeviceLost(callback: (port: string) => void): Disposable {
    this.deviceLostListeners.add(callback);
    return {
      dispose: () => {
        this.deviceLostListeners.delete(callback);
      },
    };
  }

  // -------------------------------------------------------------------------
  // Internal: VID/PID Matching
  // -------------------------------------------------------------------------

  /**
   * 匹配设备 VID/PID 到已知指纹表
   *
   * VID/PID 比较不区分大小写（hex 字符串）。
   *
   * @param port - 串口信息
   * @returns 匹配到的设备指纹，无匹配返回 undefined
   */
  private matchFingerprint(port: PortInfo): DeviceFingerprint | undefined {
    const vid = port.vendorId.toUpperCase();
    const pid = port.productId.toUpperCase();

    return KNOWN_DEVICES.find((fp) => fp.vid.toUpperCase() === vid && fp.pid.toUpperCase() === pid);
  }

  // -------------------------------------------------------------------------
  // Internal: Firmware Detection
  // -------------------------------------------------------------------------

  /**
   * 通过串口通信检测 HW-OS 固件版本
   *
   * 协议：
   * 1. 打开串口（115200 baud）
   * 2. 发送 \x03 (Ctrl+C) 中断当前执行
   * 3. 等待 100ms
   * 4. 发送 "import hwos; print(hwos.version())\r\n"
   * 5. 读取响应，匹配 "HW-OS vX.Y.Z" 格式
   * 6. 关闭串口
   *
   * 如果设备没有 HW-OS 固件（裸机或其他固件），响应会是错误信息或超时。
   *
   * @param portPath - 串口路径
   * @returns 固件版本号字符串（如 "1.2.0"），检测失败返回 null
   */
  private async detectFirmwareVersion(portPath: string): Promise<string | null> {
    if (!this.serialBridge) {
      return null;
    }

    // 检查串口是否已被其他模块（如串口监视器）锁定
    if (serialLockManager.isLocked(portPath)) {
      const lockInfo = serialLockManager.getLockInfo(portPath);
      console.log(`${LOG_PREFIX} Port ${portPath} is locked by "${lockInfo?.owner}" (${lockInfo?.purpose}), skipping firmware detection`);
      return null;
    }

    // 尝试获取串口锁
    const acquired = serialLockManager.acquire(portPath, 'device-detector', '固件版本检测');
    if (!acquired) {
      console.log(`${LOG_PREFIX} Failed to acquire lock on ${portPath}, skipping firmware detection`);
      return null;
    }

    try {
      // 打开串口
      await this.serialBridge.open(portPath, { baudRate: 115200 });

      // 发送 Ctrl+C 中断当前执行
      await this.serialBridge.write(portPath, CTRL_C);

      // 等待设备处理中断
      await this.delay(FIRMWARE_INTERRUPT_DELAY_MS);

      // 发送版本查询命令
      await this.serialBridge.write(portPath, FIRMWARE_VERSION_CMD);

      // 读取响应
      const response = await this.serialBridge.read(portPath, FIRMWARE_READ_TIMEOUT_MS);
      const responseText = response.toString('utf-8');

      // 解析版本号
      const match = responseText.match(VERSION_REGEX);
      if (match) {
        const version = match[1];
        console.log(`${LOG_PREFIX} Firmware detected on ${portPath}: v${version}`);
        return version;
      }

      console.log(`${LOG_PREFIX} No HW-OS firmware detected on ${portPath}`);
      return null;
    } catch (error) {
      // 超时或通信错误 → 设备没有 HW-OS 固件（正常情况）
      console.log(`${LOG_PREFIX} Firmware detection failed on ${portPath} (device may need flashing):`, error instanceof Error ? error.message : error);
      return null;
    } finally {
      // 释放串口锁
      serialLockManager.release(portPath, 'device-detector');

      // 确保串口被关闭
      try {
        await this.serialBridge?.close(portPath);
      } catch {
        // 关闭失败不影响结果（端口可能已断开）
      }
    }
  }

  // -------------------------------------------------------------------------
  // Internal: Device Change Handlers
  // -------------------------------------------------------------------------

  /**
   * 处理 USB 设备插入事件
   *
   * 从 SerialBridge 的 onDeviceChange 回调触发。
   * 匹配 VID/PID 后执行固件检测，添加到已知设备列表。
   *
   * @param port - 新插入设备的串口信息
   */
  private async handleDeviceAdded(port: PortInfo): Promise<void> {
    const fingerprint = this.matchFingerprint(port);
    if (!fingerprint) {
      return; // 非已知 ESP32 相关设备
    }

    // 已在已知列表中（可能由轮询扫描先发现）
    if (this.knownDevices.has(port.path)) {
      return;
    }

    console.log(`${LOG_PREFIX} Known device connected: ${port.path} (${fingerprint.desc})`);

    const identity = await this.identify(port);
    const device: DetectedDevice = {
      port,
      chipModel: identity?.chipModel ?? fingerprint.chip,
      hasFirmware: identity?.firmwareVersion != null,
      firmwareVersion: identity?.firmwareVersion,
    };

    this.knownDevices.set(port.path, device);
    this.emitDeviceFound(device);
  }

  /**
   * 处理 USB 设备移除事件
   *
   * 从 SerialBridge 的 onDeviceChange 回调触发。
   * 从已知设备列表中移除并触发设备丢失回调。
   *
   * @param portPath - 移除设备的串口路径
   */
  private handleDeviceRemoved(portPath: string): void {
    if (!this.knownDevices.has(portPath)) {
      return; // 非已知设备
    }

    console.log(`${LOG_PREFIX} Device disconnected: ${portPath}`);

    this.knownDevices.delete(portPath);
    this.emitDeviceLost(portPath);
  }

  // -------------------------------------------------------------------------
  // Internal: Event Emission
  // -------------------------------------------------------------------------

  /**
   * 触发设备发现事件回调
   */
  private emitDeviceFound(device: DetectedDevice): void {
    console.log(`${LOG_PREFIX} Device found: ${device.port.path} ` + `(${device.chipModel}, firmware=${device.hasFirmware ? device.firmwareVersion : 'none'})`);

    for (const listener of this.deviceFoundListeners) {
      try {
        listener(device);
      } catch (err) {
        console.error(`${LOG_PREFIX} deviceFound listener error:`, err);
      }
    }
  }

  /**
   * 触发设备丢失事件回调
   */
  private emitDeviceLost(portPath: string): void {
    console.log(`${LOG_PREFIX} Device lost: ${portPath}`);

    for (const listener of this.deviceLostListeners) {
      try {
        listener(portPath);
      } catch (err) {
        console.error(`${LOG_PREFIX} deviceLost listener error:`, err);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Internal: Utility
  // -------------------------------------------------------------------------

  /**
   * 等待指定毫秒数
   */
  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
