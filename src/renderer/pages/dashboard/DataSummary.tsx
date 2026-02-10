/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - DataSummary
 * @mda CIM: UC-04 传感器监控 → PIM: DS-03 SensorDataService → PSM: RC-03 Dashboard/DataSummary → CODE: 本文件
 *
 * 数据摘要卡片行组件。
 * 显示活跃传感器数量、最新平均温度、最新平均湿度、今日数据点数等汇总指标。
 * 每张卡片包含图标、标签、数值和趋势箭头。
 */

import { Card, Grid, Space } from '@arco-design/web-react';
import { Thermometer, Lightning, ComputerOne, DatabaseEnter } from '@icon-park/react';
import React, { useMemo } from 'react';

import type { SensorData } from '../../context/SensorDataContext';
import type { SensorModule } from '../../context/DeviceContext';

const { Row, Col } = Grid;

// ==================== Types ====================

interface DataSummaryProps {
  /** 最新传感器数据快照（key 为 moduleId） */
  latestData: Map<string, SensorData>;
  /** 当前设备的传感器模块列表 */
  sensorModules: SensorModule[];
  /** 是否正在流式接收数据 */
  isStreaming: boolean;
}

/** 单个摘要卡片的数据 */
interface SummaryCardData {
  /** 卡片标题 */
  title: string;
  /** 数值 */
  value: string | number;
  /** 后缀单位 */
  suffix?: string;
  /** 图标 */
  icon: React.ReactNode;
  /** 趋势：上升(up)/下降(down)/稳定(stable) */
  trend?: 'up' | 'down' | 'stable';
}

// ==================== Helpers ====================

/**
 * 从最新数据中提取指定 key 的平均值
 * @param latestData - 最新传感器数据快照
 * @param readingKey - readings 中的字段名（如 'temperature', 'humidity'）
 * @returns 平均值，无有效数据返回 null
 */
function computeAverage(latestData: Map<string, SensorData>, readingKey: string): number | null {
  let sum = 0;
  let count = 0;

  latestData.forEach((data) => {
    const value = data.readings[readingKey];
    if (typeof value === 'number' && !Number.isNaN(value)) {
      sum += value;
      count += 1;
    }
  });

  return count > 0 ? Math.round((sum / count) * 10) / 10 : null;
}

/**
 * 计算活跃传感器数量
 * 有最新数据且质量不为 expired 的视为活跃
 */
function countActiveSensors(latestData: Map<string, SensorData>): number {
  let count = 0;
  latestData.forEach((data) => {
    if (data.quality !== 'expired') {
      count += 1;
    }
  });
  return count;
}

// ==================== Component ====================

/**
 * DataSummary component
 * 数据摘要行 - 在仪表盘顶部以卡片网格展示关键传感器指标
 */
const DataSummary: React.FC<DataSummaryProps> = ({ latestData, sensorModules, isStreaming }) => {
  // 计算摘要数据
  const summaryCards = useMemo<SummaryCardData[]>(() => {
    const activeSensors = countActiveSensors(latestData);
    const avgTemp = computeAverage(latestData, 'temperature');
    const avgHumidity = computeAverage(latestData, 'humidity');

    return [
      {
        title: '活跃传感器',
        value: activeSensors,
        suffix: ` / ${sensorModules.length}`,
        icon: <ComputerOne theme='outline' size='20' fill='var(--color-primary-6)' />,
        trend: isStreaming ? 'stable' : undefined,
      },
      {
        title: '平均温度',
        value: avgTemp !== null ? avgTemp : '--',
        suffix: avgTemp !== null ? ' °C' : '',
        icon: <Thermometer theme='outline' size='20' fill='var(--color-danger-6)' />,
        trend: avgTemp !== null ? 'stable' : undefined,
      },
      {
        title: '平均湿度',
        value: avgHumidity !== null ? avgHumidity : '--',
        suffix: avgHumidity !== null ? ' %' : '',
        icon: <Lightning theme='outline' size='20' fill='var(--color-primary-6)' />,
        trend: avgHumidity !== null ? 'stable' : undefined,
      },
      {
        title: '数据源状态',
        value: isStreaming ? '实时接收中' : '未连接',
        icon: <DatabaseEnter theme='outline' size='20' fill={isStreaming ? 'var(--color-success-6)' : 'var(--color-text-4)'} />,
        trend: isStreaming ? 'up' : 'down',
      },
    ];
  }, [latestData, sensorModules, isStreaming]);

  /** 趋势箭头渲染 */
  const renderTrend = (trend?: 'up' | 'down' | 'stable'): React.ReactNode => {
    if (!trend) return null;
    const style: React.CSSProperties = { fontSize: 14, marginLeft: 4 };
    switch (trend) {
      case 'up':
        return <span style={{ ...style, color: 'var(--color-success-6)' }}>↑</span>;
      case 'down':
        return <span style={{ ...style, color: 'var(--color-danger-6)' }}>↓</span>;
      case 'stable':
        return <span style={{ ...style, color: 'var(--color-text-3)' }}>-</span>;
      default:
        return null;
    }
  };

  return (
    <Row gutter={16} style={{ marginBottom: 16 }}>
      {summaryCards.map((card) => (
        <Col key={card.title} xs={24} sm={12} md={6}>
          <Card hoverable style={{ marginBottom: 8 }}>
            <Space direction='vertical' size='mini' style={{ width: '100%' }}>
              <div className='flex items-center gap-8px'>
                {card.icon}
                <span style={{ fontSize: 13, color: 'var(--color-text-3)' }}>{card.title}</span>
              </div>
              <div className='flex items-center'>
                <span style={{ fontSize: 24, fontWeight: 500, color: 'var(--color-text-1)' }}>{card.value}</span>
                {card.suffix && <span style={{ fontSize: 14, color: 'var(--color-text-3)', marginLeft: 2 }}>{card.suffix}</span>}
                {renderTrend(card.trend)}
              </div>
            </Space>
          </Card>
        </Col>
      ))}
    </Row>
  );
};

export default DataSummary;
