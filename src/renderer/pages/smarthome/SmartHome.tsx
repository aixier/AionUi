/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - SmartHome
 * @mda CIM: UC-06 智能家居 -> PIM: AS-06 SmartHomeService -> PSM: RC-04 SmartHomePage -> CODE: 本文件
 *
 * 智能家居面板主组件。
 * 功能：扫描按钮触发局域网设备发现、设备网格展示（已注册 + 已发现）、
 * 空状态引导、扫描中状态、过滤标签页（全部/已注册/已发现）。
 * 通过 useSmartDevices hook 获取设备列表和执行扫描/注册/控制操作。
 */

import { Button, Grid, Radio, Space, Spin, Typography } from '@arco-design/web-react';
import { Home, Refresh } from '@icon-park/react';
import React, { useCallback, useMemo, useState } from 'react';

import { useSmartDevices } from '@/renderer/hooks/useSmartDevices';
import type { SmartDevice } from '@/renderer/context/SmartHomeContext';
import SmartDeviceCard from './SmartDeviceCard';

const { Title, Paragraph } = Typography;
const { Row, Col } = Grid;
const RadioGroup = Radio.Group;

// ==================== Types ====================

/** 过滤标签页类型 */
type FilterTab = 'all' | 'registered' | 'discovered';

// ==================== Component ====================

/**
 * 智能家居面板
 * 对应 PSM-02 RC-04 SmartHomePage 设计。
 * 顶部 "扫描" 按钮发起局域网设备发现，设备以网格形式展示，
 * 支持按状态过滤（全部/已注册/已发现）。
 */
const SmartHome: React.FC = () => {
  const { devices, scanning, scanDevices, registerDevice, controlDevice } = useSmartDevices();

  // 当前选中的过滤标签
  const [filterTab, setFilterTab] = useState<FilterTab>('all');

  // ==================== Event Handlers ====================

  /** 触发扫描 */
  const handleScan = useCallback(() => {
    scanDevices();
  }, [scanDevices]);

  /** 注册设备 */
  const handleRegister = useCallback(
    async (device: SmartDevice) => {
      await registerDevice(device);
    },
    [registerDevice]
  );

  /** 控制设备 */
  const handleControl = useCallback(
    async (deviceId: string, action: string) => {
      await controlDevice(deviceId, action);
    },
    [controlDevice]
  );

  // ==================== Derived State ====================

  /** 根据过滤标签过滤设备列表 */
  const filteredDevices = useMemo(() => {
    switch (filterTab) {
      case 'registered':
        return devices.filter((d) => d.status === 'registered' || d.status === 'online' || d.status === 'offline');
      case 'discovered':
        return devices.filter((d) => d.status === 'discovered');
      default:
        return devices;
    }
  }, [devices, filterTab]);

  /** 各分类的设备计数（用于标签页显示） */
  const counts = useMemo(() => {
    const registered = devices.filter((d) => d.status === 'registered' || d.status === 'online' || d.status === 'offline').length;
    const discovered = devices.filter((d) => d.status === 'discovered').length;
    return { all: devices.length, registered, discovered };
  }, [devices]);

  /** 是否处于空状态（无任何设备且未在扫描中） */
  const isEmpty = devices.length === 0 && !scanning;

  // ==================== Render ====================

  return (
    <div className='p-24px w-full box-border overflow-y-auto'>
      {/* 页面标题和扫描按钮 */}
      <div className='flex items-center justify-between mb-16px flex-wrap gap-12px'>
        <Typography>
          <Title heading={4} style={{ margin: 0 }}>
            <Space>
              <Home theme='outline' size='24' fill='currentColor' />
              智能家居
            </Space>
          </Title>
        </Typography>
        <Button type='primary' icon={<Refresh theme='outline' size='16' fill='currentColor' />} loading={scanning} onClick={handleScan}>
          扫描设备
        </Button>
      </div>

      {/* 扫描中的提示 */}
      {scanning && (
        <div className='text-center py-24px'>
          <Spin size={32} />
          <Paragraph type='secondary' style={{ marginTop: 12 }}>
            正在扫描局域网设备...
          </Paragraph>
        </div>
      )}

      {/* 空状态引导 */}
      {isEmpty && (
        <div className='text-center py-48px'>
          <Home theme='outline' size='64' fill='var(--color-text-4)' />
          <Title heading={6} style={{ marginTop: 16, color: 'var(--color-text-3)' }}>
            暂未发现智能设备
          </Title>
          <Paragraph type='secondary' style={{ marginBottom: 16 }}>
            点击 "扫描设备" 按钮，自动发现局域网内支持 miio/MQTT/HomeAssistant/SSDP 协议的智能设备。
          </Paragraph>
          <Button type='primary' onClick={handleScan}>
            开始扫描
          </Button>
        </div>
      )}

      {/* 过滤标签和设备网格（有设备时显示） */}
      {devices.length > 0 && (
        <>
          {/* 过滤标签页 */}
          <div className='mb-16px'>
            <RadioGroup type='button' size='small' value={filterTab} onChange={(value: FilterTab) => setFilterTab(value)}>
              <Radio value='all'>全部 ({counts.all})</Radio>
              <Radio value='registered'>已注册 ({counts.registered})</Radio>
              <Radio value='discovered'>已发现 ({counts.discovered})</Radio>
            </RadioGroup>
          </div>

          {/* 设备网格 */}
          {filteredDevices.length > 0 ? (
            <Row gutter={[16, 16]}>
              {filteredDevices.map((device) => (
                <Col key={device.id} xs={24} sm={12} md={8} lg={6}>
                  <SmartDeviceCard device={device} onRegister={handleRegister} onControl={handleControl} />
                </Col>
              ))}
            </Row>
          ) : (
            <div className='text-center py-24px'>
              <Paragraph type='secondary'>当前过滤条件下没有设备。</Paragraph>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default SmartHome;
