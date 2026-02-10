/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - SensorModuleCard
 * @mda CIM: UC-02/UC-04 -> PIM: DS-01/DS-02 -> PSM: RC-02 DevicePanel -> CODE: 本文件
 *
 * 传感器模块卡片
 * 展示单个传感器模块的类型图标、名称、连接状态、
 * 电池电量、最新读数和最后更新时间。
 */

import { Card, Progress, Space, Tag, Typography } from '@arco-design/web-react';
import { Thermometer, Water, Sun, Sport, Cpu, Lightning } from '@icon-park/react';
import React, { useMemo } from 'react';
import type { SensorModule } from '@/renderer/context/DeviceContext';

const { Text } = Typography;

interface SensorModuleCardProps {
  /** 传感器模块数据 */
  module: SensorModule;
}

/** 传感器类型的单位映射 */
const READING_UNITS: Record<string, string> = {
  temperature: '\u00B0C',
  humidity: '%',
  light: 'lux',
  pressure: 'hPa',
  motion: '',
  voltage: 'V',
  current: 'A',
};

/**
 * 根据传感器类型返回对应图标
 */
function getModuleIcon(type: string): React.ReactNode {
  const iconProps = { theme: 'outline' as const, size: '20', fill: 'currentColor' };
  switch (type.toLowerCase()) {
    case 'temperature':
    case 'temp':
      return <Thermometer {...iconProps} />;
    case 'humidity':
      return <Water {...iconProps} />;
    case 'light':
    case 'lux':
      return <Sun {...iconProps} />;
    case 'motion':
    case 'pir':
      return <Sport {...iconProps} />;
    case 'voltage':
    case 'current':
    case 'power':
      return <Lightning {...iconProps} />;
    default:
      return <Cpu {...iconProps} />;
  }
}

/**
 * 获取电池电量的颜色标识
 */
function getBatteryColor(battery: number): string {
  if (battery >= 60) return 'var(--color-success)';
  if (battery >= 20) return 'var(--color-warning)';
  return 'var(--color-danger)';
}

/**
 * 格式化最新读数为可展示的字符串列表
 */
function formatReadings(readings: Record<string, number>): string[] {
  return Object.entries(readings).map(([key, value]) => {
    const unit = READING_UNITS[key.toLowerCase()] ?? '';
    const displayValue = typeof value === 'number' ? value.toFixed(1) : String(value);
    return `${displayValue}${unit}`;
  });
}

/**
 * 传感器模块卡片
 * 以紧凑卡片形式展示传感器模块的状态和最新读数。
 */
const SensorModuleCard: React.FC<SensorModuleCardProps> = ({ module }) => {
  const icon = useMemo(() => getModuleIcon(module.type), [module.type]);
  const readings = useMemo(() => formatReadings(module.lastReading), [module.lastReading]);
  const batteryColor = useMemo(() => getBatteryColor(module.battery), [module.battery]);

  /** 模块连接状态标签 */
  const statusTag = useMemo(() => {
    const isConnected = module.status === 'connected' || module.status === 'online';
    return (
      <Tag size='small' color={isConnected ? 'green' : 'gray'}>
        {isConnected ? '已连接' : '离线'}
      </Tag>
    );
  }, [module.status]);

  return (
    <Card hoverable style={{ height: '100%' }}>
      {/* 模块标题行：图标 + 名称 + 状态 */}
      <div className='flex items-center justify-between mb-12px'>
        <Space size='small'>
          <span className='flex items-center text-[var(--color-text-2)]'>{icon}</span>
          <Text bold>{module.name}</Text>
        </Space>
        {statusTag}
      </div>

      {/* 最新读数 */}
      <div className='mb-12px'>
        {readings.length > 0 ? (
          <Space direction='vertical' size='mini'>
            {readings.map((reading, idx) => (
              <Text key={idx} style={{ fontSize: 20, fontWeight: 600 }}>
                {reading}
              </Text>
            ))}
          </Space>
        ) : (
          <Text type='secondary'>暂无数据</Text>
        )}
      </div>

      {/* 电池电量 */}
      <div className='flex items-center gap-8px'>
        <Text type='secondary' style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
          电量
        </Text>
        <Progress percent={module.battery} size='small' showText={false} color={batteryColor} style={{ flex: 1 }} />
        <Text type='secondary' style={{ fontSize: 12 }}>
          {module.battery}%
        </Text>
      </div>
    </Card>
  );
};

export default SensorModuleCard;
