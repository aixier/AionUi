/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - DeviceInfoCard
 * @mda CIM: UC-02/UC-04 -> PIM: DS-01/DS-02 -> PSM: RC-02 DevicePanel -> CODE: 本文件
 *
 * 设备信息卡片
 * 展示设备名称、型号、芯片类型、在线状态、IP/MAC 地址、
 * 固件版本、可用内存、运行时长和最后在线时间。
 */

import { Badge, Card, Descriptions, Tag } from '@arco-design/web-react';
import React, { useMemo } from 'react';
import type { BaseDevice } from '@/renderer/context/DeviceContext';

interface DeviceInfoCardProps {
  /** 当前设备信息 */
  device: BaseDevice;
  /** 设备是否在线 */
  isConnected: boolean;
}

/**
 * 将设备状态映射为展示文案和颜色
 */
function getStatusDisplay(status: BaseDevice['status']): { text: string; color: string } {
  switch (status) {
    case 'online':
      return { text: '在线', color: 'green' };
    case 'offline':
      return { text: '离线', color: 'red' };
    case 'discovered':
      return { text: '已发现', color: 'orange' };
    default:
      return { text: '未知', color: 'gray' };
  }
}

/**
 * 设备信息卡片
 * 以 Descriptions 列表形式展示设备的基本信息和运行状态。
 */
const DeviceInfoCard: React.FC<DeviceInfoCardProps> = ({ device, isConnected }) => {
  const statusDisplay = useMemo(() => getStatusDisplay(device.status), [device.status]);

  /** 构建描述信息列表数据 */
  const descriptionData = useMemo(
    () => [
      { label: '设备名称', value: device.name },
      { label: '型号', value: device.model },
      {
        label: '状态',
        value: (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Badge status={isConnected ? 'success' : 'error'} />
            <Tag color={statusDisplay.color} size='small'>
              {statusDisplay.text}
            </Tag>
          </span>
        ),
      },
      { label: 'IP 地址', value: device.ipAddress ?? '-' },
      { label: '串口', value: device.serialPort ?? '-' },
      { label: '固件版本', value: device.firmwareVersion },
    ],
    [device, isConnected, statusDisplay]
  );

  return (
    <Card title='设备信息' hoverable style={{ marginBottom: 16 }}>
      <Descriptions column={2} data={descriptionData} style={{ marginBottom: 0 }} layout='horizontal' colon=':' />
    </Card>
  );
};

export default DeviceInfoCard;
