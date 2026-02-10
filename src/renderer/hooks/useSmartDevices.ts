/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module useSmartDevices - 智能设备 Hook
 * @mda CIM: UC-08 → PIM: DS-07 → PSM: Hooks/useSmartDevices → CODE: 本文件
 *
 * 对 SmartHomeContext 的便捷封装，提供智能设备列表、扫描状态、
 * 设备扫描/注册/控制等操作。
 *
 * 使用方式：
 * ```ts
 * const { devices, scanning, scanDevices, registerDevice, controlDevice } = useSmartDevices();
 * ```
 */

import { useSmartHomeContext } from '@/renderer/context/SmartHomeContext';
import type { SmartHomeContextValue, SmartDevice } from '@/renderer/context/SmartHomeContext';
import type { SmartProtocol } from '@/common/hwTypes';

/** useSmartDevices 返回值接口 */
export interface UseSmartDevicesReturn {
  /** 已注册智能设备列表 */
  devices: SmartDevice[];
  /** 是否正在扫描 */
  scanning: boolean;
  /** 扫描智能设备（可指定协议过滤） */
  scanDevices: (protocols?: SmartProtocol[]) => void;
  /** 注册智能设备 */
  registerDevice: (device: SmartDevice) => Promise<void>;
  /** 控制智能设备 */
  controlDevice: (deviceId: string, action: string, params?: Record<string, unknown>) => Promise<void>;
}

/**
 * 智能设备 Hook
 *
 * 对 SmartHomeContext 的薄封装，提供组件级便捷访问。
 * 必须在 SmartHomeProvider 内使用，否则抛出异常。
 */
export function useSmartDevices(): UseSmartDevicesReturn {
  const ctx: SmartHomeContextValue = useSmartHomeContext();

  return {
    devices: ctx.devices,
    scanning: ctx.scanning,
    scanDevices: ctx.scanDevices,
    registerDevice: ctx.registerDevice,
    controlDevice: ctx.controlDevice,
  };
}
