/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - Device Bridge
 * @mda CIM: UC-02 设备初始化 / UC-04 传感器监控 → PIM: DS-01/DS-02 → PSM: IPC-01~05 → CODE: 本文件
 *
 * 设备管理 IPC 桥接：连接渲染进程的设备操作请求到主进程的 DeviceDetector 和 SerialBridge 服务。
 *
 * Provider 通道（请求-响应）：
 * - IPC-01 hw.device.detect   — 扫描串口，识别 ESP32 设备及固件状态
 * - IPC-02 hw.device.provision — 通过串口发送 WiFi 凭证，完成设备配网
 * - IPC-03 hw.device.list     — 从数据库查询已注册设备列表
 * - IPC-04 hw.device.status   — 获取设备实时状态（内存/CPU/温度/模块等）
 *
 * Emitter 通道（事件推送）：
 * - IPC-05 hw.device.event    — 转发 DeviceDetector 的设备发现/丢失事件到渲染进程
 */

import { ipcBridge } from '../../common';
import type { DetectResponse, ProvisionResponse, DeviceListResponse, StatusResponse, DeviceEvent } from '../../common/hwTypes';
import { serviceRegistry } from '../../services/types';
import type { DeviceDetector, DetectedDevice } from '../../services/device-detector';
import type { SerialBridge, Disposable } from '../../services/serial-bridge';

import { getDatabase } from '../database';
import type { IDeviceRow, ISensorModuleRow } from '../database/types';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const LOG_PREFIX = '[HwDeviceBridge]';

/**
 * WiFi 配网串口通信协议常量
 *
 * 配网流程：
 * 1. 打开串口（115200 baud）
 * 2. 发送 Ctrl+C 中断当前执行
 * 3. 等待 100ms
 * 4. 发送 WiFi 配置命令：import hwos; hwos.wifi_connect("SSID", "PASSWORD")\r\n
 * 5. 读取响应，解析 JSON：{"ok":true,"device_id":"...","ip":"..."}
 * 6. 关闭串口
 */
const PROVISION_BAUD_RATE = 115200;
const PROVISION_INTERRUPT_DELAY_MS = 100;
const PROVISION_READ_TIMEOUT_MS = 15000; // WiFi 连接需要更长超时
const CTRL_C = '\x03';

/** 配网响应解析正则：匹配 JSON 格式响应 */
const PROVISION_RESPONSE_REGEX = /\{[^}]*"ok"\s*:\s*(true|false)[^}]*\}/;

// ---------------------------------------------------------------------------
// Event subscription handles (for cleanup)
// ---------------------------------------------------------------------------

/** DeviceDetector 事件订阅句柄，用于热重载时清理 */
let deviceFoundSub: Disposable | null = null;
let deviceLostSub: Disposable | null = null;

// ---------------------------------------------------------------------------
// Bridge Initialization
// ---------------------------------------------------------------------------

/**
 * 初始化设备管理 IPC 桥接
 *
 * 注册 5 个 IPC 通道的处理函数：
 * - detect / provision / list / status (Provider 模式)
 * - event (Emitter 模式，由 DeviceDetector 事件驱动)
 *
 * 必须在 ServiceRegistry 初始化完成后调用，以确保
 * DeviceDetector 和 SerialBridge 服务可用。
 */
