/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - SensorChart
 * @mda CIM: UC-04 传感器监控 → PIM: DS-03 SensorDataService → PSM: RC-03 Dashboard/SensorChart → CODE: 本文件
 *
 * 传感器数据图表组件。
 * 优先使用 ECharts 渲染交互式折线图；若 ECharts 不可用则降级为
 * 纯 CSS/HTML 表格列表展示近期数据。
 *
 * 显示内容：温度、湿度等传感器数据随时间变化趋势。
 * 支持模块选择下拉切换、响应式宽度。
 */

import { Card, Spin, Table, Tag, Typography, Empty } from '@arco-design/web-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { SensorData } from '../../context/SensorDataContext';

const { Title } = Typography;

// ==================== ECharts Optional Import ====================

/**
 * 尝试动态引入 echarts。
 * 如果项目尚未安装 echarts 则优雅降级为表格视图。
 */
let echartsModule: typeof import('echarts') | null = null;
let echartsLoadAttempted = false;

async function loadECharts(): Promise<typeof import('echarts') | null> {
  if (echartsLoadAttempted) return echartsModule;
  echartsLoadAttempted = true;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    echartsModule = await import('echarts');
    return echartsModule;
  } catch {
    console.info('[SensorChart] ECharts not available, falling back to table view.');
    return null;
  }
}

// ==================== Types ====================

interface SensorChartProps {
  /** 历史传感器数据（已按时间排序） */
  historyData: SensorData[];
  /** 最新实时数据快照 */
  latestData: Map<string, SensorData>;
  /** 是否正在加载历史数据 */
  loading: boolean;
  /** 当前时间范围的显示标签 */
  timeRangeLabel: string;
  /** 选中的模块 ID（undefined 表示全部） */
  selectedModuleId?: string;
}

// ==================== Constants ====================

/** 预定义的读数字段颜色映射 */
const READING_COLORS: Record<string, string> = {
  temperature: '#F53F3F',
  humidity: '#3491FA',
  pressure: '#00B42A',
  light: '#FF7D00',
  co2: '#722ED1',
  pm25: '#F5319D',
};

/** 读数字段的中文标签映射 */
const READING_LABELS: Record<string, string> = {
  temperature: '温度 (°C)',
  humidity: '湿度 (%)',
  pressure: '气压 (hPa)',
  light: '光照 (lux)',
  co2: 'CO2 (ppm)',
  pm25: 'PM2.5 (ug/m3)',
};

/** 获取读数字段的颜色 */
function getReadingColor(key: string, index: number): string {
  if (READING_COLORS[key]) return READING_COLORS[key];
  // 默认调色板
  const palette = ['#165DFF', '#F53F3F', '#00B42A', '#FF7D00', '#722ED1', '#F5319D', '#14C9C9'];
  return palette[index % palette.length];
}

/** 获取读数字段的显示标签 */
function getReadingLabel(key: string): string {
  return READING_LABELS[key] ?? key;
}

