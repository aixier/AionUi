/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - Dashboard
 * @mda CIM: UC-04 传感器监控 → PIM: DS-03 SensorDataService → PSM: RC-03 Dashboard → CODE: 本文件
 *
 * 传感器数据仪表盘主组件。
 * 功能：时间范围选择、数据摘要卡片、传感器折线图、数据导出。
 * 通过 useSensorData / useDevice hooks 获取实时和历史传感器数据。
 */

import { Card, Select, Space, Switch, Typography } from '@arco-design/web-react';
import { DashboardOne } from '@icon-park/react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useDevice } from '../../hooks/useDevice';
import { useSensorData } from '../../hooks/useSensorData';
import type { SensorData } from '../../context/SensorDataContext';
import DataSummary from './DataSummary';
import SensorChart from './SensorChart';
import ExportButton from './ExportButton';

const { Title, Paragraph } = Typography;

// ==================== Constants ====================

/** 时间范围选项定义 */
interface TimeRangeOption {
  /** 选项显示标签 */
  label: string;
  /** 时间跨度（毫秒） */
  duration: number;
}

/** 可选时间范围 */
const TIME_RANGE_OPTIONS: Record<string, TimeRangeOption> = {
  '1h': { label: '最近 1 小时', duration: 60 * 60 * 1000 },
  '6h': { label: '最近 6 小时', duration: 6 * 60 * 60 * 1000 },
  '24h': { label: '最近 24 小时', duration: 24 * 60 * 60 * 1000 },
  '7d': { label: '最近 7 天', duration: 7 * 24 * 60 * 60 * 1000 },
};

/** 自动刷新间隔（毫秒） */
const AUTO_REFRESH_INTERVAL = 30_000;

// ==================== Component ====================

/**
 * Dashboard main component
 * 仪表盘主组件 - 展示传感器实时数据、历史趋势、数据摘要和导出
 */
const Dashboard: React.FC = () => {
  const { activeDevice, isConnected, sensorModules } = useDevice();
  const { latestData, isStreaming, subscribe, unsubscribe, getHistory } = useSensorData();

  // 当前选中的时间范围 key
  const [timeRangeKey, setTimeRangeKey] = useState<string>('1h');
  // 自动刷新开关
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);
  // 历史数据缓存
  const [historyData, setHistoryData] = useState<SensorData[]>([]);
  // 历史数据加载状态
  const [historyLoading, setHistoryLoading] = useState<boolean>(false);
  // 选中的传感器模块 ID（用于图表过滤）
  const [selectedModuleId, setSelectedModuleId] = useState<string | undefined>(undefined);

  const refreshTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // 当前时间范围配置
  const currentRange = TIME_RANGE_OPTIONS[timeRangeKey] ?? TIME_RANGE_OPTIONS['1h'];

  // ==================== Data Fetching ====================

  /** 加载历史数据 */
  const loadHistory = useCallback(async () => {
    if (!activeDevice) return;

    setHistoryLoading(true);
    try {
      const now = Date.now();
      const data = await getHistory({
        startTime: now - currentRange.duration,
        endTime: now,
        moduleId: selectedModuleId,
        limit: 1000,
      });
      setHistoryData(data);
    } catch (error) {
      console.error('[Dashboard] Failed to load history:', error);
    } finally {
      setHistoryLoading(false);
    }
  }, [activeDevice, currentRange.duration, selectedModuleId, getHistory]);

  // 设备切换时自动订阅传感器数据
  useEffect(() => {
    if (activeDevice && isConnected) {
      subscribe(activeDevice.id);
    }
    return () => {
      unsubscribe();
    };
  }, [activeDevice, isConnected, subscribe, unsubscribe]);

  // 时间范围或模块切换时重新加载历史数据
  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  // 自动刷新定时器
  useEffect(() => {
    if (autoRefresh && activeDevice && isConnected) {
      refreshTimerRef.current = setInterval(() => {
        void loadHistory();
      }, AUTO_REFRESH_INTERVAL);
    }

    return () => {
      if (refreshTimerRef.current) {
        clearInterval(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }
    };
  }, [autoRefresh, activeDevice, isConnected, loadHistory]);

  // ==================== Derived State ====================

  /** 传感器模块选项列表（用于下拉选择） */
  const moduleOptions = useMemo(() => {
    const options: { label: string; value: string }[] = [{ label: '全部模块', value: '' }];

    sensorModules.forEach((mod) => {
      options.push({ label: mod.name || mod.id, value: mod.id });
    });

    return options;
  }, [sensorModules]);

  // ==================== Render ====================

  // 设备未选中时的空状态
  if (!activeDevice) {
    return (
      <div className='p-24px'>
        <Typography>
          <Title heading={4}>
            <Space>
              <DashboardOne theme='outline' size='24' fill='currentColor' />
              数据仪表盘
            </Space>
          </Title>
        </Typography>
        <Card style={{ marginTop: 16 }}>
          <Paragraph type='secondary'>请先在设备管理中选择一个设备，然后返回此页面查看传感器数据。</Paragraph>
        </Card>
      </div>
    );
  }

  return (
    <div className='p-24px'>
      {/* 页面标题和工具栏 */}
      <div className='flex items-center justify-between mb-16px flex-wrap gap-12px'>
        <Typography>
          <Title heading={4} style={{ margin: 0 }}>
            <Space>
              <DashboardOne theme='outline' size='24' fill='currentColor' />
              数据仪表盘
            </Space>
          </Title>
        </Typography>

        <Space size='medium'>
          {/* 传感器模块选择 */}
          <Select value={selectedModuleId ?? ''} onChange={(value: string) => setSelectedModuleId(value || undefined)} options={moduleOptions} style={{ width: 160 }} size='small' />

          {/* 时间范围选择 */}
          <Select value={timeRangeKey} onChange={(value: string) => setTimeRangeKey(value)} style={{ width: 160 }} size='small'>
            {Object.entries(TIME_RANGE_OPTIONS).map(([key, opt]) => (
              <Select.Option key={key} value={key}>
                {opt.label}
              </Select.Option>
            ))}
          </Select>

          {/* 自动刷新开关 */}
          <Space size='mini'>
            <span style={{ fontSize: 13, color: 'var(--color-text-2)' }}>自动刷新</span>
            <Switch size='small' checked={autoRefresh} onChange={setAutoRefresh} />
          </Space>

          {/* 数据导出按钮 */}
          <ExportButton deviceId={activeDevice.id} moduleId={selectedModuleId} timeRangeKey={timeRangeKey} timeRangeDuration={currentRange.duration} />
        </Space>
      </div>

      {/* 连接状态提示 */}
      {!isConnected && (
        <Card style={{ marginBottom: 16, borderColor: 'var(--color-warning-light-4)' }}>
          <Paragraph type='warning' style={{ margin: 0 }}>
            设备当前离线，显示的为缓存数据。实时数据将在设备重新上线后自动恢复。
          </Paragraph>
        </Card>
      )}

      {/* 数据摘要卡片行 */}
      <DataSummary latestData={latestData} sensorModules={sensorModules} isStreaming={isStreaming} />

      {/* 传感器数据图表/列表 */}
      <SensorChart historyData={historyData} latestData={latestData} loading={historyLoading} timeRangeLabel={currentRange.label} selectedModuleId={selectedModuleId} />
    </div>
  );
};

export default Dashboard;
