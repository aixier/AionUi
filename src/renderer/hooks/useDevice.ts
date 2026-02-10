/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module useDevice - 设备状态与操作 Hook
 * @mda CIM: UC-02/UC-04 → PIM: DM-01 → PSM: Hooks/useDevice → CODE: 本文件
 *
 * 对 DeviceContext 的便捷封装，提供设备列表、当前设备、连接状态、
 * 传感器模块等信息，以及切换设备和刷新操作。
 *
 * 使用方式：
 * ```ts
 * const { devices, activeDevice, isConnected, switchDevice, refreshDevice, sensorModules } = useDevice();
 * ```
 */

import { useDeviceContext } from '@/renderer/context/DeviceContext';
import type { DeviceContextValue, BaseDevice, SensorModule } from '@/renderer/context/DeviceContext';

/** useDevice 返回值接口 */
export interface UseDeviceReturn {
  /** 所有已注册设备列表 */
  devices: BaseDevice[];
  /** 当前选中的设备（未选中为 null） */
  activeDevice: BaseDevice | null;
  /** 当前设备是否在线 */
  isConnected: boolean;
  /** 当前设备的传感器模块列表 */
  sensorModules: SensorModule[];
  /** 切换当前选中设备 */
  switchDevice: (deviceId: string) => void;
  /** 刷新设备列表和当前设备状态 */
  refreshDevice: () => void;
}

/**
 * 设备状态与操作 Hook
 *
 * 对 DeviceContext 的薄封装，提供组件级便捷访问。
 * 必须在 DeviceProvider 内使用，否则抛出异常。
 */
export function useDevice(): UseDeviceReturn {
  const ctx: DeviceContextValue = useDeviceContext();

  return {
    devices: ctx.devices,
    activeDevice: ctx.activeDevice,
    isConnected: ctx.isConnected,
    sensorModules: ctx.sensorModules,
    switchDevice: ctx.switchDevice,
    refreshDevice: ctx.refreshDevice,
  };
}
