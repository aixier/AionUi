/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - Sensor Bridge
 * @mda CIM: UC-04 传感器监控 → PIM: DS-03 → PSM: IPC-08~10 → CODE: 本文件
 *
 * 传感器数据 IPC 桥接，连接渲染进程与主进程硬件服务层：
 * - IPC-08 hw.sensor.subscribe (Provider): 启动传感器数据订阅
 * - IPC-09 hw.sensor.data (Emitter): 实时传感器数据推送
 * - IPC-10 hw.sensor.history (Provider): 查询传感器历史数据
 * - hw.sensor.unsubscribe (Provider): 取消传感器数据订阅
 *
 * 订阅流程：
 * 1. 渲染进程调用 subscribe，携带 deviceId 和可选的 interval
 * 2. Bridge 通过 SerialBridge 向设备发送传感器数据流启动命令
 * 3. Bridge 注册 onData 监听器，解析串口接收到的传感器数据
 * 4. 解析后的数据通过 hw.sensor.data Emitter 推送到渲染进程
 * 5. 渲染进程调用 unsubscribe 时，停止监听并清理资源
 */

import { ipcBridge } from '../../common';
import { serviceRegistry } from '../../services/types';
import type { SerialBridge, Disposable } from '../../services/serial-bridge';
import type { SensorDataPush, SubscribeRequest, HistoryRequest } from '../../common/hwTypes';
import { getDatabase } from '@process/database';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const LOG_PREFIX = '[HwSensorBridge]';

/** Default sensor polling interval in milliseconds */
const DEFAULT_INTERVAL_MS = 2000;

/** Serial command to start sensor data streaming (ESP32 firmware protocol) */
const CMD_SENSOR_START = 'SENSOR_START';

/** Serial command to stop sensor data streaming */
const CMD_SENSOR_STOP = 'SENSOR_STOP';

/** Default limit for history queries */
const DEFAULT_HISTORY_LIMIT = 1000;

// ---------------------------------------------------------------------------
// Subscription State
// ---------------------------------------------------------------------------

/** Internal state for an active sensor subscription */
interface SensorSubscription {
  /** Unique subscription identifier */
  subscriptionId: string;
  /** Device ID being monitored */
  deviceId: string;
  /** Serial port path the device is connected to */
  port: string;
  /** Disposable handle for the serial data listener */
  dataDisposable: Disposable;
  /** Interval timer for periodic sensor polling (if applicable) */
  pollTimer: ReturnType<typeof setInterval> | null;
  /** Incoming data buffer for accumulating partial serial messages */
  buffer: string;
}

/** Active subscriptions, keyed by subscriptionId */
const activeSubscriptions = new Map<string, SensorSubscription>();

/** Counter for generating unique subscription IDs */
let subscriptionCounter = 0;

// ---------------------------------------------------------------------------
// Internal Helpers
// ---------------------------------------------------------------------------

/**
 * Generate a unique subscription ID.
 *
 * Format: "sensor-sub-{timestamp}-{counter}" to ensure uniqueness
 * even across rapid successive subscribe calls.
 */
function generateSubscriptionId(): string {
  subscriptionCounter++;
  return `sensor-sub-${Date.now()}-${subscriptionCounter}`;
}

/**
 * Resolve the serial port path for a given device ID.
 *
 * Scans available serial ports via SerialBridge and matches by
 * port path or known vendor/product ID associations.
 *
 * @param serialBridge - SerialBridge service instance
 * @param deviceId - Device identifier (may be a port path or logical ID)
 * @returns The serial port path, or null if the device is not found
 */
async function resolveDevicePort(serialBridge: SerialBridge, deviceId: string): Promise<string | null> {
  // If deviceId looks like a port path (e.g. "COM3", "/dev/ttyUSB0"), use it directly
  if (deviceId.startsWith('COM') || deviceId.startsWith('/dev/')) {
    return deviceId;
  }

  // Otherwise, scan available ports and try to match
  const ports = await serialBridge.listPorts();
  for (const port of ports) {
    // Match by serial number or path
    if (port.serialNumber === deviceId || port.path === deviceId) {
      return port.path;
    }
  }

  return null;
}

/**
 * Parse a raw serial data line into a SensorDataPush object.
 *
 * Expected firmware data format (JSON per line):
 *   {"deviceId":"...","moduleId":"...","readings":{"temp":25.3,"hum":60},"quality":"normal","ts":1700000000000}
 *
 * Falls back to a simple key=value parsing if JSON parse fails.
 *
 * @param line - A complete line of serial data
 * @param deviceId - The device ID for attribution
 * @returns Parsed SensorDataPush, or null if the line is not sensor data
 */
