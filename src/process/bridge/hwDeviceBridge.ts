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
 * - hw.device.register        — 将发现的设备写入数据库（注册）
 * - hw.device.remove          — 从数据库中物理删除设备记录（移除）
 *
 * Emitter 通道（事件推送）：
 * - IPC-05 hw.device.event    — 转发 DeviceDetector 的设备发现/丢失事件到渲染进程
 */

import { ipcBridge } from '../../common';
import type { DetectResponse, ProvisionResponse, DeviceListResponse, StatusResponse, DeviceEvent, DeviceRegisterRequest, DeviceRegisterResponse, DeviceRemoveRequest, DeviceRemoveResponse } from '../../common/hwTypes';
import { serviceRegistry } from '../../services/types';
import type { DeviceDetector, DetectedDevice } from '../../services/device-detector';
import type { SerialBridge, Disposable } from '../../services/serial-bridge';
import { SerialError, SerialErrorCode } from '../../services/serial-bridge';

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
 * 注册 7 个 IPC 通道的处理函数：
 * - detect / provision / list / status / register / remove (Provider 模式)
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

    /** WiFi 连接失败时提供给用户的可能原因列表 */
    const WIFI_FAILURE_REASONS = ['WiFi 名称或密码错误', '信号太弱', '不支持 5GHz 频段'];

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
            // 配网成功后更新 devices 表
            try {
              const db = getDatabase();
              const now = Date.now();
              (db as any).db.prepare(`UPDATE devices SET status = 'online', ip_address = ?, updated_at = ? WHERE serial_port = ?`).run(parsed.ip ?? null, now, req.port);
            } catch (dbError) {
              console.error(`${LOG_PREFIX} Failed to update device status after provision:`, dbError);
            }

            // emit online 事件通知渲染进程
            ipcBridge.hwDevice.event.emit({
              type: 'online',
              port: req.port,
              data: { ipAddress: parsed.ip, deviceId: parsed.device_id },
              timestamp: Date.now(),
            });

            return {
              success: true,
              deviceId: parsed.device_id ?? '',
              ipAddress: parsed.ip ?? undefined,
            };
          } else {
            // 设备返回 ok:false — WiFi 连接失败，附带可能原因列表（需求 9.3）
            return {
              success: false,
              deviceId: '',
              error: parsed.error ?? 'WiFi 连接失败',
              reasons: WIFI_FAILURE_REASONS,
            };
          }
        } catch (parseError) {
          console.error(`${LOG_PREFIX} provision response parse error:`, parseError);
          return {
            success: false,
            deviceId: '',
            error: `无法解析设备响应: ${responseText.substring(0, 200)}`,
          };
        }
      }

      // 无法解析的响应 — 也视为 WiFi 连接失败场景
      return {
        success: false,
        deviceId: '',
        error: `WiFi 连接失败，设备返回了无法识别的响应`,
        reasons: WIFI_FAILURE_REASONS,
      };
    } catch (error) {
      // -----------------------------------------------------------------------
      // 细分错误类型，返回用户可理解的错误信息（需求 9.3, 9.5）
      // -----------------------------------------------------------------------
      if (error instanceof SerialError) {
        switch (error.code) {
          case SerialErrorCode.SERIAL_READ_TIMEOUT:
            // 配网超时 — 设备无响应
            console.error(`${LOG_PREFIX} provision timeout on port=${req.port}`);
            return {
              success: false,
              deviceId: '',
              error: '配网超时，设备无响应',
            };

          case SerialErrorCode.SERIAL_DEVICE_DISCONNECTED:
          case SerialErrorCode.SERIAL_PORT_NOT_FOUND:
            // 配网过程中设备断开 USB 连接
            console.error(`${LOG_PREFIX} device disconnected during provision on port=${req.port}`);
            return {
              success: false,
              deviceId: '',
              error: '配网过程中设备断开连接',
            };

          case SerialErrorCode.SERIAL_PORT_BUSY:
            // 串口被其他程序占用
            console.error(`${LOG_PREFIX} port busy during provision: ${req.port}`);
            return {
              success: false,
              deviceId: '',
              error: `${req.port} 被其他程序占用，请关闭占用串口的程序后重试`,
            };

          case SerialErrorCode.SERIAL_WRITE_FAILED:
            // 串口写入失败 — 可能是设备断开
            console.error(`${LOG_PREFIX} serial write failed during provision on port=${req.port}`);
            return {
              success: false,
              deviceId: '',
              error: '配网过程中设备断开连接',
            };

          default:
            break;
        }
      }

      // 其他未知错误
      const message = error instanceof Error ? error.message : String(error);
      console.error(`${LOG_PREFIX} provision failed:`, message);
      return {
        success: false,
        deviceId: '',
        error: `配网失败: ${message}`,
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
  // hw.device.register — 设备注册（写入数据库）
  // -------------------------------------------------------------------------
  ipcBridge.hwDevice.register.provider(async (req: DeviceRegisterRequest): Promise<DeviceRegisterResponse> => {
    console.log(`${LOG_PREFIX} register called for port=${req.port}, chipModel=${req.chipModel}`);

    /**
     * 尝试将设备信息写入 devices 表的内部函数。
     * 如果已存在相同 serial_port 的记录则更新，否则插入新记录。
     *
     * @returns { success, deviceId } 或抛出异常
     */
    const attemptRegister = (): { deviceId: string } => {
      const db = getDatabase();
      const now = Date.now();

      // 查询 devices 表是否已存在相同 serial_port 的记录
      const existing = (db as any).db.prepare('SELECT id FROM devices WHERE serial_port = ?').get(req.port) as { id: string } | undefined;

      if (existing) {
        // 已存在：更新 name、model、firmware_version、status、updated_at
        (db as any).db
          .prepare(
            `UPDATE devices
           SET name = ?, model = ?, firmware_version = ?, status = 'discovered', updated_at = ?
           WHERE serial_port = ?`
          )
          .run(`${req.chipModel} (${req.port})`, req.chipModel, req.firmwareVersion ?? null, now, req.port);

        return { deviceId: existing.id };
      }

      // 不存在：插入新记录
      const deviceId = crypto.randomUUID();
      (db as any).db
        .prepare(
          `INSERT INTO devices (id, name, model, status, serial_port, firmware_version, connection_type, created_at, updated_at)
         VALUES (?, ?, ?, 'discovered', ?, ?, 'usb_serial', ?, ?)`
        )
        .run(deviceId, `${req.chipModel} (${req.port})`, req.chipModel, req.port, req.firmwareVersion ?? null, now, now);

      return { deviceId };
    };

    try {
      let result: { deviceId: string };

      try {
        // 首次尝试写入
        result = attemptRegister();
      } catch (firstError) {
        // 写入失败，自动重试一次（需求 2.7 / 9.4）
        console.warn(`${LOG_PREFIX} register first attempt failed, retrying...`, firstError);
        try {
          result = attemptRegister();
        } catch (retryError) {
          console.error(`${LOG_PREFIX} register retry also failed:`, retryError);
          const message = retryError instanceof Error ? retryError.message : String(retryError);
          return { success: false, error: `设备注册失败，请重试: ${message}` };
        }
      }

      // 注册成功，emit registered 事件通知渲染进程刷新设备列表
      const event: DeviceEvent = {
        type: 'registered',
        deviceId: result.deviceId,
        port: req.port,
        data: {
          chipModel: req.chipModel,
          firmwareVersion: req.firmwareVersion,
        },
        timestamp: Date.now(),
      };
      ipcBridge.hwDevice.event.emit(event);

      console.log(`${LOG_PREFIX} device registered: id=${result.deviceId}, port=${req.port}`);
      return { success: true, deviceId: result.deviceId };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`${LOG_PREFIX} register failed:`, message);
      return { success: false, error: `设备注册失败: ${message}` };
    }
  });

  // -------------------------------------------------------------------------
  // hw.device.remove — 设备移除（从数据库物理删除）
  // -------------------------------------------------------------------------
  ipcBridge.hwDevice.remove.provider(async (req: DeviceRemoveRequest): Promise<DeviceRemoveResponse> => {
    console.log(`${LOG_PREFIX} remove called for deviceId=${req.deviceId}`);

    try {
      const db = getDatabase();

      // 物理删除 devices 表中 id = req.deviceId 的记录
      // sensor_modules 表有 ON DELETE CASCADE 外键约束，关联数据会自动清理
      const result = (db as any).db.prepare('DELETE FROM devices WHERE id = ?').run(req.deviceId);

      if (result.changes === 0) {
        console.warn(`${LOG_PREFIX} remove: device not found, id=${req.deviceId}`);
      }

      // 删除成功（或设备不存在），emit removed 事件通知渲染进程刷新设备列表
      const event: DeviceEvent = {
        type: 'removed',
        deviceId: req.deviceId,
        data: {},
        timestamp: Date.now(),
      };
      ipcBridge.hwDevice.event.emit(event);

      console.log(`${LOG_PREFIX} device removed: id=${req.deviceId}`);
      return { success: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`${LOG_PREFIX} remove failed:`, message);
      return { success: false, error: `设备移除失败: ${message}` };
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
 * - DeviceDetector.onDeviceFound:
 *   - 已注册设备（DB 中存在 serial_port）→ 静默恢复状态（online/discovered）+ emit 对应事件
 *   - 新设备 → DeviceEvent { type: 'discovered' }（触发前端通知）
 * - DeviceDetector.onDeviceLost → UPDATE devices SET status='offline' + DeviceEvent { type: 'disconnected' }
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
      console.warn('[HwDeviceBridge] device-detector not yet registered, retrying in 3s...');
      setTimeout(() => setupDeviceEventForwarding(), 3000);
      return;
    }

    // 设备发现事件 → 已注册设备静默恢复状态 / 新设备发送 'discovered' 通知
    deviceFoundSub = detector.onDeviceFound((device) => {
      // 检查是否为已注册设备的重新连接（通过 serial_port 匹配）
      try {
        const db = getDatabase();
        const existingDevice = (db as any).db.prepare('SELECT id, status, ip_address FROM devices WHERE serial_port = ?').get(device.port.path) as { id: string; status: string; ip_address: string | null } | undefined;

        if (existingDevice) {
          // 已注册设备重新连接：根据是否有 ip_address 恢复为 online 或 discovered
          const newStatus = existingDevice.ip_address ? 'online' : 'discovered';
          const now = Date.now();
          (db as any).db.prepare('UPDATE devices SET status = ?, updated_at = ? WHERE id = ?').run(newStatus, now, existingDevice.id);

          // 发送状态恢复事件（不触发前端新设备发现通知）
          const recoveryEvent: DeviceEvent = {
            type: newStatus === 'online' ? 'online' : 'discovered',
            deviceId: existingDevice.id,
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

          console.log(`${LOG_PREFIX} registered device reconnected: id=${existingDevice.id}, port=${device.port.path}, status=${newStatus}`);
          ipcBridge.hwDevice.event.emit(recoveryEvent);
          return; // 不发送新设备发现通知
        }
      } catch (dbError) {
        console.error(`${LOG_PREFIX} DB check failed during device found handling:`, dbError);
        // 数据库查询失败时回退到默认行为（当作新设备处理）
      }

      // 未注册设备：发送 discovered 事件（触发前端新设备发现通知）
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

    // 设备丢失事件 → 更新数据库状态为 offline + 发送 'disconnected' 事件
    deviceLostSub = detector.onDeviceLost((portPath) => {
      // 更新数据库中对应设备的状态为 offline
      try {
        const db = getDatabase();
        const now = Date.now();
        (db as any).db.prepare('UPDATE devices SET status = ?, updated_at = ? WHERE serial_port = ?').run('offline', now, portPath);
      } catch (dbError) {
        console.error(`${LOG_PREFIX} Failed to update device status on disconnect:`, dbError);
      }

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
