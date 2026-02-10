/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - ExportButton
 * @mda CIM: UC-04 传感器监控 → PIM: DS-03 SensorDataService → PSM: RC-03 Dashboard/ExportButton → CODE: 本文件
 *
 * 传感器数据导出按钮组件。
 * 提供 CSV 和 JSON 两种导出格式。通过 ipcBridge.hwSensor.history 获取数据后
 * 生成文件内容，使用 Blob URL 下载（浏览器环境）或 Electron dialog 保存。
 */

import { Button, Dropdown, Menu, Message } from '@arco-design/web-react';
import { Download } from '@icon-park/react';
import React, { useCallback, useState } from 'react';

import { ipcBridge } from '@/common';
import type { HistoryRequest, HistoryResponse } from '@/common/hwTypes';

// ==================== Types ====================

interface ExportButtonProps {
  /** 当前设备 ID */
  deviceId: string;
  /** 选中的模块 ID（可选） */
  moduleId?: string;
  /** 当前时间范围 key（用于文件名） */
  timeRangeKey: string;
  /** 当前时间范围对应的毫秒数 */
  timeRangeDuration: number;
}

/** 导出格式 */
type ExportFormat = 'csv' | 'json';

// ==================== Helpers ====================

/**
 * 格式化时间戳为文件名安全字符串
 */
function formatDateForFilename(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
}

/**
 * 将传感器历史数据转为 CSV 字符串
 * 表头：timestamp, key1, key2, ...
 */
function convertToCSV(data: HistoryResponse['data']): string {
  if (data.length === 0) return '';

  // 收集所有 reading key
  const keySet = new Set<string>();
  data.forEach((item) => {
    Object.keys(item.readings).forEach((k) => keySet.add(k));
  });
  const keys = Array.from(keySet).sort();

  // CSV header
  const header = ['timestamp', 'datetime', ...keys].join(',');

  // CSV rows
  const rows = data.map((item) => {
    const datetime = new Date(item.timestamp).toISOString();
    const values = keys.map((k) => {
      const v = item.readings[k];
      return typeof v === 'number' ? v.toString() : '';
    });
    return [item.timestamp.toString(), datetime, ...values].join(',');
  });

  return [header, ...rows].join('\n');
}

/**
 * 将传感器历史数据转为格式化 JSON 字符串
 */
function convertToJSON(data: HistoryResponse['data']): string {
  const formatted = data.map((item) => ({
    timestamp: item.timestamp,
    datetime: new Date(item.timestamp).toISOString(),
    readings: item.readings,
  }));
  return JSON.stringify(formatted, null, 2);
}

/**
 * 触发浏览器文件下载
 * 创建 Blob URL 并通过临时 anchor 元素触发下载
 */
function downloadBlob(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);

  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();

  // 清理
  setTimeout(() => {
    URL.revokeObjectURL(url);
    document.body.removeChild(anchor);
  }, 100);
}

// ==================== Component ====================

/**
 * ExportButton component
 * 数据导出按钮 - 支持 CSV 和 JSON 格式，带加载状态
 */
const ExportButton: React.FC<ExportButtonProps> = ({ deviceId, moduleId, timeRangeKey, timeRangeDuration }) => {
  const [exporting, setExporting] = useState(false);

  /** 执行数据导出 */
  const handleExport = useCallback(
    async (format: ExportFormat) => {
      if (exporting) return;

      setExporting(true);
      try {
        // 构建历史数据查询请求
        const now = Date.now();
        const request: HistoryRequest = {
          deviceId,
          moduleId,
          startTime: now - timeRangeDuration,
          endTime: now,
          limit: 10000, // 导出时允许更多数据点
        };

        // 通过 IPC 获取历史数据
        const response: HistoryResponse = await ipcBridge.hwSensor.history.invoke(request);

        if (response.data.length === 0) {
          Message.warning('所选时间范围内无数据可导出');
          return;
        }

        // 生成文件内容
        const timestamp = formatDateForFilename(now);
        let content: string;
        let filename: string;
        let mimeType: string;

        if (format === 'csv') {
          content = convertToCSV(response.data);
          filename = `sensor_data_${timeRangeKey}_${timestamp}.csv`;
          mimeType = 'text/csv;charset=utf-8';
        } else {
          content = convertToJSON(response.data);
          filename = `sensor_data_${timeRangeKey}_${timestamp}.json`;
          mimeType = 'application/json;charset=utf-8';
        }

        // 触发下载
        downloadBlob(content, filename, mimeType);

        Message.success(`已导出 ${response.data.length} 条数据 (${format.toUpperCase()})`);
      } catch (error) {
        console.error('[ExportButton] Export failed:', error);
        Message.error('数据导出失败，请稍后重试');
      } finally {
        setExporting(false);
      }
    },
    [deviceId, moduleId, timeRangeKey, timeRangeDuration, exporting]
  );

  /** 下拉菜单点击处理 */
  const handleMenuClick = useCallback(
    (key: string) => {
      void handleExport(key as ExportFormat);
    },
    [handleExport]
  );

  // 导出格式选项下拉菜单
  const exportMenu = (
    <Menu onClickMenuItem={handleMenuClick}>
      <Menu.Item key='csv'>导出为 CSV</Menu.Item>
      <Menu.Item key='json'>导出为 JSON</Menu.Item>
    </Menu>
  );

  return (
    <Dropdown droplist={exportMenu} position='br' disabled={exporting}>
      <Button size='small' type='outline' loading={exporting} icon={<Download theme='outline' size='14' fill='currentColor' />}>
        导出数据
      </Button>
    </Dropdown>
  );
};

export default ExportButton;