function parseSensorData(line: string, deviceId: string): SensorDataPush | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  try {
    // Attempt JSON parsing (preferred firmware format)
    const parsed = JSON.parse(trimmed);

    // Validate required fields
    if (parsed.readings && typeof parsed.readings === 'object') {
      return {
        deviceId: parsed.deviceId || deviceId,
        moduleId: parsed.moduleId ?? undefined,
        moduleName: parsed.moduleName ?? undefined,
        readings: parsed.readings,
        quality: parsed.quality || 'normal',
        timestamp: parsed.ts || parsed.timestamp || Date.now(),
      };
    }
  } catch {
    // JSON parse failed - try simple key=value format
    // e.g., "SENSOR:temp=25.3,hum=60,quality=normal"
    if (trimmed.startsWith('SENSOR:')) {
      const payload = trimmed.substring('SENSOR:'.length);
      const readings: Record<string, number> = {};
      let quality: SensorDataPush['quality'] = 'normal';

      const pairs = payload.split(',');
      for (const pair of pairs) {
        const [key, value] = pair.split('=');
        if (!key || value === undefined) continue;

        if (key === 'quality') {
          quality = (value as SensorDataPush['quality']) || 'normal';
        } else {
          const numValue = parseFloat(value);
          if (!isNaN(numValue)) {
            readings[key] = numValue;
          }
        }
      }

      if (Object.keys(readings).length > 0) {
        return {
          deviceId,
          readings,
          quality,
          timestamp: Date.now(),
        };
      }
    }
  }

  return null;
}

/**
 * Stop and clean up a sensor subscription.
 *
 * @param subscriptionId - The subscription to stop
 * @param serialBridge - SerialBridge service instance (for sending stop command)
 */
async function stopSubscription(subscriptionId: string, serialBridge: SerialBridge): Promise<void> {
  const sub = activeSubscriptions.get(subscriptionId);
  if (!sub) return;

  // Stop the polling timer if active
  if (sub.pollTimer) {
    clearInterval(sub.pollTimer);
    sub.pollTimer = null;
  }

  // Unsubscribe from serial data
  sub.dataDisposable.dispose();

  // Send stop command to device (best effort, don't fail if port is already closed)
  try {
    await serialBridge.write(sub.port, `${CMD_SENSOR_STOP}\n`);
  } catch (err) {
    console.warn(`${LOG_PREFIX} Failed to send stop command for subscription ${subscriptionId}:`, err);
  }

  activeSubscriptions.delete(subscriptionId);
  console.log(`${LOG_PREFIX} Subscription ${subscriptionId} stopped for device ${sub.deviceId}`);
}

// ---------------------------------------------------------------------------
// Bridge Initialization
// ---------------------------------------------------------------------------

/**
 * Initialize the HW Sensor IPC bridge.
 *
 * Registers providers for subscribe, unsubscribe, and history channels,
 * and sets up the real-time data emitter pipeline.
 */
