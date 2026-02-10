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
 *
 * 扩展：新增设备发现通知、设备注册/移除、配网向导状态、串口监视器状态。
 * 重构事件分发逻辑：按 event.type 分发处理，discovered 事件加入 pendingDiscoveries
 * 而非直接刷新列表，disconnected/online/registered/removed 等事件刷新列表。
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Notification } from '@arco-design/web-react';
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

/** 发现的待处理设备信息（尚未注册到数据库的新设备） */
export interface DiscoveredDeviceInfo {
  /** 串口路径，如 COM15 或 /dev/ttyUSB0 */
  port: string;
  /** 芯片型号，如 ESP32-S3 */
  chipModel: string;
  /** USB 桥接芯片描述，如 Espressif Native USB */
  bridgeDesc: string;
  /** 是否已烧录 HW-OS 固件 */
  hasFirmware: boolean;
  /** 固件版本号（仅在 hasFirmware 为 true 时存在） */
  firmwareVersion?: string;
  /** 发现时间戳（Unix ms） */
  timestamp: number;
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

  /** 待处理的发现设备列表（未注册的新设备，前端通知组件消费此数组） */
  pendingDiscoveries: DiscoveredDeviceInfo[];
  /** 注册设备 — 调用 IPC 将设备写入数据库，返回 deviceId 或 null */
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

// ==================== Context ====================

/**
 * Device context
 * 设备上下文 - 提供设备管理相关的全局状态
 */
const DeviceContext = createContext<DeviceContextValue | null>(null);

// ==================== Provider ====================

/**
 * Device context provider
 * 设备上下文提供者 - 管理设备列表、选中设备、传感器模块状态、
 * 设备发现通知、配网向导、串口监视器等全局设备管理状态
 */
export const DeviceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [devices, setDevices] = useState<BaseDevice[]>([]);
  const [activeDevice, setActiveDevice] = useState<BaseDevice | null>(null);
  const [sensorModules, setSensorModules] = useState<SensorModule[]>([]);
  const mountedRef = useRef(true);

  // 新增状态：待处理的发现设备列表
  const [pendingDiscoveries, setPendingDiscoveries] = useState<DiscoveredDeviceInfo[]>([]);

  // 新增状态：配网向导
  const [wizardState, setWizardState] = useState<{
    visible: boolean;
    targetDevice: { id: string; name: string; serialPort: string } | null;
  }>({
    visible: false,
    targetDevice: null,
  });

  // 新增状态：串口监视器
  const [serialMonitorState, setSerialMonitorState] = useState<{
    visible: boolean;
    defaultPort?: string;
  }>({
    visible: false,
  });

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

  // 注册设备 — 调用 IPC 将发现的设备写入数据库
  const registerDevice = useCallback(async (port: string, chipModel: string, firmwareVersion?: string): Promise<string | null> => {
    try {
      const response = await ipcBridge.hwDevice.register.invoke({
        port,
        chipModel,
        firmwareVersion,
      });
      if (response.success && response.deviceId) {
        // 注册成功后从 pendingDiscoveries 中移除对应设备
        setPendingDiscoveries((prev) => prev.filter((d) => d.port !== port));
        return response.deviceId;
      }
      console.error('[DeviceContext] Device registration failed:', response.error);
      return null;
    } catch (error) {
      console.error('[DeviceContext] Failed to register device:', error);
      return null;
    }
  }, []);

  // 移除设备 — 调用 IPC 从数据库中删除设备记录
  const removeDevice = useCallback(async (deviceId: string): Promise<boolean> => {
    try {
      const response = await ipcBridge.hwDevice.remove.invoke({ deviceId });
      if (response.success) {
        return true;
      }
      console.error('[DeviceContext] Device removal failed:', response.error);
      return false;
    } catch (error) {
      console.error('[DeviceContext] Failed to remove device:', error);
      return false;
    }
  }, []);

