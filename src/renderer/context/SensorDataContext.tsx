/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module SensorDataContext - 传感器数据上下文
 * @mda CIM: UC-04 查看数据 → PIM: DS-03 SensorDataService → PSM: RC-03 SensorDataContext → CODE: 本文件
 *
 * 提供传感器数据的实时流式订阅、最新数据快照和历史数据查询。
 * 通过 IPC Bridge 与主进程通信获取传感器数据推送。
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ipcBridge } from '@/common';
import type { SensorDataPush, HistoryRequest, HistoryResponse } from '@/common/hwTypes';

// ==================== Types ====================

/** 传感器数据条目 */
export interface SensorData {
  deviceId: string;
  moduleId?: string;
  moduleName?: string;
  readings: Record<string, number>;
  quality: 'normal' | 'abnormal' | 'expired';
  timestamp: number;
}

/** 时间范围（用于历史数据查询） */
export interface TimeRange {
  startTime: number; // Unix ms
  endTime: number; // Unix ms
  moduleId?: string;
  limit?: number; // 最大条数，默认 1000
}

/** 传感器数据上下文值接口 */
export interface SensorDataContextValue {
  /** 最新数据快照，key 为 moduleId 或 'base'（基座内置） */
  latestData: Map<string, SensorData>;
  /** 是否正在流式接收数据 */
  isStreaming: boolean;
  /** 订阅指定设备的传感器数据流 */
  subscribe(deviceId: string): void;
  /** 取消当前订阅 */
  unsubscribe(): void;
  /** 查询历史传感器数据 */
  getHistory(range: TimeRange): Promise<SensorData[]>;
}

// ==================== Context ====================

/**
 * Sensor data context
 * 传感器数据上下文 - 提供实时传感器数据流和历史查询
 */
const SensorDataContext = createContext<SensorDataContextValue | null>(null);

// ==================== Provider ====================

/**
 * Sensor data context provider
 * 传感器数据上下文提供者 - 管理传感器数据的订阅、推送和查询
 */
export const SensorDataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [latestData, setLatestData] = useState<Map<string, SensorData>>(new Map());
  const [isStreaming, setIsStreaming] = useState(false);
  const subscriptionIdRef = useRef<string | null>(null);
  const currentDeviceIdRef = useRef<string | null>(null);
  const mountedRef = useRef(true);

  // 订阅指定设备的传感器数据
  const subscribe = useCallback(async (deviceId: string) => {
    // 如果已有订阅，先取消
    if (subscriptionIdRef.current) {
      try {
        await ipcBridge.hwSensor.unsubscribe.invoke(subscriptionIdRef.current);
      } catch (error) {
        console.error('[SensorDataContext] Failed to unsubscribe previous:', error);
      }
      subscriptionIdRef.current = null;
    }

    // 重置数据
    setLatestData(new Map());
    currentDeviceIdRef.current = deviceId;

    try {
      const response = await ipcBridge.hwSensor.subscribe.invoke({ deviceId });
      if (!mountedRef.current) return;

      if (response.success) {
        subscriptionIdRef.current = response.subscriptionId;
        setIsStreaming(true);
      }
    } catch (error) {
      console.error('[SensorDataContext] Failed to subscribe:', error);
      setIsStreaming(false);
    }
  }, []);

  // 取消当前订阅
  const unsubscribe = useCallback(async () => {
    if (subscriptionIdRef.current) {
      try {
        await ipcBridge.hwSensor.unsubscribe.invoke(subscriptionIdRef.current);
      } catch (error) {
        console.error('[SensorDataContext] Failed to unsubscribe:', error);
      }
      subscriptionIdRef.current = null;
    }
    currentDeviceIdRef.current = null;
    setIsStreaming(false);
    setLatestData(new Map());
  }, []);

  // 查询历史数据
  const getHistory = useCallback(async (range: TimeRange): Promise<SensorData[]> => {
    if (!currentDeviceIdRef.current) return [];

    const request: HistoryRequest = {
      deviceId: currentDeviceIdRef.current,
      moduleId: range.moduleId,
      startTime: range.startTime,
      endTime: range.endTime,
      limit: range.limit,
    };

    try {
      const response: HistoryResponse = await ipcBridge.hwSensor.history.invoke(request);
      return response.data.map((item) => ({
        deviceId: currentDeviceIdRef.current!,
        readings: item.readings,
        quality: 'normal' as const,
        timestamp: item.timestamp,
      }));
    } catch (error) {
      console.error('[SensorDataContext] Failed to fetch history:', error);
      return [];
    }
  }, []);

  // 监听传感器数据推送
  useEffect(() => {
    const unsubscribeEvent = ipcBridge.hwSensor.data.on((data: SensorDataPush) => {
      // 仅处理当前订阅设备的数据
      if (data.deviceId !== currentDeviceIdRef.current) return;

      const sensorData: SensorData = {
        deviceId: data.deviceId,
        moduleId: data.moduleId,
        moduleName: data.moduleName,
        readings: data.readings,
        quality: data.quality,
        timestamp: data.timestamp,
      };

      // 更新最新数据快照，以 moduleId 为 key（基座内置用 'base'）
      const key = data.moduleId ?? 'base';
      setLatestData((prev) => {
        const next = new Map(prev);
        next.set(key, sensorData);
        return next;
      });
    });

    return () => {
      unsubscribeEvent();
    };
  }, []);

  // 组件卸载时清理订阅
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (subscriptionIdRef.current) {
        void ipcBridge.hwSensor.unsubscribe.invoke(subscriptionIdRef.current);
        subscriptionIdRef.current = null;
      }
    };
  }, []);

  const value = useMemo<SensorDataContextValue>(
    () => ({
      latestData,
      isStreaming,
      subscribe,
      unsubscribe,
      getHistory,
    }),
    [latestData, isStreaming, subscribe, unsubscribe, getHistory]
  );

  return <SensorDataContext.Provider value={value}>{children}</SensorDataContext.Provider>;
};

// ==================== Hooks ====================

/**
 * Hook to use sensor data context
 * 使用传感器数据上下文的 Hook - 必须在 SensorDataProvider 内使用
 */
export const useSensorDataContext = (): SensorDataContextValue => {
  const context = useContext(SensorDataContext);
  if (!context) {
    throw new Error('useSensorDataContext must be used within SensorDataProvider');
  }
  return context;
};

/**
 * Hook to safely use sensor data context (returns null if not in provider)
 * 安全使用传感器数据上下文的 Hook（如果不在 provider 中则返回 null）
 */
export const useSensorDataContextSafe = (): SensorDataContextValue | null => {
  return useContext(SensorDataContext);
};