export function initHwSensorBridge(): void {
  // ---------- IPC-08: hw.sensor.subscribe ----------
  ipcBridge.hwSensor.subscribe.provider(async (req: SubscribeRequest) => {
    const { deviceId, interval } = req;
    const effectiveInterval = interval ?? DEFAULT_INTERVAL_MS;

    console.log(`${LOG_PREFIX} Subscribe request: deviceId=${deviceId}, interval=${effectiveInterval}ms`);

    try {
      const serialBridge = serviceRegistry.get<SerialBridge>('serial-bridge');

      // Resolve the serial port for this device
      const port = await resolveDevicePort(serialBridge, deviceId);
      if (!port) {
        console.error(`${LOG_PREFIX} Device not found: ${deviceId}`);
        return { subscriptionId: '', success: false };
      }

      // Ensure the port is open (open if not already)
      const status = serialBridge.getStatus();
      if (!status.has(port) || status.get(port) !== 'open') {
        await serialBridge.open(port, { baudRate: 115200 });
      }

      const subscriptionId = generateSubscriptionId();

      // Create a data buffer for accumulating partial lines
      let buffer = '';

      // Register a data listener on the serial port
      const dataDisposable = serialBridge.onData(port, (data: Buffer) => {
        buffer += data.toString('utf-8');

        // Process complete lines (delimited by newline)
        const lines = buffer.split('\n');
        // Keep the last incomplete segment in the buffer
        buffer = lines.pop() || '';

        for (const line of lines) {
          const sensorData = parseSensorData(line, deviceId);
          if (sensorData) {
            // IPC-09: Push real-time sensor data to renderer
            ipcBridge.hwSensor.data.emit(sensorData);
          }
        }
      });

      // Send the sensor start command to the device
      await serialBridge.write(port, `${CMD_SENSOR_START} ${effectiveInterval}\n`);

      // Store the subscription state
      const subscription: SensorSubscription = {
        subscriptionId,
        deviceId,
        port,
        dataDisposable,
        pollTimer: null,
        buffer: '',
      };

      activeSubscriptions.set(subscriptionId, subscription);

      console.log(`${LOG_PREFIX} Subscription ${subscriptionId} started for device ${deviceId} on port ${port}`);

      return { subscriptionId, success: true };
    } catch (error) {
      console.error(`${LOG_PREFIX} Subscribe failed for device ${deviceId}:`, error);
      return { subscriptionId: '', success: false };
    }
  });

  // ---------- hw.sensor.unsubscribe ----------
  ipcBridge.hwSensor.unsubscribe.provider(async (subscriptionId: string) => {
    console.log(`${LOG_PREFIX} Unsubscribe request: subscriptionId=${subscriptionId}`);

    try {
      const serialBridge = serviceRegistry.get<SerialBridge>('serial-bridge');
      await stopSubscription(subscriptionId, serialBridge);
    } catch (error) {
      console.error(`${LOG_PREFIX} Unsubscribe failed for ${subscriptionId}:`, error);
    }
  });

  // ---------- IPC-10: hw.sensor.history ----------
  ipcBridge.hwSensor.history.provider(async (req: HistoryRequest) => {
    const { deviceId, moduleId, startTime, endTime, limit } = req;
    const effectiveLimit = limit ?? DEFAULT_HISTORY_LIMIT;

    console.log(`${LOG_PREFIX} History request: deviceId=${deviceId}, moduleId=${moduleId ?? 'all'}, ` + `range=[${startTime}, ${endTime}], limit=${effectiveLimit}`);

    try {
      const db = getDatabase();

      // Query the sensor_data table
      // The table schema: device_id, module_id, readings (JSON), timestamp
      let sql = `
        SELECT readings, timestamp
        FROM sensor_data
        WHERE device_id = ? AND timestamp >= ? AND timestamp <= ?
      `;
      const params: (string | number)[] = [deviceId, startTime, endTime];

      if (moduleId) {
        sql += ' AND module_id = ?';
        params.push(moduleId);
      }

      sql += ' ORDER BY timestamp DESC LIMIT ?';
      params.push(effectiveLimit);

      // Count total matching records (for pagination metadata)
      let countSql = `
        SELECT COUNT(*) as total
        FROM sensor_data
        WHERE device_id = ? AND timestamp >= ? AND timestamp <= ?
      `;
      const countParams: (string | number)[] = [deviceId, startTime, endTime];

      if (moduleId) {
        countSql += ' AND module_id = ?';
        countParams.push(moduleId);
      }

      // Execute queries using the raw db handle
      // Note: AionUIDatabase wraps better-sqlite3 but does not expose raw prepare().
      // We access the underlying db via a safe pattern: if sensor_data table does not
      // yet exist (Phase 2 pending), we return empty results gracefully.
      const dbAny = db as any;
      const innerDb = dbAny.db;

      if (!innerDb) {
        console.warn(`${LOG_PREFIX} Database internal handle not available, returning empty history`);
        return { data: [], total: 0 };
      }

      // Check if sensor_data table exists
      const tableCheck = innerDb.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='sensor_data'").get();

      if (!tableCheck) {
        console.warn(`${LOG_PREFIX} sensor_data table does not exist yet, returning empty history`);
        return { data: [], total: 0 };
      }

      const rows = innerDb.prepare(sql).all(...params) as Array<{
        readings: string;
        timestamp: number;
      }>;

      const countRow = innerDb.prepare(countSql).get(...countParams) as { total: number };

      const data = rows.map((row) => ({
        readings: typeof row.readings === 'string' ? JSON.parse(row.readings) : row.readings,
        timestamp: row.timestamp,
      }));

      return { data, total: countRow.total };
    } catch (error) {
      console.error(`${LOG_PREFIX} History query failed:`, error);
      return { data: [], total: 0 };
    }
  });

  console.log(`${LOG_PREFIX} Initialized (subscribe + unsubscribe + history + data emitter)`);
}