/** 格式化时间戳为可读字符串 */
function formatTimestamp(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

// ==================== ECharts Renderer ====================

/**
 * 使用 ECharts 渲染折线图
 * 仅在 echartsModule 可用时调用
 */
function renderEChart(container: HTMLDivElement, historyData: SensorData[], readingKeys: string[]): (() => void) | undefined {
  if (!echartsModule || !container) return undefined;

  const chart = echartsModule.init(container, undefined, { renderer: 'canvas' });

  // 构建 series 数据
  const series = readingKeys.map((key, idx) => ({
    name: getReadingLabel(key),
    type: 'line' as const,
    smooth: true,
    showSymbol: false,
    lineStyle: { width: 2 },
    itemStyle: { color: getReadingColor(key, idx) },
    data: historyData.map((d) => [d.timestamp, d.readings[key] ?? null]),
  }));

  const option = {
    tooltip: {
      trigger: 'axis' as const,
      axisPointer: { type: 'cross' as const },
    },
    legend: {
      data: readingKeys.map(getReadingLabel),
      bottom: 0,
    },
    grid: {
      left: 60,
      right: 20,
      top: 20,
      bottom: 40,
    },
    xAxis: {
      type: 'time' as const,
      axisLabel: {
        formatter: (value: number) => formatTimestamp(value),
      },
    },
    yAxis:
      readingKeys.length <= 2
        ? readingKeys.map((key, idx) => ({
            type: 'value' as const,
            name: getReadingLabel(key),
            position: idx === 0 ? ('left' as const) : ('right' as const),
            splitLine: { show: idx === 0 },
          }))
        : [{ type: 'value' as const }],
    series: readingKeys.length <= 2 ? series.map((s, idx) => ({ ...s, yAxisIndex: idx })) : series,
  };

  chart.setOption(option);

  // 响应容器宽度变化
  const resizeObserver = new ResizeObserver(() => {
    chart.resize();
  });
  resizeObserver.observe(container);

  return () => {
    resizeObserver.disconnect();
    chart.dispose();
  };
}

// ==================== Component ====================

/**
 * SensorChart component
 * 传感器数据图表 - 优先 ECharts 折线图，降级为数据表格
 */
const SensorChart: React.FC<SensorChartProps> = ({ historyData, latestData, loading, timeRangeLabel, selectedModuleId }) => {
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const [echartsAvailable, setEchartsAvailable] = useState<boolean | null>(null);

  // 尝试加载 echarts
  useEffect(() => {
    void loadECharts().then((mod) => {
      setEchartsAvailable(mod !== null);
    });
  }, []);

  // 从历史数据中提取所有读数字段名
  const readingKeys = useMemo<string[]>(() => {
    const keySet = new Set<string>();

    // 从历史数据中收集字段
    historyData.forEach((d) => {
      Object.keys(d.readings).forEach((k) => keySet.add(k));
    });

    // 也从实时数据中收集字段
    latestData.forEach((d) => {
      Object.keys(d.readings).forEach((k) => keySet.add(k));
    });

    return Array.from(keySet).sort();
  }, [historyData, latestData]);

  // 如果 echarts 可用，渲染图表
  useEffect(() => {
    if (!echartsAvailable || !chartContainerRef.current || historyData.length === 0) return;
    const cleanup = renderEChart(chartContainerRef.current, historyData, readingKeys);
    return cleanup;
  }, [echartsAvailable, historyData, readingKeys]);

  // ==================== Table Fallback ====================

  /** 表格列定义 */
  const tableColumns = useMemo(() => {
    const cols = [
      {
        title: '时间',
        dataIndex: 'timestamp',
        key: 'timestamp',
        width: 170,
        render: (ts: number) => formatTimestamp(ts),
      },
    ];

    readingKeys.forEach((key) => {
      cols.push({
        title: getReadingLabel(key),
        dataIndex: key,
        key,
        width: 120,
        render: (val: number) => (typeof val === 'number' ? val.toFixed(1) : '--'),
      });
    });

    return cols;
  }, [readingKeys]);

  /** 扁平化表格数据：将 readings 展开到顶层 */
  const tableData = useMemo(() => {
    // 取最近 100 条用于表格展示
    const recentData = historyData.slice(-100).reverse();
    return recentData.map((d, idx) => ({
      key: `${d.timestamp}-${idx}`,
      timestamp: d.timestamp,
      ...d.readings,
    }));
  }, [historyData]);

  /** 实时数据行：将 latestData Map 转为数组用于"最新值"展示 */
  const latestEntries = useMemo(() => {
    const entries: { moduleKey: string; moduleName: string; readings: Record<string, number>; quality: string; timestamp: number }[] = [];
    latestData.forEach((data, key) => {
      entries.push({
        moduleKey: key,
        moduleName: data.moduleName ?? key,
        readings: data.readings,
        quality: data.quality,
        timestamp: data.timestamp,
      });
    });
    return entries;
  }, [latestData]);

  // ==================== Render ====================

  // 加载中
  if (loading && historyData.length === 0) {
    return (
      <Card style={{ marginTop: 16 }}>
        <div className='flex items-center justify-center' style={{ minHeight: 200 }}>
          <Spin tip='加载传感器数据...' />
        </div>
      </Card>
    );
  }

  // 无数据
  if (historyData.length === 0 && latestData.size === 0) {
    return (
      <Card style={{ marginTop: 16 }}>
        <Empty description='暂无传感器数据。请确认设备已连接并已配置传感器模块。' />
      </Card>
    );
  }

  return (
    <div>
      {/* 实时最新值展示 */}
      {latestEntries.length > 0 && (
        <Card
          title='实时最新值'
          style={{ marginTop: 16 }}
          extra={
            <Tag color={latestEntries.some((e) => e.quality === 'abnormal') ? 'orange' : 'green'} size='small'>
              {latestEntries.some((e) => e.quality === 'abnormal') ? '部分异常' : '正常'}
            </Tag>
          }
        >
          <div className='flex flex-wrap gap-16px'>
            {latestEntries.map((entry) => (
              <Card key={entry.moduleKey} size='small' hoverable style={{ minWidth: 200, flex: '1 1 200px' }} title={entry.moduleName}>
                <div className='flex flex-wrap gap-12px'>
                  {Object.entries(entry.readings).map(([key, value]) => (
                    <div key={key} style={{ textAlign: 'center' }}>
                      <div style={{ fontSize: 12, color: 'var(--color-text-3)' }}>{getReadingLabel(key)}</div>
                      <div style={{ fontSize: 20, fontWeight: 600, color: getReadingColor(key, 0) }}>{typeof value === 'number' ? value.toFixed(1) : '--'}</div>
                    </div>
                  ))}
                </div>
                <div style={{ fontSize: 11, color: 'var(--color-text-4)', marginTop: 8 }}>{formatTimestamp(entry.timestamp)}</div>
              </Card>
            ))}
          </div>
        </Card>
      )}

      {/* 历史趋势：ECharts 图表或表格 */}
      <Card title={`历史趋势 - ${timeRangeLabel}`} style={{ marginTop: 16 }} extra={loading ? <Spin size={14} /> : undefined}>
        {historyData.length === 0 ? (
          <Empty description={`${timeRangeLabel}内暂无历史数据`} />
        ) : (
          <>
            {/* ECharts 图表容器 - 仅当 echarts 可用时显示 */}
            {echartsAvailable && <div ref={chartContainerRef} style={{ width: '100%', height: 360 }} />}

            {/* 表格视图 - echarts 不可用时作为主视图，echarts 可用时作为辅助详情 */}
            <div style={{ marginTop: echartsAvailable ? 16 : 0 }}>
              {!echartsAvailable && <div style={{ marginBottom: 8, fontSize: 13, color: 'var(--color-text-3)' }}>提示：安装 echarts 依赖后可启用交互式折线图（npm install echarts）</div>}
              <Table
                columns={tableColumns}
                data={tableData}
                pagination={{
                  pageSize: 20,
                  showTotal: true,
                  sizeCanChange: true,
                  pageSizeChangeResetCurrent: true,
                }}
                size='small'
                scroll={{ x: true }}
                noDataElement={<Empty description='暂无历史记录' />}
              />
            </div>
          </>
        )}
      </Card>
    </div>
  );
};

export default SensorChart;
