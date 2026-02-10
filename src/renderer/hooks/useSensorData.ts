/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module useSensorData - 传感器数据 Hook
 * @mda CIM: UC-04 → PIM: DS-03 → PSM: Hooks/useSensorData → CODE: 本文件
 *
 * 对 SensorDataContext 的便捷封装，提供传感器实时数据快照、
 * 流式状态、订阅/取消订阅操作和历史数据查询。
 *
 * 使用方式：
 * ```ts
 * const { latestData, isStreaming, subscribe, unsubscribe, getHistory } = useSensorData();
 * ```
 */

import { useSensorDataContext } from '@/renderer/context/SensorDataContext';
import type { SensorDataContextValue, SensorData, TimeRange } from '@/renderer/context/SensorDataContext';

/** useSensorData 返回值接口 */
export interface UseSensorDataReturn {
  /** 最新数据快照，key 为 moduleId 或 'base'（基座内置） */
  latestData: Map<string, SensorData>;
  /** 是否正在流式接收数据 */
  isStreaming: boolean;
  /** 订阅指定设备的传感器数据流 */
  subscribe: (deviceId: string) => void;
  /** 取消当前订阅 */
  unsubscribe: () => void;
  /** 查询历史传感器数据 */
  getHistory: (range: TimeRange) => Promise<SensorData[]>;
}

/**
 * 传感器数据 Hook
 *
 * 对 SensorDataContext 的薄封装，提供组件级便捷访问。
 * 必须在 SensorDataProvider 内使用，否则抛出异常。
 */
export function useSensorData(): UseSensorDataReturn {
  const ctx: SensorDataContextValue = useSensorDataContext();

  return {
    latestData: ctx.latestData,
    isStreaming: ctx.isStreaming,
    subscribe: ctx.subscribe,
    unsubscribe: ctx.unsubscribe,
    getHistory: ctx.getHistory,
  };
}
