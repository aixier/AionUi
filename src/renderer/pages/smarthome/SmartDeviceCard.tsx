/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - SmartDeviceCard
 * @mda CIM: UC-06 智能家居 -> PIM: AS-06 SmartHomeService -> PSM: RC-04 SmartDeviceCard -> CODE: 本文件
 *
 * 单个智能设备卡片组件。
 * 展示协议图标、设备名称/型号、在线/离线状态徽标、
 * "注册" 按钮（发现状态设备）和控制按钮（已注册设备）。
 */

import { Badge, Button, Card, Space, Tag, Typography } from '@arco-design/web-react';
import React, { useCallback, useMemo, useState } from 'react';
import type { SmartDevice } from '@/renderer/context/SmartHomeContext';

const { Text } = Typography;

// ==================== Types ====================

interface SmartDeviceCardProps {
  /** 智能设备数据 */
  device: SmartDevice;
  /** 注册设备回调 */
  onRegister: (device: SmartDevice) => Promise<void>;
  /** 控制设备回调（action: 'power_on' | 'power_off'） */
  onControl: (deviceId: string, action: string) => Promise<void>;
}

// ==================== Constants ====================

/** 协议显示名称映射 */
const PROTOCOL_LABELS: Record<string, string> = {
  MIIO: 'Mi IoT',
  MQTT: 'MQTT',
  HOME_ASSISTANT: 'Home Assistant',
  SSDP: 'SSDP',
};

/** 协议标签颜色映射 */
const PROTOCOL_COLORS: Record<string, string> = {
  MIIO: 'orange',
  MQTT: 'purple',
  HOME_ASSISTANT: 'blue',
  SSDP: 'cyan',
};

// ==================== Helpers ====================

/**
 * 根据设备状态返回展示文案和对应的 Badge status
 */
function getStatusDisplay(status: SmartDevice['status']): {
  text: string;
  badgeStatus: 'success' | 'error' | 'warning' | 'default';
} {
  switch (status) {
    case 'online':
      return { text: '在线', badgeStatus: 'success' };
    case 'registered':
      return { text: '已注册', badgeStatus: 'warning' };
    case 'discovered':
      return { text: '已发现', badgeStatus: 'default' };
    case 'offline':
      return { text: '离线', badgeStatus: 'error' };
    default:
      return { text: '未知', badgeStatus: 'default' };
  }
}

// ==================== Component ====================

/**
 * 智能设备卡片
 * 对应 PSM-02 RC-04 SmartDeviceCard 设计。
 * 支持两种交互模式：
 * - discovered 状态：显示 "注册" 按钮
 * - registered/online/offline 状态：显示开/关控制按钮
 */
const SmartDeviceCard: React.FC<SmartDeviceCardProps> = ({ device, onRegister, onControl }) => {
  const [loading, setLoading] = useState(false);

  const statusDisplay = useMemo(() => getStatusDisplay(device.status), [device.status]);
  const protocolLabel = PROTOCOL_LABELS[device.protocol] ?? device.protocol;
  const protocolColor = PROTOCOL_COLORS[device.protocol] ?? 'gray';

  /** 是否为已发现但尚未注册的设备 */
  const isDiscovered = device.status === 'discovered';

  /** 是否可以控制（已注册且在线） */
  const canControl = device.status === 'online';

  /** 注册设备 */
  const handleRegister = useCallback(async () => {
    setLoading(true);
    try {
      await onRegister(device);
    } finally {
      setLoading(false);
    }
  }, [device, onRegister]);

  /** 控制设备开/关 */
  const handlePowerToggle = useCallback(async () => {
    setLoading(true);
    try {
      // 简单的开关切换逻辑：在线设备执行 power_off，其他执行 power_on
      const action = device.status === 'online' ? 'power_off' : 'power_on';
      await onControl(device.id, action);
    } finally {
      setLoading(false);
    }
  }, [device.id, device.status, onControl]);

  return (
    <Card hoverable style={{ height: '100%' }}>
      {/* 标题行：协议标签 + 状态徽标 */}
      <div className='flex items-center justify-between mb-12px'>
        <Tag size='small' color={protocolColor}>
          {protocolLabel}
        </Tag>
        <span className='flex items-center gap-4px'>
          <Badge status={statusDisplay.badgeStatus} />
          <Text type='secondary' style={{ fontSize: 12 }}>
            {statusDisplay.text}
          </Text>
        </span>
      </div>

      {/* 设备名称和型号 */}
      <div className='mb-8px'>
        <Text bold style={{ fontSize: 14, display: 'block' }}>
          {device.name}
        </Text>
        {device.model && (
          <Text type='secondary' style={{ fontSize: 12 }}>
            {device.model}
          </Text>
        )}
      </div>

      {/* 地址信息 */}
      <div className='mb-12px'>
        <Text type='secondary' style={{ fontSize: 12 }}>
          {device.address}
        </Text>
      </div>

      {/* 操作区域 */}
      <div className='flex items-center justify-end'>
        {isDiscovered ? (
          <Button type='primary' size='small' loading={loading} onClick={handleRegister}>
            注册
          </Button>
        ) : (
          <Space size='small'>
            <Button type='outline' size='small' loading={loading} disabled={!canControl} onClick={handlePowerToggle}>
              {canControl ? '关闭' : '开启'}
            </Button>
          </Space>
        )}
      </div>
    </Card>
  );
};

export default SmartDeviceCard;
