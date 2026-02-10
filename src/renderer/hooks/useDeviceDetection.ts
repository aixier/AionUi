/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module useDeviceDetection - USB 设备检测 Hook
 * @mda CIM: UC-02 → PIM: DS-02 → PSM: Hooks/useDeviceDetection → CODE: 本文件
 *
 * 监听 USB 设备插拔事件（通过 ipcBridge.hwDevice.event），
 * 维护已检测到的设备列表和检测状态。
 * 支持 onDeviceFound 回调，在发现新设备时触发。
 *
 * 使用方式：
 * ```ts
 * const { detectedDevices, isDetecting, onDeviceFound } = useDeviceDetection();
 * ```
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { ipcBridge } from '@/common';
import type { DeviceEvent } from '@/common/hwTypes';

/** 已检测到的设备信息 */
export interface DetectedDevice {
  port: string;
  deviceId?: string;
  type: DeviceEvent['type'];
  timestamp: number;
  data: Record<string, any>;
}

/** useDeviceDetection 返回值接口 */
export interface UseDeviceDetectionReturn {
  /** 已检测到的设备列表 */
  detectedDevices: DetectedDevice[];
  /** 是否正在检测（有活跃的监听） */
  isDetecting: boolean;
  /** 注册新设备发现回调（返回取消注册函数） */
  onDeviceFound: (callback: (device: DetectedDevice) => void) => () => void;
}

/**
 * USB 设备检测 Hook
 *
 * 直接监听 ipcBridge.hwDevice.event 事件，跟踪 USB 设备的
 * 插入/发现/上线/离线状态。与其他 Hook 不同，本 Hook 不依赖
 * Context，而是直接与 IPC Bridge 通信。
 */
export function useDeviceDetection(): UseDeviceDetectionReturn {
  const [detectedDevices, setDetectedDevices] = useState<DetectedDevice[]>([]);
  const [isDetecting, setIsDetecting] = useState(false);
  const callbacksRef = useRef<Set<(device: DetectedDevice) => void>>(new Set());

  // 注册设备发现回调
  const onDeviceFound = useCallback((callback: (device: DetectedDevice) => void): (() => void) => {
    callbacksRef.current.add(callback);
    return () => {
      callbacksRef.current.delete(callback);
    };
  }, []);

  // 监听 IPC 设备事件
  useEffect(() => {
    setIsDetecting(true);

    const unsubscribe = ipcBridge.hwDevice.event.on((event: DeviceEvent) => {
      const detected: DetectedDevice = {
        port: event.port ?? '',
        deviceId: event.deviceId,
        type: event.type,
        timestamp: event.timestamp,
        data: event.data,
      };

      // 更新检测列表（按 port 去重，保留最新事件）
      setDetectedDevices((prev) => {
        const key = detected.port || detected.deviceId || '';
        const filtered = prev.filter((d) => (d.port || d.deviceId || '') !== key);
        return [...filtered, detected];
      });

      // 发现新设备时触发回调
      if (event.type === 'discovered') {
        callbacksRef.current.forEach((cb) => cb(detected));
      }
    });

    return () => {
      unsubscribe();
      setIsDetecting(false);
    };
  }, []);

  return {
    detectedDevices,
    isDetecting,
    onDeviceFound,
  };
}
