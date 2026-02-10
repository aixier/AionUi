/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module DeviceContext - 设备上下文
 * @mda CIM: UC-02/UC-04 → PIM: DM-01 BaseDevice → PSM: RC-02 DeviceContext → CODE: 本文件
 *
 * 提供设备列表、当前选中设备、传感器模块、连接状态等信息。
 * 通过 IPC Bridge 与主进程通信获取设备数据。
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ipcBridge } from '@/common';
import type { DeviceListResponse, StatusResponse, DeviceEvent } from '@/common/hwTypes';

// ==================== Types ====================

/** 基础设备信息（来自 IPC-03 设备列表） */
export interface BaseDevice {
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
}

/** 传感器模块信息（来自 IPC-04 设备状态） */
export interface SensorModule {
  id: string;
  name: string;
  type: string;
  status: string;
  battery: number;
  lastReading: Record<string, number>;
}

/** 设备上下文值接口 */
export interface DeviceContextValue {
  /** 所有已注册设备 */
  devices: BaseDevice[];
  /** 当前选中的设备 */
  activeDevice: BaseDevice | null;
  /** 当前设备的传感器模块列表 */
  sensorModules: SensorModule[];
  /** 当前设备是否在线 */
  isConnected: boolean;
  /** 切换当前选中设备 */
  switchDevice(deviceId: string): void;
  /** 刷新设备列表和状态 */
  refreshDevice(): void;
}

// ==================== Context ====================

/**
 * Device context
 * 设备上下文 - 提供设备管理相关的全局状态
 */
const DeviceContext = createContext<DeviceContextValue | null>(null);

// ==================== Provider ====================

/**
 * Device context provider
 * 设备上下文提供者 - 管理设备列表、选中设备、传感器模块状态
 */
export const DeviceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [devices, setDevices] = useState<BaseDevice[]>([]);
  const [activeDevice, setActiveDevice] = useState<BaseDevice | null>(null);
  const [sensorModules, setSensorModules] = useState<SensorModule[]>([]);
  const mountedRef = useRef(true);

  // 获取设备列表
  const fetchDeviceList = useCallback(async () => {
    try {
      const response: DeviceListResponse = await ipcBridge.hwDevice.list.invoke();
      if (!mountedRef.current) return;
      setDevices(response.devices);
    } catch (error) {
      console.error('[DeviceContext] Failed to fetch device list:', error);
    }
  }, []);

  // 获取指定设备的状态（含传感器模块）
  const fetchDeviceStatus = useCallback(async (deviceId: string) => {
    try {
      const response: StatusResponse = await ipcBridge.hwDevice.status.invoke({ deviceId });
      if (!mountedRef.current) return;
      setSensorModules(response.sensorModules);
    } catch (error) {
      console.error('[DeviceContext] Failed to fetch device status:', error);
      setSensorModules([]);
    }
  }, []);

  // 切换当前选中设备
  const switchDevice = useCallback(
    (deviceId: string) => {
      const device = devices.find((d) => d.id === deviceId) ?? null;
      setActiveDevice(device);
      if (device) {
        void fetchDeviceStatus(device.id);
      } else {
        setSensorModules([]);
      }
    },
    [devices, fetchDeviceStatus]
  );

  // 刷新设备列表和当前设备状态
  const refreshDevice = useCallback(() => {
    void fetchDeviceList();
    if (activeDevice) {
      void fetchDeviceStatus(activeDevice.id);
    }
  }, [fetchDeviceList, fetchDeviceStatus, activeDevice]);

  // 初始化：获取设备列表
  useEffect(() => {
    mountedRef.current = true;
    void fetchDeviceList();
    return () => {
      mountedRef.current = false;
    };
  }, [fetchDeviceList]);

  // 监听设备事件（上线/离线/发现等）
  useEffect(() => {
    const unsubscribe = ipcBridge.hwDevice.event.on((_event: DeviceEvent) => {
      // 设备状态变化时刷新列表
      void fetchDeviceList();
      // 如果事件涉及当前活动设备，刷新其状态
      if (activeDevice && _event.deviceId === activeDevice.id) {
        void fetchDeviceStatus(activeDevice.id);
      }
    });
    return () => {
      unsubscribe();
    };
  }, [fetchDeviceList, fetchDeviceStatus, activeDevice]);

  // 当前设备是否在线
  const isConnected = activeDevice?.status === 'online';

  const value = useMemo<DeviceContextValue>(
    () => ({
      devices,
      activeDevice,
      sensorModules,
      isConnected,
      switchDevice,
      refreshDevice,
    }),
    [devices, activeDevice, sensorModules, isConnected, switchDevice, refreshDevice]
  );

  return <DeviceContext.Provider value={value}>{children}</DeviceContext.Provider>;
};

// ==================== Hooks ====================

/**
 * Hook to use device context
 * 使用设备上下文的 Hook - 必须在 DeviceProvider 内使用
 */
export const useDeviceContext = (): DeviceContextValue => {
  const context = useContext(DeviceContext);
  if (!context) {
    throw new Error('useDeviceContext must be used within DeviceProvider');
  }
  return context;
};

/**
 * Hook to safely use device context (returns null if not in provider)
 * 安全使用设备上下文的 Hook（如果不在 provider 中则返回 null）
 */
export const useDeviceContextSafe = (): DeviceContextValue | null => {
  return useContext(DeviceContext);
};
