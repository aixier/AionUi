/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module DeviceNotification - 设备事件全局 Toast 通知组件
 * @mda CIM: UC-02 设备初始化 -> PIM: DE-04 DeviceDiscovered -> PSM: RC-10 DeviceNotification -> CODE: 本文件
 *
 * 全局监听 ipcBridge.hwDevice.event 事件，根据事件类型展示不同样式的 Toast 通知。
 * 事件类型：discovered（发现新设备）、online（设备上线）、offline（设备离线）、
 * disconnected（设备断开）、module_found（发现传感器模块）。
 *
 * 通知特性：
 * - 不同事件类型对应不同图标和通知样式（info/success/warning/error）
 * - discovered 事件包含"初始化"操作按钮，点击导航到设备初始化页
 * - 通知自动消失（5秒）
 * - 组件卸载时自动清理 IPC 事件监听
 */

import { Notification } from '@arco-design/web-react';
import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ipcBridge } from '@/common';
import type { DeviceEvent } from '@/common/hwTypes';

// ==================== Types ====================

/** 通知配置（根据设备事件类型映射） */
interface NotificationConfig {
  /** Arco Notification 类型 */
  type: 'info' | 'success' | 'warning' | 'error';
  /** 通知标题 */
  title: string;
  /** 通知图标 Unicode（用于标题前缀） */
  icon: string;
}

// ==================== Constants ====================

/** 通知自动消失时间（毫秒） */
const NOTIFICATION_DURATION = 5000;

/**
 * 设备事件类型到通知配置的映射
 * 每种事件类型对应不同的通知样式和标题
 */
const EVENT_CONFIG: Record<DeviceEvent['type'], NotificationConfig> = {
  discovered: {
    type: 'info',
    title: '发现新设备',
    icon: '\u{1F50C}', // plug emoji as text indicator
  },
  online: {
    type: 'success',
    title: '设备已上线',
    icon: '\u{2705}', // checkmark
  },
  offline: {
    type: 'warning',
    title: '设备已离线',
    icon: '\u{26A0}', // warning
  },
  disconnected: {
    type: 'error',
    title: '设备已断开',
    icon: '\u{274C}', // cross mark
  },
  module_found: {
    type: 'info',
    title: '发现传感器模块',
    icon: '\u{1F4E1}', // satellite antenna
  },
  registered: {
    type: 'success',
    title: '设备已注册',
    icon: '\u{2705}', // checkmark
  },
  removed: {
    type: 'warning',
    title: '设备已移除',
    icon: '\u{1F5D1}', // wastebasket
  },
  provision_progress: {
    type: 'info',
    title: '配网进度',
    icon: '\u{1F504}', // arrows counterclockwise
  },
};

// ==================== Helpers ====================

/**
 * 构建通知描述文本
 * 根据事件类型和数据生成人类可读的描述信息
 */
function buildDescription(event: DeviceEvent): string {
  const port = event.port ? `端口 ${event.port}` : '';
  const deviceId = event.deviceId ? `设备 ${event.deviceId}` : '';
  const model = event.data?.chipModel ?? event.data?.model ?? '';

  switch (event.type) {
    case 'discovered': {
      const parts = [model, port].filter(Boolean);
      return parts.length > 0 ? `检测到 ${parts.join(' - ')}` : '检测到新的 ESP32 设备';
    }
    case 'online':
      return deviceId ? `${deviceId} 已连接到网络` : '设备已连接到网络';
    case 'offline':
      return deviceId ? `${deviceId} 已断开网络连接` : '设备已断开网络连接';
    case 'disconnected':
      return port ? `${port} 的设备连接已断开` : '设备 USB 连接已断开';
    case 'module_found': {
      const moduleName = event.data?.moduleName ?? event.data?.type ?? '未知模块';
      return `发现新的传感器模块: ${moduleName}`;
    }
    default:
      return '设备状态发生变化';
  }
}

// ==================== Component ====================

/**
 * DeviceNotification - 设备事件全局 Toast 通知组件
 *
 * 该组件不渲染任何 DOM 元素，仅在挂载时通过 useEffect 订阅
 * ipcBridge.hwDevice.event IPC 事件，并通过 Arco Design Notification
 * API 弹出 Toast 通知。
 *
 * 需要放置在 Router 内部（使用 useNavigate），通常挂载在 Layout 层。
 */
const DeviceNotification: React.FC = () => {
  const navigate = useNavigate();

  useEffect(() => {
    const unsubscribe = ipcBridge.hwDevice.event.on((event: DeviceEvent) => {
      const config = EVENT_CONFIG[event.type];
      if (!config) return;

      const description = buildDescription(event);
      const notificationId = `hw-device-${event.type}-${event.timestamp}`;

      // 构建通知配置
      const notificationOptions: Parameters<typeof Notification.info>[0] = {
        id: notificationId,
        title: config.title,
        content: description,
        duration: NOTIFICATION_DURATION,
        closable: true,
        position: 'bottomRight',
      };

      // discovered 事件增加"初始化"操作按钮
      if (event.type === 'discovered') {
        notificationOptions.btn = (
          <button
            type='button'
            className='arco-btn arco-btn-primary arco-btn-size-small'
            onClick={() => {
              Notification.remove(notificationId);
              // 导航到设备管理页进行初始化
              void navigate('/device');
            }}
          >
            初始化
          </button>
        );
      }

      // 根据事件类型调用对应的 Notification 方法
      switch (config.type) {
        case 'success':
          Notification.success(notificationOptions);
          break;
        case 'warning':
          Notification.warning(notificationOptions);
          break;
        case 'error':
          Notification.error(notificationOptions);
          break;
        case 'info':
        default:
          Notification.info(notificationOptions);
          break;
      }
    });

    return () => {
      unsubscribe();
    };
  }, [navigate]);

  // 该组件不渲染任何可见 DOM 元素
  return null;
};

export default DeviceNotification;
