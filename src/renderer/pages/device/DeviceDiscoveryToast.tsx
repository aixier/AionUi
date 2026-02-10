/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - DeviceDiscoveryToast
 * @mda CIM: UC-02 -> PIM: DM-01 DiscoveredDeviceInfo -> PSM: RC-02 DevicePanel -> CODE: 本文件
 *
 * 设备发现通知组件
 * 当检测到新的未注册 ESP32 设备时，在界面右上角弹出 Notification 通知。
 * 通知中展示芯片型号、串口路径、USB 桥接芯片描述和固件版本，
 * 并根据固件状态提供"添加设备"或"烧录固件"按钮，以及"稍后处理"按钮。
 * 30 秒超时自动关闭。
 */

import { Button, Notification, Space, Typography } from '@arco-design/web-react';
import { Chip, PlugOne } from '@icon-park/react';
import React, { useEffect, useRef } from 'react';
import type { DiscoveredDeviceInfo } from '@/renderer/context/DeviceContext';

const { Text } = Typography;

/** 通知自动关闭超时时间（毫秒） */
const TOAST_TIMEOUT_MS = 30_000;

/** 通知 ID 前缀，用于标识设备发现通知 */
const NOTIFICATION_ID_PREFIX = 'device-discovery-';

export interface DeviceDiscoveryToastProps {
  /** 待处理的发现设备列表（来自 DeviceContext.pendingDiscoveries） */
  discoveries: DiscoveredDeviceInfo[];
  /** 点击"添加设备"回调（有固件的设备） */
  onAddDevice: (port: string) => void;
  /** 点击"烧录固件"回调（无固件的设备） */
  onFlashFirmware: (port: string) => void;
  /** 点击"稍后处理"或超时关闭回调 */
  onDismiss: (port: string) => void;
}

/**
 * 生成通知的唯一 ID
 * 使用端口路径作为标识，确保同一端口不会弹出重复通知
 */
function getNotificationId(port: string): string {
  return `${NOTIFICATION_ID_PREFIX}${port}`;
}

/**
 * 渲染单个设备发现通知的自定义内容
 */
function renderDiscoveryContent(device: DiscoveredDeviceInfo): React.ReactNode {
  return (
    <div className='flex flex-col gap-8px'>
      {/* 芯片型号 */}
      <div className='flex items-center gap-6px'>
        <Text type='secondary' style={{ fontSize: 12, minWidth: 72 }}>
          芯片型号
        </Text>
        <Text bold>{device.chipModel || '未知'}</Text>
      </div>

      {/* 串口路径 */}
      <div className='flex items-center gap-6px'>
        <Text type='secondary' style={{ fontSize: 12, minWidth: 72 }}>
          串口路径
        </Text>
        <Text code>{device.port}</Text>
      </div>

      {/* USB 桥接芯片描述 */}
      {device.bridgeDesc && (
        <div className='flex items-center gap-6px'>
          <Text type='secondary' style={{ fontSize: 12, minWidth: 72 }}>
            桥接芯片
          </Text>
          <Text>{device.bridgeDesc}</Text>
        </div>
      )}

      {/* 固件版本 */}
      <div className='flex items-center gap-6px'>
        <Text type='secondary' style={{ fontSize: 12, minWidth: 72 }}>
          固件版本
        </Text>
        {device.hasFirmware ? <Text style={{ color: 'rgb(var(--green-6))' }}>{device.firmwareVersion}</Text> : <Text type='warning'>未检测到 HW-OS</Text>}
      </div>
    </div>
  );
}

/**
 * 设备发现通知组件
 *
 * 使用 useEffect 监听 discoveries 数组变化，当有新设备加入时弹出 Arco Design Notification。
 * 每个通知根据设备固件状态显示不同的操作按钮：
 * - 有固件：显示"添加设备" + "稍后处理"
 * - 无固件：显示"烧录固件" + "稍后处理"
 *
 * 30 秒超时后自动关闭并调用 onDismiss。
 */
