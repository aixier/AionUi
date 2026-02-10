/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - DevicePanel
 * @mda CIM: UC-02/UC-04 -> PIM: DS-01/DS-02 -> PSM: RC-02 DevicePanel -> CODE: 本文件
 *
 * 设备管理面板主组件
 * 包含设备切换器、设备信息卡片、传感器模块网格、当前方案卡片和快捷操作按钮。
 * 所有数据通过 useDevice() hook 从 DeviceContext 获取。
 */

import { Button, Grid, Space, Typography } from '@arco-design/web-react';
import { Refresh, Power, UpdateRotation } from '@icon-park/react';
import React, { useCallback } from 'react';
import { useDevice } from '@/renderer/hooks/useDevice';
import DeviceSelector from './DeviceSelector';
import DeviceInfoCard from './DeviceInfoCard';
import SensorModuleCard from './SensorModuleCard';
import ActiveSolutionCard from './ActiveSolutionCard';

const { Title, Paragraph } = Typography;
const { Row, Col } = Grid;

/**
 * 设备管理面板
 * 对应 PSM-02 RC-02 DevicePanelPage 设计。
 */
const DevicePanel: React.FC = () => {
  const { devices, activeDevice, isConnected, sensorModules, switchDevice, refreshDevice } = useDevice();

  /** 刷新设备列表和当前设备状态 */
  const handleRefresh = useCallback(() => {
    refreshDevice();
  }, [refreshDevice]);

  return (
    <div className='p-24px w-full box-border overflow-y-auto'>
      {/* 页面标题和设备切换器 */}
      <div className='flex items-center justify-between mb-16px flex-wrap gap-12px'>
        <Typography>
          <Title heading={4} style={{ margin: 0 }}>
            设备管理
          </Title>
        </Typography>
        <Space size='medium'>
          <DeviceSelector devices={devices} activeDeviceId={activeDevice?.id ?? null} onSwitch={switchDevice} />
          <Button type='secondary' icon={<Refresh theme='outline' size='16' fill='currentColor' />} onClick={handleRefresh}>
            刷新
          </Button>
        </Space>
      </div>

      {/* 无设备时的空状态 */}
      {devices.length === 0 && (
        <div className='text-center py-48px'>
          <Paragraph type='secondary'>暂无已注册设备。请通过 USB 连接 ESP32 开发板，系统将自动检测并引导初始化。</Paragraph>
        </div>
      )}

      {/* 设备信息和方案区域 */}
      {activeDevice && (
        <Row gutter={16}>
          {/* 左侧：设备信息 */}
          <Col xs={24} md={14} lg={16}>
            <DeviceInfoCard device={activeDevice} isConnected={isConnected} />
          </Col>

          {/* 右侧：当前运行方案 */}
          <Col xs={24} md={10} lg={8}>
            <ActiveSolutionCard solution={activeDevice.activeSolution ?? null} isConnected={isConnected} />
          </Col>
        </Row>
      )}

      {/* 传感器模块网格 */}
      {activeDevice && sensorModules.length > 0 && (
        <div className='mt-16px'>
          <Title heading={6} style={{ marginBottom: 12 }}>
            传感器模块
          </Title>
          <Row gutter={[16, 16]}>
            {sensorModules.map((module) => (
              <Col key={module.id} xs={24} sm={12} md={8} lg={6}>
                <SensorModuleCard module={module} />
              </Col>
            ))}
          </Row>
        </div>
      )}

      {/* 快捷操作 */}
      {activeDevice && (
        <div className='mt-24px'>
          <Title heading={6} style={{ marginBottom: 12 }}>
            快捷操作
          </Title>
          <Space size='medium' wrap>
            <Button type='outline' icon={<UpdateRotation theme='outline' size='16' fill='currentColor' />} disabled={!isConnected}>
              更新固件
            </Button>
            <Button type='outline' status='warning' icon={<Power theme='outline' size='16' fill='currentColor' />} disabled={!isConnected}>
              重启设备
            </Button>
          </Space>
        </div>
      )}
    </div>
  );
};

export default DevicePanel;
