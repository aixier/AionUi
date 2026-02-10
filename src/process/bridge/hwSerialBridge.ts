/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - Serial Monitor Bridge
 * @mda CIM: UC-05 串口监视器 -> PIM: DS-05 -> PSM: IPC hw.serial.* -> CODE: 本文件
 *
 * 串口监视器 IPC 桥接：连接渲染进程的串口监视器操作请求到主进程的 SerialBridge 服务。
 * 与设备管理 IPC（hwDeviceBridge.ts）分离，职责单一。
 *
 * Provider 通道（请求-响应）：
 * - hw.serial.open  — 打开串口连接（先检查 SerialLockManager，再调用 SerialBridge.open）
 * - hw.serial.close — 关闭串口连接（释放锁 + 清理 data listener）
 * - hw.serial.write — 向串口写入数据
 *
 * Emitter 通道（事件推送）：
 * - hw.serial.data  — 串口数据事件流（通过 SerialBridge.onData 转发到渲染进程）
 */

import { ipcBridge } from '../../common';
import type { SerialOpenRequest, SerialOpenResponse, SerialCloseRequest, SerialCloseResponse, SerialWriteRequest, SerialWriteResponse } from '../../common/hwTypes';
import { serviceRegistry } from '../../services/types';
import type { SerialBridge, Disposable } from '../../services/serial-bridge';
import { SerialErrorCode } from '../../services/serial-bridge';
import { serialLockManager } from '../../services/serial-lock-manager';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const LOG_PREFIX = '[HwSerialBridge]';

// ---------------------------------------------------------------------------
// Error Mapping
// ---------------------------------------------------------------------------

/**
 * 将底层串口错误映射为用户友好的中文错误消息。
 *
 * 根据错误的 code（SerialError）或 message 内容判断具体原因：
 * - 串口被其他程序占用（EACCES / Access denied / SERIAL_PORT_BUSY）
 * - 串口不存在 / 设备未连接（ENOENT / not found / SERIAL_PORT_NOT_FOUND）
 * - 读取超时（SERIAL_READ_TIMEOUT / timeout）
 * - 锁冲突（已被 SerialLockManager 锁定）
 *
 * @param error - 捕获到的错误（可能是 SerialError、Error 或其他类型）
 * @param port - 串口路径，用于错误消息中的占位
 * @returns 用户友好的中文错误消息
 */
export function mapSerialError(error: unknown, port: string): string {
  // 提取 error code 和 message
  const code = isSerialError(error) ? error.code : getErrorCode(error);
  const message = error instanceof Error ? error.message : String(error);

  // 1. 串口被其他程序占用（如 Arduino IDE）
  if (code === SerialErrorCode.SERIAL_PORT_BUSY || code === 'EACCES' || /access denied/i.test(message) || /busy/i.test(message) || /EACCES/i.test(message)) {
    return `${port} 被其他程序占用`;
  }

  // 2. 串口不存在（设备未连接）
  if (code === SerialErrorCode.SERIAL_PORT_NOT_FOUND || code === 'ENOENT' || /not found/i.test(message) || /no such file/i.test(message) || /ENOENT/i.test(message)) {
    return '设备未找到，请检查 USB 连接';
  }

  // 3. 读取超时（设备无响应）
  if (code === SerialErrorCode.SERIAL_READ_TIMEOUT || /timeout/i.test(message)) {
    // 尝试从错误消息中提取超时秒数
    const timeoutMs = extractTimeoutMs(message);
    const timeoutSec = timeoutMs !== null ? Math.round(timeoutMs / 1000) : 5;
    return `设备无响应（超时 ${timeoutSec} 秒）`;
  }

  // 4. 默认：返回原始错误消息（加上串口路径上下文）
  return `打开串口失败: ${message}`;
}

/**
 * 检查错误是否为 SerialError（带有 code 属性）
 */
function isSerialError(error: unknown): error is { code: string; message: string } {
  return error instanceof Error && 'code' in error && typeof (error as any).code === 'string';
}

/**
 * 尝试从普通 Error 或 NodeJS 系统错误中提取 error code
 */
function getErrorCode(error: unknown): string | null {
  if (error && typeof error === 'object' && 'code' in error) {
    return String((error as any).code);
  }
  return null;
}