  // 清除指定发现通知
  const dismissDiscovery = useCallback((port: string) => {
    setPendingDiscoveries((prev) => prev.filter((d) => d.port !== port));
  }, []);

  // 打开配网向导
  const openWizard = useCallback((device: { id: string; name: string; serialPort: string }) => {
    setWizardState({ visible: true, targetDevice: device });
  }, []);

  // 关闭配网向导
  const closeWizard = useCallback(() => {
    setWizardState({ visible: false, targetDevice: null });
  }, []);

  // 打开串口监视器
  const openSerialMonitor = useCallback((port?: string) => {
    setSerialMonitorState({ visible: true, defaultPort: port });
  }, []);

  // 关闭串口监视器
  const closeSerialMonitor = useCallback(() => {
    setSerialMonitorState({ visible: false, defaultPort: undefined });
  }, []);

  // 显示设备断开的 3 秒短通知（需求 1.7）
  const showDisconnectNotification = useCallback((port: string, chipModel?: string) => {
    Notification.warning({
      id: `disconnect-${port}`,
      title: '设备已断开',
      content: `${chipModel ? chipModel + ' ' : ''}(${port}) 已断开连接`,
      duration: 3000,
      closable: true,
      style: { width: 320 },
    });
  }, []);

  // 初始化：获取设备列表
  useEffect(() => {
    mountedRef.current = true;
    void fetchDeviceList();
    return () => {
      mountedRef.current = false;
    };
  }, [fetchDeviceList]);

  // 监听设备事件 — 按 event.type 分发处理
  // discovered: 新设备 → 加入 pendingDiscoveries（前端通知组件会消费这个数组）
  // disconnected: 设备断开 → 刷新列表（DB 已由后端更新）
  // online/registered/removed: 状态变化 → 刷新列表
  // 其他: 兜底刷新列表
  useEffect(() => {
    const unsubscribe = ipcBridge.hwDevice.event.on((event: DeviceEvent) => {
      switch (event.type) {
        case 'discovered':
          // 新设备发现 → 加入待处理发现列表，由通知组件消费
          if (event.data && event.port) {
            setPendingDiscoveries((prev) => [
              ...prev,
              {
                port: event.port!,
                chipModel: (event.data.chipModel as string) ?? '',
                bridgeDesc: (event.data.bridgeDesc as string) ?? '',
                hasFirmware: (event.data.hasFirmware as boolean) ?? false,
                firmwareVersion: event.data.firmwareVersion as string | undefined,
                timestamp: event.timestamp,
              },
            ]);
          }
          break;

        case 'disconnected':
          // 设备断开 → 刷新列表（DB 状态已由后端更新为 offline）
          void fetchDeviceList();
          // 显示 3 秒断开通知（需求 1.7）
          showDisconnectNotification(event.port ?? '', event.data?.chipModel as string | undefined);
          break;

        case 'online':
        case 'registered':
        case 'removed':
          // 状态变化 → 刷新列表
          void fetchDeviceList();
          // 如果事件涉及当前活动设备，同步刷新其详细状态
          if (activeDevice && event.deviceId === activeDevice.id) {
            void fetchDeviceStatus(activeDevice.id);
          }
          break;

        default:
          // 其他事件类型（如 module_found、provision_progress 等）兜底刷新列表
          void fetchDeviceList();
      }
    });
    return () => {
      unsubscribe();
    };
  }, [fetchDeviceList, fetchDeviceStatus, activeDevice, showDisconnectNotification]);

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
      pendingDiscoveries,
      registerDevice,
      removeDevice,
      dismissDiscovery,
      wizardState,
      openWizard,
      closeWizard,
      serialMonitorState,
      openSerialMonitor,
      closeSerialMonitor,
    }),
    [devices, activeDevice, sensorModules, isConnected, switchDevice, refreshDevice, pendingDiscoveries, registerDevice, removeDevice, dismissDiscovery, wizardState, openWizard, closeWizard, serialMonitorState, openSerialMonitor, closeSerialMonitor]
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
