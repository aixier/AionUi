/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - DeviceSelector
 * @mda CIM: UC-02/UC-04 -> PIM: DS-01/DS-02 -> PSM: RC-02 DevicePanel -> CODE: 本文件
 *
 * 设备切换下拉选择器
 * 展示当前选中设备名称，下拉列表显示所有已注册设备及在线状态指示。
 * 通过 useDevice() hook 的 switchDevice 实现设备切换。
 */

import { Badge, Select, Typography } from '@arco-design/web-react';
import React, { useCallback, useMemo } from 'react';
import type { BaseDevice } from '@/renderer/context/DeviceContext';

const { Text } = Typography;

interface DeviceSelectorProps {
  /** 所有设备列表 */
  devices: BaseDevice[];
  /** 当前选中设备 ID */
  activeDeviceId: string | null;
  /** 设备切换回调 */
  onSwitch: (deviceId: string) => void;
}

/**
 * 将设备状态映射为 Badge status 值
 */
function getStatusBadge(status: BaseDevice['status']): 'success' | 'error' | 'warning' {
  switch (status) {
    case 'online':
      return 'success';
    case 'offline':
      return 'error';
    case 'discovered':
      return 'warning';
    default:
      return 'error';
  }
}

/**
 * 设备切换下拉选择器
 * 每个选项展示设备名称和在线状态指示点。
 */
const DeviceSelector: React.FC<DeviceSelectorProps> = ({ devices, activeDeviceId, onSwitch }) => {
  /** 选项列表：设备名称 + 状态点 */
  const options = useMemo(
    () =>
      devices.map((device) => ({
        value: device.id,
        label: device.name,
        extra: device,
      })),
    [devices]
  );

  /** 选择变更处理 */
  const handleChange = useCallback(
    (value: string) => {
      onSwitch(value);
    },
    [onSwitch]
  );

  if (devices.length === 0) {
    return null;
  }

  return (
    <Select
      placeholder='选择设备'
      value={activeDeviceId ?? undefined}
      onChange={handleChange}
      style={{ minWidth: 200 }}
      renderFormat={(_option, value) => {
        const device = devices.find((d) => d.id === value);
        if (!device) return <Text>{String(value)}</Text>;
        return (
          <span className='flex items-center gap-6px'>
            <Badge status={getStatusBadge(device.status)} />
            <Text>{device.name}</Text>
          </span>
        );
      }}
    >
      {options.map((opt) => (
        <Select.Option key={opt.value} value={opt.value}>
          <span className='flex items-center gap-6px'>
            <Badge status={getStatusBadge(opt.extra.status)} />
            <Text>{opt.label}</Text>
          </span>
        </Select.Option>
      ))}
    </Select>
  );
};

export default DeviceSelector;
