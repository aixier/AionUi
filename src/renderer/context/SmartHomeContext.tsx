/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module SmartHomeContext
 * @mda CIM: UC-08 智能家居 -> PIM: DS-07 SmartHomeService -> PSM: RC-04 SmartHomeContext -> CODE: 本文件
 *
 * 智能家居设备上下文 - 提供智能设备列表、扫描和控制能力。
 * 使用 ipcBridge.hwSmartHome 通道与主进程通信。
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ipcBridge } from '@/common';
import type { SmartProtocol } from '@/common/hwTypes';

/**
 * Smart device information
 * 智能设备信息（与 IPC-16 SmartDeviceListResponse.devices 对齐）
 */
export interface SmartDevice {
  id: string;
  name: string;
  protocol: SmartProtocol;
  status: 'discovered' | 'registered' | 'online' | 'offline';
  address: string;
  model?: string;
  capabilities: string[];
}

/**
 * Smart home context value interface
 * 智能家居上下文值接口
 */
export interface SmartHomeContextValue {
  /** 已注册智能设备列表 */
  devices: SmartDevice[];
  /** 是否正在扫描 */
  scanning: boolean;
  /** 扫描智能设备（可指定协议过滤） */
  scanDevices(protocols?: SmartProtocol[]): void;
  /** 注册智能设备 */
  registerDevice(device: SmartDevice): Promise<void>;
  /** 控制智能设备 */
  controlDevice(deviceId: string, action: string, params?: Record<string, unknown>): Promise<void>;
}

/**
 * Smart home context
 * 智能家居上下文
 */
const SmartHomeContext = createContext<SmartHomeContextValue | null>(null);

/**
 * Smart home context provider
 * 智能家居上下文提供者
 */
export const SmartHomeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [devices, setDevices] = useState<SmartDevice[]>([]);
  const [scanning, setScanning] = useState(false);

  // 初始化时加载已注册设备列表
  const loadDevices = useCallback(async () => {
    try {
      const response = await ipcBridge.hwSmartHome.list.invoke();
      setDevices(response.devices);
    } catch (error) {
      console.error('[SmartHomeContext] Failed to load devices:', error);
    }
  }, []);

  useEffect(() => {
    void loadDevices();
  }, [loadDevices]);

  // 监听智能家居事件（设备上线/离线/状态变化）
  useEffect(() => {
    const unsubscribe = ipcBridge.hwSmartHome.event.on(() => {
      // 收到事件时重新加载设备列表以获取最新状态
      void loadDevices();
    });
    return unsubscribe;
  }, [loadDevices]);

  // 扫描智能设备
  const scanDevices = useCallback((protocols?: SmartProtocol[]) => {
    setScanning(true);
    ipcBridge.hwSmartHome.scan
      .invoke({ protocols })
      .then((response) => {
        // 合并扫描结果：保留已注册设备状态，追加新发现设备
        setDevices((prev) => {
          const registeredIds = new Set(prev.filter((d) => d.status !== 'discovered').map((d) => d.id));
          const newDevices = response.devices.filter((d) => !registeredIds.has(d.id)).map((d) => ({ ...d, status: d.isRegistered ? ('registered' as const) : ('discovered' as const) }));
          const existing = prev.filter((d) => d.status !== 'discovered');
          return [...existing, ...newDevices];
        });
      })
      .catch((error) => {
        console.error('[SmartHomeContext] Scan failed:', error);
      })
      .finally(() => {
        setScanning(false);
      });
  }, []);

  // 注册智能设备
  const registerDevice = useCallback(
    async (device: SmartDevice) => {
      await ipcBridge.hwSmartHome.register.invoke({ deviceId: device.id, name: device.name });
      // 注册成功后重新加载列表
      await loadDevices();
    },
    [loadDevices]
  );

  // 控制智能设备
  const controlDevice = useCallback(async (deviceId: string, action: string, params?: Record<string, unknown>) => {
    await ipcBridge.hwSmartHome.control.invoke({ deviceId, action, params });
  }, []);

  const value = useMemo<SmartHomeContextValue>(
    () => ({
      devices,
      scanning,
      scanDevices,
      registerDevice,
      controlDevice,
    }),
    [devices, scanning, scanDevices, registerDevice, controlDevice]
  );

  return <SmartHomeContext.Provider value={value}>{children}</SmartHomeContext.Provider>;
};

/**
 * Hook to use smart home context
 * 使用智能家居上下文的 Hook
 * @throws {Error} 必须在 SmartHomeProvider 内使用
 */
export const useSmartHomeContext = (): SmartHomeContextValue => {
  const context = useContext(SmartHomeContext);
  if (!context) {
    throw new Error('useSmartHomeContext must be used within SmartHomeProvider');
  }
  return context;
};
