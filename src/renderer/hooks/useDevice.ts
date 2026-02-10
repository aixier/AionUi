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
 * 传感器模块等信息，以及切换设备、刷新、设备注册/移除、
 * 发现通知管理、配网向导和串口监视器等操作。
 *
 * 使用方式：
 * ```ts
 * const {
 *   devices, activeDevice, isConnected, switchDevice, refreshDevice, sensorModules,
 *   pendingDiscoveries, registerDevice, removeDevice, dismissDiscovery,
 *   wizardState, openWizard, closeWizard,
 *   serialMonitorState, openSerialMonitor, closeSerialMonitor,
 * } = useDevice();
 * ```
 */

import { useDeviceContext } from '@/renderer/context/DeviceContext';
import type { DeviceContextValue, BaseDevice, SensorModule, DiscoveredDeviceInfo } from '@/renderer/context/DeviceContext';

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

  /** 待处理的发现设备列表（未注册的新设备） */
  pendingDiscoveries: DiscoveredDeviceInfo[];
  /** 注册设备 — 调用 IPC 将发现的设备写入数据库，返回 deviceId 或 null */
  registerDevice: (port: string, chipModel: string, firmwareVersion?: string) => Promise<string | null>;
  /** 移除设备 — 调用 IPC 从数据库中删除设备记录 */
  removeDevice: (deviceId: string) => Promise<boolean>;
  /** 清除指定发现通知（从 pendingDiscoveries 中移除） */
  dismissDiscovery: (port: string) => void;
  /** 配网向导状态 */
  wizardState: {
    visible: boolean;
    targetDevice: { id: string; name: string; serialPort: string } | null;
  };
  /** 打开配网向导 */
  openWizard: (device: { id: string; name: string; serialPort: string }) => void;
  /** 关闭配网向导 */
  closeWizard: () => void;
  /** 串口监视器状态 */
  serialMonitorState: {
    visible: boolean;
    defaultPort?: string;
  };
  /** 打开串口监视器 */
  openSerialMonitor: (port?: string) => void;
  /** 关闭串口监视器 */
  closeSerialMonitor: () => void;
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
    // 基础设备状态
    devices: ctx.devices,
    activeDevice: ctx.activeDevice,
    isConnected: ctx.isConnected,
    sensorModules: ctx.sensorModules,
    switchDevice: ctx.switchDevice,
    refreshDevice: ctx.refreshDevice,

    // 设备发现与注册
    pendingDiscoveries: ctx.pendingDiscoveries,
    registerDevice: ctx.registerDevice,
    removeDevice: ctx.removeDevice,
    dismissDiscovery: ctx.dismissDiscovery,

    // 配网向导
    wizardState: ctx.wizardState,
    openWizard: ctx.openWizard,
    closeWizard: ctx.closeWizard,

    // 串口监视器
    serialMonitorState: ctx.serialMonitorState,
    openSerialMonitor: ctx.openSerialMonitor,
    closeSerialMonitor: ctx.closeSerialMonitor,
  };
}
