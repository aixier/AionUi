/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - DeviceEventMessage
 * @mda CIM: UC-02 -> PIM: DE-04 -> PSM: RC-01 DeviceEventMessage -> CODE: 本文件
 *
 * 设备事件系统消息组件
 * 在对话中以居中系统消息样式渲染设备事件（发现、上线、离线等）。
 * 类似聊天中的日期分隔符，紧凑、不侵入对话流。
 */

import type { DeviceEvent } from '@/common/hwTypes';
import { Space, Typography } from '@arco-design/web-react';
import { Computer, CheckOne, CloseOne, Attention, LinkCloud } from '@icon-park/react';
import React, { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';

const { Text } = Typography;

/** DeviceEventMessage 组件属性 */
interface DeviceEventMessageProps {
  /** 设备事件数据 */
  event: DeviceEvent;
  /** 事件时间戳（Unix ms） */
  timestamp: number;
}

/** 事件类型到显示信息的映射 */
interface EventDisplayInfo {
  /** 显示标签 */
  label: string;
  /** 图标组件 */
  icon: React.ReactNode;
  /** 主题色（CSS 变量） */
  color: string;
}

/**
 * 根据事件类型获取显示信息（图标、标签、颜色）
 */
const getEventDisplayInfo = (type: DeviceEvent['type']): EventDisplayInfo => {
  switch (type) {
    case 'discovered':
      return {
        label: '发现新设备',
        icon: <Computer theme='outline' size='14' fill='var(--color-primary)' />,
        color: 'var(--color-primary)',
      };
    case 'online':
      return {
        label: '设备上线',
        icon: <CheckOne theme='outline' size='14' fill='rgb(var(--green-6))' />,
        color: 'rgb(var(--green-6))',
      };
    case 'offline':
      return {
        label: '设备离线',
        icon: <CloseOne theme='outline' size='14' fill='rgb(var(--orange-6))' />,
        color: 'rgb(var(--orange-6))',
      };
    case 'disconnected':
      return {
        label: '设备断开',
        icon: <Attention theme='outline' size='14' fill='rgb(var(--red-6))' />,
        color: 'rgb(var(--red-6))',
      };
    case 'module_found':
      return {
        label: '发现模块',
        icon: <LinkCloud theme='outline' size='14' fill='var(--color-primary)' />,
        color: 'var(--color-primary)',
      };
    default:
      return {
        label: '设备事件',
        icon: <Computer theme='outline' size='14' fill='var(--color-text-3)' />,
        color: 'var(--color-text-3)',
      };
  }
};

/**
 * 格式化时间戳为 HH:mm 格式
 */
const formatTime = (ts: number): string => {
  const date = new Date(ts);
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
};

/**
 * 从事件数据中提取设备名称
 */
const getDeviceName = (event: DeviceEvent): string => {
  if (event.data?.name) return event.data.name as string;
  if (event.data?.deviceName) return event.data.deviceName as string;
  if (event.data?.model) return event.data.model as string;
  if (event.deviceId) return event.deviceId;
  if (event.port) return event.port;
  return '未知设备';
};

/**
 * DeviceEventMessage - 设备事件系统消息
 *
 * 以居中、紧凑的系统消息样式在对话流中展示设备事件。
 * - 不同事件类型使用不同图标和颜色
 * - 显示设备名称、事件类型和时间
 * - "discovered" 事件包含"查看设备"链接，跳转到 /device 页面
 */
const DeviceEventMessage: React.FC<DeviceEventMessageProps> = ({ event, timestamp }) => {
  const navigate = useNavigate();

  const displayInfo = useMemo(() => getEventDisplayInfo(event.type), [event.type]);
  const deviceName = useMemo(() => getDeviceName(event), [event]);
  const timeStr = useMemo(() => formatTime(timestamp), [timestamp]);

  /** 点击"查看设备"链接，导航到设备管理页 */
  const handleViewDevice = () => {
    void Promise.resolve(navigate('/device')).catch((error) => {
      console.error('Navigate to device page failed:', error);
    });
  };

  return (
    <div className='flex justify-center items-center py-6px px-16px my-4px'>
      <div className='inline-flex items-center gap-6px px-12px py-4px rounded-full' style={{ backgroundColor: 'var(--color-bg-2)' }}>
        <Space size={4} align='center'>
          {/* 事件图标 */}
          {displayInfo.icon}

          {/* 事件标签 */}
          <Text style={{ fontSize: 12, color: displayInfo.color, fontWeight: 500 }}>{displayInfo.label}</Text>

          {/* 分隔点 */}
          <Text type='secondary' style={{ fontSize: 12 }}>
            ·
          </Text>

          {/* 设备名称 */}
          <Text type='secondary' style={{ fontSize: 12 }}>
            {deviceName}
          </Text>

          {/* 时间 */}
          <Text type='secondary' style={{ fontSize: 12, opacity: 0.6 }}>
            {timeStr}
          </Text>

          {/* "discovered" 事件的快捷链接 */}
          {event.type === 'discovered' && (
            <>
              <Text type='secondary' style={{ fontSize: 12 }}>
                ·
              </Text>
              <Text
                style={{
                  fontSize: 12,
                  color: 'var(--color-primary)',
                  cursor: 'pointer',
                }}
                onClick={handleViewDevice}
              >
                查看设备
              </Text>
            </>
          )}
        </Space>
      </div>
    </div>
  );
};

export default DeviceEventMessage;