/**
 * 从错误消息中提取超时毫秒数
 *
 * 匹配形如 "timeout on port COM15 after 5000ms" 或 "超时 15000ms" 的模式。
 * 返回 null 如果无法提取。
 */
function extractTimeoutMs(message: string): number | null {
  const match = message.match(/(\d+)\s*ms/i);
  if (match) {
    const ms = parseInt(match[1], 10);
    return isNaN(ms) ? null : ms;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Active Monitor State
// ---------------------------------------------------------------------------

/**
 * 活跃的串口监视器连接映射表：串口路径 -> data listener 的 Disposable 句柄。
 *
 * 用于管理每个串口监视器连接的 onData 监听器生命周期。
 * 当连接关闭或设备断开时，通过 Disposable.dispose() 清理监听器。
 */
const activeMonitorPorts = new Map<string, Disposable>();

// ---------------------------------------------------------------------------
// Bridge Initialization
// ---------------------------------------------------------------------------

/**
 * 初始化串口监视器 IPC 桥接
 *
 * 注册 3 个 Provider 通道和 1 个 Emitter 通道：
 * - hw.serial.open:  打开串口监视器连接
 * - hw.serial.close: 关闭串口监视器连接
 * - hw.serial.write: 向串口发送数据
 * - hw.serial.data:  串口数据事件流（通过 SerialBridge.onData 转发）
 *
 * 必须在 ServiceRegistry 初始化完成后调用，以确保
 * SerialBridge 服务可用。
 */
export function initHwSerialBridge(): void {
  // -------------------------------------------------------------------------
  // hw.serial.open — 打开串口监视器连接
  // -------------------------------------------------------------------------
  ipcBridge.hwSerial.open.provider(async (req: SerialOpenRequest): Promise<SerialOpenResponse> => {
    console.log(`${LOG_PREFIX} open called for port=${req.port}, baudRate=${req.baudRate}`);

    // 1. 检查该端口是否已有串口监视器连接
    if (activeMonitorPorts.has(req.port)) {
      console.warn(`${LOG_PREFIX} Port ${req.port} already has an active monitor connection`);
      return { success: false, error: `串口 ${req.port} 监视器已打开` };
    }

    // 2. 检查串口是否被其他模块锁定（如 DeviceDetector 固件检测、配网操作）
    if (serialLockManager.isLocked(req.port)) {
      const lockInfo = serialLockManager.getLockInfo(req.port);
      const ownerDesc = lockInfo?.owner ?? '未知模块';
      console.warn(`${LOG_PREFIX} Port ${req.port} is locked by "${ownerDesc}"`);
      return { success: false, error: `串口被 ${ownerDesc} 占用，请稍后重试` };
    }

    // 3. 获取串口锁（标识为 serial-monitor）
    const acquired = serialLockManager.acquire(req.port, 'serial-monitor', '串口监视器连接');
    if (!acquired) {
      console.error(`${LOG_PREFIX} Failed to acquire lock on ${req.port}`);
      return { success: false, error: `无法获取串口 ${req.port} 的锁` };
    }

    // 4. 通过 SerialBridge 打开串口
    try {
      const serialBridge = serviceRegistry.get<SerialBridge>('serial-bridge');
      await serialBridge.open(req.port, { baudRate: req.baudRate });

      // 5. 注册 onData 监听器，将数据通过 IPC emitter 推送到渲染进程
      const dataSub = serialBridge.onData(req.port, (data: Buffer) => {
        ipcBridge.hwSerial.data.emit({
          port: req.port,
          data: data.toString('utf-8'),
          timestamp: Date.now(),
        });
      });

      // 6. 记录活跃连接
      activeMonitorPorts.set(req.port, dataSub);

      console.log(`${LOG_PREFIX} Serial monitor opened on ${req.port} at ${req.baudRate} baud`);
      return { success: true };
    } catch (error) {
      // 打开失败时释放锁
      serialLockManager.release(req.port, 'serial-monitor');

      // 将底层错误映射为用户友好的中文错误消息
      const friendlyMessage = mapSerialError(error, req.port);
      console.error(`${LOG_PREFIX} Failed to open serial port ${req.port}:`, error instanceof Error ? error.message : error);
      return { success: false, error: friendlyMessage };
    }
  });

  // -------------------------------------------------------------------------
  // hw.serial.close — 关闭串口监视器连接
  // -------------------------------------------------------------------------
  ipcBridge.hwSerial.close.provider(async (req: SerialCloseRequest): Promise<SerialCloseResponse> => {
    console.log(`${LOG_PREFIX} close called for port=${req.port}`);

    // 1. 清理 onData 监听器
    const dataSub = activeMonitorPorts.get(req.port);
    if (dataSub) {
      dataSub.dispose();
      activeMonitorPorts.delete(req.port);
    }

    // 2. 关闭串口连接
    try {
      const serialBridge = serviceRegistry.get<SerialBridge>('serial-bridge');
      await serialBridge.close(req.port);
    } catch (error) {
      // 关闭失败时仍然释放锁（端口可能已断开）
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`${LOG_PREFIX} Error closing serial port ${req.port} (may already be disconnected):`, message);
    }

    // 3. 释放串口锁
    serialLockManager.release(req.port, 'serial-monitor');

    console.log(`${LOG_PREFIX} Serial monitor closed on ${req.port}`);
    return { success: true };
  });

  // -------------------------------------------------------------------------
  // hw.serial.write — 向串口写入数据
  // -------------------------------------------------------------------------
  ipcBridge.hwSerial.write.provider(async (req: SerialWriteRequest): Promise<SerialWriteResponse> => {
    // 检查该端口是否有活跃的监视器连接
    if (!activeMonitorPorts.has(req.port)) {
      console.warn(`${LOG_PREFIX} write called but port ${req.port} has no active monitor connection`);
      return { success: false, error: `串口 ${req.port} 未连接` };
    }

    try {
      const serialBridge = serviceRegistry.get<SerialBridge>('serial-bridge');
      await serialBridge.write(req.port, req.data);
      return { success: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`${LOG_PREFIX} write failed on port ${req.port}:`, message);
      return { success: false, error: `命令发送失败: ${message}` };
    }
  });

  // -------------------------------------------------------------------------
  // 设备断开处理：监听 SerialBridge 的设备变化事件
  // -------------------------------------------------------------------------
  setupDeviceDisconnectHandler();

  console.log(`${LOG_PREFIX} Serial monitor IPC bridge initialized`);
}

// ---------------------------------------------------------------------------
// Device Disconnect Handler
// ---------------------------------------------------------------------------

/**
 * 设置设备断开自动清理逻辑
 *
 * 当 USB 设备被拔出时，SerialBridge 的自动重连可能失败。
 * 此处监听 SerialBridge 的设备变化事件（type: 'remove'），
 * 如果被移除的串口有活跃的监视器连接，则：
 * 1. 向渲染进程 emit 系统消息（通知前端连接已断开）
 * 2. 清理 onData 监听器
 * 3. 释放串口锁
 *
 * 需求：5.12（设备拔出自动检测断开）、5.13（串口锁冲突安全）
 */
function setupDeviceDisconnectHandler(): void {
  try {
    const serialBridge = serviceRegistry.get<SerialBridge>('serial-bridge');

    serialBridge.onDeviceChange((event) => {
      if (event.type !== 'remove') {
        return;
      }

      const portPath = event.port.path;

      // 检查该端口是否有活跃的串口监视器连接
      const dataSub = activeMonitorPorts.get(portPath);
      if (!dataSub) {
        return; // 该端口没有串口监视器连接，无需处理
      }

      console.log(`${LOG_PREFIX} Device disconnected on monitored port ${portPath}, cleaning up`);

      // 1. 向渲染进程发送系统消息，通知连接已断开
      ipcBridge.hwSerial.data.emit({
        port: portPath,
        data: '\n[SYSTEM] 串口连接已断开\n',
        timestamp: Date.now(),
      });

      // 2. 清理 onData 监听器
      dataSub.dispose();
      activeMonitorPorts.delete(portPath);

      // 3. 释放串口锁
      serialLockManager.release(portPath, 'serial-monitor');

      console.log(`${LOG_PREFIX} Cleanup completed for disconnected port ${portPath}`);
    });

    console.log(`${LOG_PREFIX} Device disconnect handler registered`);
  } catch (error) {
    // SerialBridge 可能尚未注册（在 ServiceRegistry.initializeAll 之前调用）
    console.warn(`${LOG_PREFIX} Could not set up device disconnect handler (SerialBridge may not be registered yet):`, error instanceof Error ? error.message : error);
  }
}