export function initHwDeviceBridge(): void {
  // -------------------------------------------------------------------------
  // IPC-01: hw.device.detect — 设备检测
  // -------------------------------------------------------------------------
  ipcBridge.hwDevice.detect.provider(async (): Promise<DetectResponse> => {
    console.log(`${LOG_PREFIX} detect called`);

    try {
      const detector = serviceRegistry.get<DeviceDetector>('device-detector');
      const detected: DetectedDevice[] = await detector.scanNow();

      return {
        devices: detected.map((d) => ({
          port: d.port.path,
          vendorId: d.port.vendorId,
          productId: d.port.productId,
          chipModel: d.chipModel,
          hasFirmware: d.hasFirmware,
          firmwareVersion: d.firmwareVersion,
        })),
      };
    } catch (error) {
      console.error(`${LOG_PREFIX} detect failed:`, error);
      return { devices: [] };
    }
  });

  // -------------------------------------------------------------------------
  // IPC-02: hw.device.provision — 设备配网（WiFi 凭证通过串口发送）
  // -------------------------------------------------------------------------
  ipcBridge.hwDevice.provision.provider(async (req): Promise<ProvisionResponse> => {
    console.log(`${LOG_PREFIX} provision called for port=${req.port}, ssid=${req.ssid}`);

    let serialBridge: SerialBridge | null = null;

    try {
      serialBridge = serviceRegistry.get<SerialBridge>('serial-bridge');

      // 打开串口连接
      await serialBridge.open(req.port, { baudRate: PROVISION_BAUD_RATE });

      // 发送 Ctrl+C 中断当前执行
      await serialBridge.write(req.port, CTRL_C);
      await delay(PROVISION_INTERRUPT_DELAY_MS);

      // 构造 WiFi 配网命令（转义引号避免注入）
      const escapedSsid = req.ssid.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      const escapedPassword = req.password.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      const cmd = `import hwos; hwos.wifi_connect("${escapedSsid}", "${escapedPassword}")\r\n`;

      // 发送配网命令
      await serialBridge.write(req.port, cmd);

      // 读取设备响应（WiFi 连接可能需要 10+ 秒）
      const response = await serialBridge.read(req.port, PROVISION_READ_TIMEOUT_MS);
      const responseText = response.toString('utf-8');

      console.log(`${LOG_PREFIX} provision response: ${responseText}`);

      // 解析 JSON 响应
      const match = responseText.match(PROVISION_RESPONSE_REGEX);
      if (match) {
        try {
          const parsed = JSON.parse(match[0]);
          if (parsed.ok) {
            return {
              success: true,
              deviceId: parsed.device_id ?? '',
              ipAddress: parsed.ip ?? undefined,
            };
          } else {
            return {
              success: false,
              deviceId: '',
              error: parsed.error ?? 'Device reported failure',
            };
          }
        } catch (parseError) {
          console.error(`${LOG_PREFIX} provision response parse error:`, parseError);
          return {
            success: false,
            deviceId: '',
            error: `Failed to parse device response: ${responseText}`,
          };
        }
      }

      // 无法解析的响应
      return {
        success: false,
        deviceId: '',
        error: `Unexpected device response: ${responseText.substring(0, 200)}`,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`${LOG_PREFIX} provision failed:`, message);
      return {
        success: false,
        deviceId: '',
        error: `Provision failed: ${message}`,
      };
    } finally {
      // 确保串口被关闭
      if (serialBridge) {
        try {
          await serialBridge.close(req.port);
        } catch {
          // 关闭失败不影响结果（端口可能已断开）
        }
      }
    }
  });

  // -------------------------------------------------------------------------
  // IPC-03: hw.device.list — 从数据库查询已注册设备列表
  // -------------------------------------------------------------------------
  ipcBridge.hwDevice.list.provider(async (): Promise<DeviceListResponse> => {
    console.log(`${LOG_PREFIX} list called`);

    try {
      const db = getDatabase();
      const rows = (db as any).db.prepare('SELECT * FROM devices ORDER BY updated_at DESC').all() as IDeviceRow[];

      const devices = rows.map((row) => {
        // 查询该设备关联的活跃方案名称
        let activeSolution: { id: string; name: string } | undefined;
        if (row.active_solution_id) {
          const solutionRow = (db as any).db.prepare('SELECT id, name FROM solutions WHERE id = ?').get(row.active_solution_id) as { id: string; name: string } | undefined;
          if (solutionRow) {
            activeSolution = { id: solutionRow.id, name: solutionRow.name };
          }
        }

        return {
          id: row.id,
          name: row.name,
          model: row.model,
          status: row.status,
          ipAddress: row.ip_address ?? undefined,
          serialPort: row.serial_port ?? undefined,
          firmwareVersion: row.firmware_version ?? '',
          activeSolution,
        };
      });

      return { devices };
    } catch (error) {
      console.error(`${LOG_PREFIX} list failed:`, error);
      return { devices: [] };
    }
  });

  // -------------------------------------------------------------------------
  // IPC-04: hw.device.status — 获取设备实时状态
  // -------------------------------------------------------------------------
  ipcBridge.hwDevice.status.provider(async (req): Promise<StatusResponse> => {
    console.log(`${LOG_PREFIX} status called for deviceId=${req.deviceId}`);

    try {
      const db = getDatabase();

      // 从数据库获取设备基本信息
      const deviceRow = (db as any).db.prepare('SELECT * FROM devices WHERE id = ?').get(req.deviceId) as IDeviceRow | undefined;

      if (!deviceRow) {
        // 设备不存在，返回 offline 状态
        return {
          deviceId: req.deviceId,
          status: 'offline',
          ipAddress: '',
          firmwareVersion: '',
          freeMemory: 0,
          cpuFreq: 0,
          uptime: 0,
          chipTemp: 0,
          sensorModules: [],
        };
      }

      // 查询关联的传感器模块
      const moduleRows = (db as any).db.prepare('SELECT * FROM sensor_modules WHERE device_id = ? ORDER BY created_at ASC').all(req.deviceId) as ISensorModuleRow[];

      // 查询活跃方案
      let activeSolution: { id: string; name: string } | undefined;
      if (deviceRow.active_solution_id) {
        const solutionRow = (db as any).db.prepare('SELECT id, name FROM solutions WHERE id = ?').get(deviceRow.active_solution_id) as { id: string; name: string } | undefined;
        if (solutionRow) {
          activeSolution = { id: solutionRow.id, name: solutionRow.name };
        }
      }

      // 为每个传感器模块获取最新读数
      const sensorModules = moduleRows.map((mod) => {
        // 查询该模块的最新传感器数据
        const latestData = (db as any).db.prepare('SELECT readings FROM sensor_data WHERE device_id = ? AND module_id = ? ORDER BY timestamp DESC LIMIT 1').get(req.deviceId, mod.id) as { readings: string } | undefined;

        let lastReading: Record<string, number> = {};
        if (latestData) {
          try {
            lastReading = JSON.parse(latestData.readings);
          } catch {
            // 解析失败使用空对象
          }
        }

        return {
          id: mod.id,
          name: mod.name,
          type: mod.type,
          status: mod.status,
          battery: mod.battery ?? 0,
          lastReading,
        };
      });

      return {
        deviceId: deviceRow.id,
        status: deviceRow.status === 'online' ? 'online' : 'offline',
        ipAddress: deviceRow.ip_address ?? '',
        firmwareVersion: deviceRow.firmware_version ?? '',
        freeMemory: deviceRow.free_memory ?? 0,
        cpuFreq: deviceRow.cpu_freq ?? 0,
        uptime: deviceRow.uptime ?? 0,
        chipTemp: 0, // chip_temp 未在 IDeviceRow 中定义，使用默认值
        activeSolution,
        sensorModules,
      };
    } catch (error) {
      console.error(`${LOG_PREFIX} status failed:`, error);
      return {
        deviceId: req.deviceId,
        status: 'offline',
        ipAddress: '',
        firmwareVersion: '',
        freeMemory: 0,
        cpuFreq: 0,
        uptime: 0,
        chipTemp: 0,
        sensorModules: [],
      };
    }
  });

  // -------------------------------------------------------------------------
  // IPC-05: hw.device.event — 转发 DeviceDetector 事件到渲染进程
  // -------------------------------------------------------------------------
  setupDeviceEventForwarding();
}

