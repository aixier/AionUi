/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module DeviceStatusBar - 设备状态指示栏
 * @mda CIM: UC-02/UC-04 -> PIM: DE-01 -> PSM: RC-01 DeviceStatusBar -> CODE: 本文件
 *
 * 对话页顶部的紧凑型设备状态栏，显示当前活动设备的连接状态。
 *
 * 功能：
 * - 显示当前活动设备名称和型号
 * - 在线/离线状态指示灯（绿色=在线，红色=离线，灰色=无设备）
 * - 连接时显示设备 IP 地址
 * - 点击导航至设备管理页（/device）
 * - 紧凑水平布局，适合嵌入对话页顶部
 *
 * 使用 useDevice() hook 从 DeviceContext 获取设备状态。
 */

import React, { useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Tag, Space, Typography } from '@arco-design/web-react';
import { useDevice } from '../hooks/useDevice';

const { Text } = Typography;

// ==================== Types ====================

/** 状态指示灯颜色映射 */
type StatusColor = 'green' | 'red' | 'gray';

// ==================== Helpers ====================

/**
 * 根据设备连接状态返回指示灯颜色
 * - green: 设备在线
 * - red: 设备离线
 * - gray: 无活动设备
 */
function getStatusColor(isConnected: boolean, hasDevice: boolean): StatusColor {
  if (!hasDevice) return 'gray';
  return isConnected ? 'green' : 'red';
}

/**
 * 根据设备状态返回状态文本
 */
function getStatusText(isConnected: boolean, hasDevice: boolean): string {
  if (!hasDevice) return '未选择设备';
  return isConnected ? '在线' : '离线';
}

// ==================== Component ====================

/**
 * DeviceStatusBar - 设备状态指示栏
 *
 * 紧凑型水平状态栏，显示当前设备连接状态。
 * 点击整个栏目可跳转到设备管理页面。
 */
const DeviceStatusBar: React.FC = () => {
  const { activeDevice, isConnected } = useDevice();
  const navigate = useNavigate();

  const hasDevice = activeDevice !== null;
  const statusColor = useMemo(() => getStatusColor(isConnected, hasDevice), [isConnected, hasDevice]);
  const statusText = useMemo(() => getStatusText(isConnected, hasDevice), [isConnected, hasDevice]);

  // 点击导航至设备管理页
  const handleClick = useCallback(() => {
    void navigate('/device');
  }, [navigate]);

  return (
    <div
      className='flex items-center gap-8px px-12px py-6px cursor-pointer'
      style={{
        borderBottom: '1px solid var(--color-border-2)',
        background: 'var(--color-bg-1)',
        minHeight: 36,
      }}
      onClick={handleClick}
      role='button'
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') handleClick();
      }}
      title='点击打开设备管理'
    >
      <Space size={8} align='center'>
        {/* 状态指示灯 */}
        <span
          style={{
            display: 'inline-block',
            width: 8,
            height: 8,
            borderRadius: '50%',
            backgroundColor: statusColor,
            flexShrink: 0,
          }}
        />

        {/* 设备名称和型号 */}
        {hasDevice ? (
          <Text style={{ fontSize: 13, lineHeight: '20px' }}>
            {activeDevice.name}
            {activeDevice.model && (
              <Text type='secondary' style={{ fontSize: 12, marginLeft: 4 }}>
                ({activeDevice.model})
              </Text>
            )}
          </Text>
        ) : (
          <Text type='secondary' style={{ fontSize: 13, lineHeight: '20px' }}>
            未选择设备
          </Text>
        )}

        {/* 在线/离线状态标签 */}
        <Tag size='small' color={statusColor === 'green' ? 'green' : statusColor === 'red' ? 'red' : 'gray'}>
          {statusText}
        </Tag>

        {/* 设备 IP 地址（仅在线时显示） */}
        {hasDevice && isConnected && activeDevice.ipAddress && (
          <Text type='secondary' style={{ fontSize: 12 }}>
            {activeDevice.ipAddress}
          </Text>
        )}
      </Space>
    </div>
  );
};

export default DeviceStatusBar;