const DeviceDiscoveryToast: React.FC<DeviceDiscoveryToastProps> = ({ discoveries, onAddDevice, onFlashFirmware, onDismiss }) => {
  /**
   * 已弹出通知的端口集合，避免同一设备重复弹出。
   * 使用 ref 保持跨渲染稳定性，不触发重渲染。
   */
  const shownPortsRef = useRef<Set<string>>(new Set());

  /**
   * 超时定时器映射，用于在通知提前关闭时清理定时器。
   * key: port, value: setTimeout 返回的 timer ID
   */
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  /**
   * 关闭指定端口的通知并清理相关状态
   */
  const closeNotification = React.useCallback((port: string) => {
    const notificationId = getNotificationId(port);
    Notification.remove(notificationId);

    // 清理超时定时器
    const timer = timersRef.current.get(port);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(port);
    }

    // 从已弹出集合中移除，允许设备再次被发现时重新弹出
    shownPortsRef.current.delete(port);
  }, []);

  /**
   * 处理"添加设备"按钮点击
   */
  const handleAddDevice = React.useCallback(
    (port: string) => {
      closeNotification(port);
      onAddDevice(port);
    },
    [closeNotification, onAddDevice]
  );

  /**
   * 处理"烧录固件"按钮点击
   */
  const handleFlashFirmware = React.useCallback(
    (port: string) => {
      closeNotification(port);
      onFlashFirmware(port);
    },
    [closeNotification, onFlashFirmware]
  );

  /**
   * 处理"稍后处理"按钮点击或超时关闭
   */
  const handleDismiss = React.useCallback(
    (port: string) => {
      closeNotification(port);
      onDismiss(port);
    },
    [closeNotification, onDismiss]
  );

  /**
   * 监听 discoveries 数组变化，为新发现的设备弹出通知。
   * 只对尚未弹出过通知的端口触发新通知。
   */
  useEffect(() => {
    for (const device of discoveries) {
      // 跳过已弹出通知的设备
      if (shownPortsRef.current.has(device.port)) {
        continue;
      }

      // 标记为已弹出
      shownPortsRef.current.add(device.port);

      const notificationId = getNotificationId(device.port);

      // 弹出 Arco Design Notification
      Notification.info({
        id: notificationId,
        title: (
          <span className='flex items-center gap-8px'>
            <PlugOne theme='outline' size='18' fill='currentColor' />
            检测到新硬件设备
          </span>
        ),
        content: renderDiscoveryContent(device),
        // 禁用 Arco 内置的自动关闭，使用自定义超时管理
        duration: 0,
        closable: true,
        onClose: () => {
          handleDismiss(device.port);
        },
        btn: (
          <Space size='small'>
            {device.hasFirmware ? (
              <Button type='primary' size='small' icon={<Chip theme='outline' size='14' fill='currentColor' />} onClick={() => handleAddDevice(device.port)}>
                添加设备
              </Button>
            ) : (
              <Button type='primary' size='small' status='warning' onClick={() => handleFlashFirmware(device.port)}>
                烧录固件
              </Button>
            )}
            <Button size='small' onClick={() => handleDismiss(device.port)}>
              稍后处理
            </Button>
          </Space>
        ),
      });

      // 设置 30 秒超时自动关闭
      const timer = setTimeout(() => {
        timersRef.current.delete(device.port);
        handleDismiss(device.port);
      }, TOAST_TIMEOUT_MS);

      timersRef.current.set(device.port, timer);
    }
  }, [discoveries, handleAddDevice, handleFlashFirmware, handleDismiss]);

  /**
   * 清理：discoveries 中被移除的设备，关闭其对应的通知。
   * 例如当 DeviceContext.dismissDiscovery 被外部调用时，
   * 需要同步关闭已打开的通知。
   */
  useEffect(() => {
    const currentPorts = new Set(discoveries.map((d) => d.port));
    for (const port of shownPortsRef.current) {
      if (!currentPorts.has(port)) {
        closeNotification(port);
      }
    }
  }, [discoveries, closeNotification]);

  /**
   * 组件卸载时清理所有定时器和通知
   */
  useEffect(() => {
    return () => {
      for (const [port, timer] of timersRef.current.entries()) {
        clearTimeout(timer);
        Notification.remove(getNotificationId(port));
      }
      timersRef.current.clear();
      shownPortsRef.current.clear();
    };
  }, []);

  // 此组件不渲染可见 DOM，Notification 通过 Arco Design 的全局方法弹出
  return null;
};

export default DeviceDiscoveryToast;