// ---------------------------------------------------------------------------
// Event Forwarding
// ---------------------------------------------------------------------------

/**
 * 订阅 DeviceDetector 的设备发现/丢失事件，转发为 IPC-05 DeviceEvent 推送到渲染进程。
 *
 * 映射关系：
 * - DeviceDetector.onDeviceFound → DeviceEvent { type: 'discovered' }
 * - DeviceDetector.onDeviceLost  → DeviceEvent { type: 'disconnected' }
 */
function setupDeviceEventForwarding(): void {
  // 清理之前的订阅（支持热重载场景）
  if (deviceFoundSub) {
    deviceFoundSub.dispose();
    deviceFoundSub = null;
  }
  if (deviceLostSub) {
    deviceLostSub.dispose();
    deviceLostSub = null;
  }

  try {
    // 延迟获取 — bridge 初始化可能早于 HW services 注册
    let detector: DeviceDetector;
    try {
      detector = serviceRegistry.get<DeviceDetector>('device-detector');
    } catch {
      console.warn('[HwDeviceBridge] device-detector not yet registered, deferring event forwarding');
      return;
    }

    // 设备发现事件 → 'discovered' 类型
    deviceFoundSub = detector.onDeviceFound((device) => {
      const event: DeviceEvent = {
        type: 'discovered',
        port: device.port.path,
        data: {
          vendorId: device.port.vendorId,
          productId: device.port.productId,
          chipModel: device.chipModel,
          hasFirmware: device.hasFirmware,
          firmwareVersion: device.firmwareVersion,
        },
        timestamp: Date.now(),
      };

      console.log(`${LOG_PREFIX} emitting device event: discovered on ${device.port.path}`);
      ipcBridge.hwDevice.event.emit(event);
    });

    // 设备丢失事件 → 'disconnected' 类型
    deviceLostSub = detector.onDeviceLost((portPath) => {
      const event: DeviceEvent = {
        type: 'disconnected',
        port: portPath,
        data: {},
        timestamp: Date.now(),
      };

      console.log(`${LOG_PREFIX} emitting device event: disconnected on ${portPath}`);
      ipcBridge.hwDevice.event.emit(event);
    });

    console.log(`${LOG_PREFIX} Device event forwarding initialized`);
  } catch (error) {
    // 服务可能尚未注册（在 ServiceRegistry.initializeAll 之前调用）
    // 这种情况下事件转发将不可用，但不影响 Provider 通道
    console.warn(`${LOG_PREFIX} Could not set up event forwarding (DeviceDetector may not be registered yet):`, error instanceof Error ? error.message : error);
  }
}

// ---------------------------------------------------------------------------
// Utility
// ---------------------------------------------------------------------------

/**
 * 等待指定毫秒数
 */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
