/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - SerialMonitorDrawer
 * @mda CIM: UC-05 -> PIM: DS-05 SerialMonitor -> PSM: RC-05 SerialMonitorDrawer -> CODE: 本文件
 *
 * 串口监视器抽屉组件
 * 从右侧滑出的 Drawer，集成串口连接控制、日志查看和命令输入功能。
 *
 * 组成结构：
 * - 顶部控件区域：端口显示（只读）、波特率选择、连接/断开按钮、清除按钮、导出日志按钮
 * - 中部：SerialLogViewer 日志查看器
 * - 底部：SerialCommandInput 命令输入框
 *
 * 连接/断开逻辑：
 * - 连接：调用 ipcBridge.hwSerial.open.invoke() → 监听 ipcBridge.hwSerial.data.on()
 * - 断开：调用 ipcBridge.hwSerial.close.invoke() → 取消 data 监听
 * - 发送命令：调用 ipcBridge.hwSerial.write.invoke()
 * - 组件卸载时自动断开
 *
 * 日志导出：
 * - 点击"导出日志"按钮，将当前日志导出为 .log 文本文件
 * - 文件名格式：serial-{port}-{YYYYMMDDHHmmss}.log
 * - 导出时自动遮蔽包含 password/pwd 关键词的行中的值（替换为 ***）
 *
 * @see requirements.md 需求 5.1, 5.2, 5.6, 5.7, 5.8, 5.11, 5.12, 6.1, NFR-3.3
 */

import { Button, Drawer, Input, Message, Select, Space, Tag } from '@arco-design/web-react';
import { Connect, Delete, Download, LinkTwo, Search } from '@icon-park/react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ipcBridge } from '@/common';
import type { SerialDataEvent } from '@/common/hwTypes';
import SerialCommandInput from './SerialCommandInput';
import SerialLogViewer, { type SerialLogEntry } from './SerialLogViewer';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface SerialMonitorDrawerProps {
  /** 抽屉是否可见 */
  visible: boolean;
  /** 预选端口（从设备管理页传入） */
  defaultPort?: string;
  /** 关闭抽屉的回调 */
  onClose: () => void;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** 可选波特率列表 */
const BAUD_RATE_OPTIONS = [
  { label: '9600', value: 9600 },
  { label: '19200', value: 19200 },
  { label: '38400', value: 38400 },
  { label: '57600', value: 57600 },
  { label: '115200', value: 115200 },
  { label: '230400', value: 230400 },
  { label: '460800', value: 460800 },
  { label: '921600', value: 921600 },
];

/** 默认波特率 */
const DEFAULT_BAUD_RATE = 115200;

/** 过滤防抖延迟（毫秒） */
const FILTER_DEBOUNCE_MS = 300;

// ---------------------------------------------------------------------------
// Log Export Helpers
// ---------------------------------------------------------------------------

/**
 * 将 Unix 毫秒时间戳格式化为 [HH:mm:ss.SSS] 字符串（用于导出日志行）
 *
 * @param ts - Unix 毫秒时间戳
 * @returns 格式化后的时间戳字符串，例如 [14:05:32.017]
 */
function formatExportTimestamp(ts: number): string {
  const d = new Date(ts);
  const hh = d.getHours().toString().padStart(2, '0');
  const mm = d.getMinutes().toString().padStart(2, '0');
  const ss = d.getSeconds().toString().padStart(2, '0');
  const ms = d.getMilliseconds().toString().padStart(3, '0');
  return `[${hh}:${mm}:${ss}.${ms}]`;
}

/**
 * 将 Unix 毫秒时间戳格式化为 YYYYMMDDHHmmss 字符串（用于导出文件名）
 *
 * @param ts - Unix 毫秒时间戳
 * @returns 格式化后的字符串，例如 20260210143025
 */
function formatFilenameTimestamp(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

/**
 * 根据日志条目类型返回导出行中的方向前缀字符
 *
 * @param type - 日志条目类型
 * @returns '> '（发送）、'< '（接收）或 ''（系统消息）
 */
function getExportDirectionPrefix(type: SerialLogEntry['type']): string {
  switch (type) {
    case 'sent':
      return '> ';
    case 'received':
      return '< ';
    default:
      return '';
  }
}

/**
 * 遮蔽日志行中的 WiFi 密码敏感信息。
 * 检测包含 password 或 pwd 关键词的行，将其后的值替换为 ***。
 *
 * 支持多种常见格式：
 * - password=mySecret123
 * - password: "mySecret123"
 * - pwd='mySecret123'
 * - "password": "mySecret123"
 *
 * @param text - 原始日志文本
 * @returns 遮蔽密码后的文本
 *
 * @see requirements.md NFR-3.3
 */
function maskPasswordInLine(text: string): string {
  // 如果行中不包含 password 或 pwd 关键词，直接返回（快速路径）
  const lower = text.toLowerCase();
  if (!lower.includes('password') && !lower.includes('pwd')) {
    return text;
  }

  // 替换 password/pwd 后面紧跟的值内容为 ***
  // 匹配模式：关键词 + 可选空格 + 分隔符(=、:、"、') + 可选空格 + 值
  return text.replace(/(password|pwd)\s*([=:]\s*["']?)([^"',\s}\]]+)/gi, '$1$2***');
}

/**
 * 将日志条目数组转换为纯文本字符串，每行格式为：
 * [HH:mm:ss.SSS] > data  (发送)
 * [HH:mm:ss.SSS] < data  (接收)
 * [HH:mm:ss.SSS] data    (系统消息)
 *
 * 导出时自动遮蔽 WiFi 密码字段。
 *
 * @param entries - 日志条目数组
 * @returns 纯文本日志内容
 */
function convertLogsToText(entries: SerialLogEntry[]): string {
  return entries
    .map((entry) => {
      const timestamp = formatExportTimestamp(entry.timestamp);
      const prefix = getExportDirectionPrefix(entry.type);
      const maskedText = maskPasswordInLine(entry.text);
      return `${timestamp} ${prefix}${maskedText}`;
    })
    .join('\n');
}

/**
 * 触发浏览器文件下载。
 * 创建 Blob URL 并通过临时 anchor 元素触发下载，与项目中
 * ExportButton 组件使用的模式一致。
 *
 * @param content - 文件文本内容
 * @param filename - 下载文件名
 */
function downloadTextFile(content: string, filename: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();

  // 清理临时 DOM 元素和 Blob URL
  setTimeout(() => {
    URL.revokeObjectURL(url);
    document.body.removeChild(anchor);
  }, 100);
}

// ---------------------------------------------------------------------------
// Error Suggestion Helpers (Task 15.3)
// ---------------------------------------------------------------------------

/**
 * 错误关键词到建议操作的映射表。
 * 用于在串口连接/写入失败时，根据后端返回的错误信息生成用户可操作的建议。
 *
 * @see requirements.md 需求 9.1, 9.2, NFR-4.1
 */
const ERROR_SUGGESTION_MAP: Array<{ keyword: string; suggestion: string }> = [
  { keyword: '占用', suggestion: '请关闭占用串口的程序后重试' },
  { keyword: 'busy', suggestion: '请关闭占用串口的程序后重试' },
  { keyword: '未找到', suggestion: '请检查 USB 连接是否牢固' },
  { keyword: 'not found', suggestion: '请检查 USB 连接是否牢固' },
  { keyword: '无响应', suggestion: '请检查设备是否正常运行' },
  { keyword: '超时', suggestion: '请检查设备是否正常运行，尝试重新插拔 USB' },
  { keyword: 'timeout', suggestion: '请检查设备是否正常运行，尝试重新插拔 USB' },
  { keyword: '已断开', suggestion: '请重新连接 USB 后重试' },
  { keyword: 'disconnect', suggestion: '请重新连接 USB 后重试' },
];

/**
 * 根据错误消息匹配建议操作。
 * 遍历 ERROR_SUGGESTION_MAP 查找首个匹配的关键词，返回对应建议。
 * 如果没有匹配，返回通用建议。
 *
 * @param errorMsg - 后端返回的错误消息
 * @returns 建议操作文本
 */
function getSuggestionForError(errorMsg: string): string {
  const lower = errorMsg.toLowerCase();
  for (const { keyword, suggestion } of ERROR_SUGGESTION_MAP) {
    if (lower.includes(keyword.toLowerCase())) {
      return suggestion;
    }
  }
  return '请检查设备连接状态后重试';
}

/**
 * 显示带有建议操作的错误提示。
 * 将错误信息和建议操作合并为一条消息，通过 Arco Design Message.error() 显示。
 *
 * @param errorMsg - 错误描述
 */
function showErrorWithSuggestion(errorMsg: string): void {
  const suggestion = getSuggestionForError(errorMsg);
  Message.error({
    content: `${errorMsg}。${suggestion}`,
    duration: 5000,
  });
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

/**
 * 串口监视器抽屉
 *
 * 使用 Arco Design Drawer 从右侧滑出，宽度 600px。
 * 内部管理串口连接状态、日志条目和命令发送。
 * 组件卸载（或抽屉关闭并 unmount）时自动断开串口连接。
 */
const SerialMonitorDrawer: React.FC<SerialMonitorDrawerProps> = ({ visible, defaultPort, onClose }) => {
  // -------------------------------------------------------------------------
  // State
  // -------------------------------------------------------------------------

  /** 波特率 */
  const [baudRate, setBaudRate] = useState<number>(DEFAULT_BAUD_RATE);

  /** 是否已连接 */
  const [connected, setConnected] = useState(false);

  /** 连接/断开操作是否正在进行 */
  const [loading, setLoading] = useState(false);

  /** 日志条目数组 */
  const [logs, setLogs] = useState<SerialLogEntry[]>([]);

  /** 过滤输入框的实时值（未经防抖） */
  const [filterInput, setFilterInput] = useState('');

  /** 防抖后的过滤关键词（实际用于日志过滤） */
  const [debouncedFilter, setDebouncedFilter] = useState('');

  // -------------------------------------------------------------------------
  // Refs
  // -------------------------------------------------------------------------

  /** data 事件监听的取消函数，用于断开时清理 */
  const dataUnsubscribeRef = useRef<(() => void) | null>(null);

  /** 当前连接的端口，用于卸载时自动断开 */
  const connectedPortRef = useRef<string | null>(null);

  /** 过滤防抖定时器 ID */
  const filterTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // -------------------------------------------------------------------------
  // 日志过滤：防抖 + useMemo
  // -------------------------------------------------------------------------

  /**
   * 当 filterInput 变化时，延迟 FILTER_DEBOUNCE_MS 后更新 debouncedFilter。
   * 避免高频输入导致大量日志过滤计算。
   */
  useEffect(() => {
    // 清除上一次未触发的定时器
    if (filterTimerRef.current !== null) {
      clearTimeout(filterTimerRef.current);
    }

    filterTimerRef.current = setTimeout(() => {
      setDebouncedFilter(filterInput.trim());
      filterTimerRef.current = null;
    }, FILTER_DEBOUNCE_MS);

    return () => {
      if (filterTimerRef.current !== null) {
        clearTimeout(filterTimerRef.current);
        filterTimerRef.current = null;
      }
    };
  }, [filterInput]);

  /**
   * 根据防抖后的关键词过滤日志。
   * 关键词为空时返回全部日志，否则仅返回文本中包含关键词的行（不区分大小写）。
   */
  const filteredLogs = useMemo(() => {
    if (!debouncedFilter) {
      return logs;
    }
    const keyword = debouncedFilter.toLowerCase();
    return logs.filter((entry) => entry.text.toLowerCase().includes(keyword));
  }, [logs, debouncedFilter]);

  // -------------------------------------------------------------------------
  // 连接/断开逻辑
  // -------------------------------------------------------------------------

  /**
   * 连接串口：
   * 1. 调用 ipcBridge.hwSerial.open.invoke()
   * 2. 成功后注册 data 事件监听，将接收到的数据追加到 logs
   */
  const handleConnect = useCallback(async () => {
    if (!defaultPort) {
      Message.warning('未指定串口端口');
      return;
    }

    setLoading(true);
    try {
      const response = await ipcBridge.hwSerial.open.invoke({
        port: defaultPort,
        baudRate,
      });

      if (!response.success) {
        // 使用带建议操作的错误提示（需求 9.1, 9.2, NFR-4.1）
        showErrorWithSuggestion(response.error || '串口连接失败');
        return;
      }

      // 连接成功，注册 data 事件监听
      const unsubscribe = ipcBridge.hwSerial.data.on((event: SerialDataEvent) => {
        // 仅处理当前端口的数据
        if (event.port !== defaultPort) return;

        setLogs((prev) => [
          ...prev,
          {
            text: event.data,
            type: 'received',
            timestamp: event.timestamp,
          },
        ]);
      });

      dataUnsubscribeRef.current = unsubscribe;
      connectedPortRef.current = defaultPort;
      setConnected(true);

      // 添加一条系统日志
      setLogs((prev) => [
        ...prev,
        {
          text: `已连接到 ${defaultPort}，波特率 ${baudRate}`,
          type: 'system',
          timestamp: Date.now(),
        },
      ]);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      showErrorWithSuggestion(`串口连接失败: ${errMsg}`);
    } finally {
      setLoading(false);
    }
  }, [defaultPort, baudRate]);

  /**
   * 断开串口：
   * 1. 取消 data 事件监听
   * 2. 调用 ipcBridge.hwSerial.close.invoke()
   */
  const handleDisconnect = useCallback(async () => {
    const port = connectedPortRef.current;
    if (!port) return;

    setLoading(true);
    try {
      // 先取消 data 监听
      if (dataUnsubscribeRef.current) {
        dataUnsubscribeRef.current();
        dataUnsubscribeRef.current = null;
      }

      await ipcBridge.hwSerial.close.invoke({ port });

      setConnected(false);
      connectedPortRef.current = null;

      // 添加一条系统日志
      setLogs((prev) => [
        ...prev,
        {
          text: `已断开 ${port}`,
          type: 'system',
          timestamp: Date.now(),
        },
      ]);
    } catch (err) {
      Message.error(`串口断开失败: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoading(false);
    }
  }, []);

  // -------------------------------------------------------------------------
  // 发送命令
  // -------------------------------------------------------------------------

  /**
   * 发送命令到串口：
   * 调用 ipcBridge.hwSerial.write.invoke()，并在日志中记录发送内容
   */
  const handleSendCommand = useCallback(async (command: string) => {
    const port = connectedPortRef.current;
    if (!port) return;

    try {
      const response = await ipcBridge.hwSerial.write.invoke({
        port,
        data: command + '\n',
      });

      if (!response.success) {
        // 发送命令失败时显示带建议的错误提示（需求 NFR-4.1）
        showErrorWithSuggestion(response.error || '命令发送失败');
        return;
      }

      // 记录发送的命令到日志
      setLogs((prev) => [
        ...prev,
        {
          text: command,
          type: 'sent',
          timestamp: Date.now(),
        },
      ]);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      showErrorWithSuggestion(`命令发送失败: ${errMsg}`);
    }
  }, []);

  // -------------------------------------------------------------------------
  // 清除日志
  // -------------------------------------------------------------------------

  /** 清除所有日志条目 */
  const handleClearLogs = useCallback(() => {
    setLogs([]);
  }, []);

  // -------------------------------------------------------------------------
  // 导出日志
  // -------------------------------------------------------------------------

  /**
   * 导出当前所有日志为 .log 文本文件。
   *
   * 行为：
   * 1. 将日志数组转为纯文本，每行格式 [HH:mm:ss.SSS] > data 或 [HH:mm:ss.SSS] < data
   * 2. 自动遮蔽包含 password/pwd 关键词的行中的值（替换为 ***）
   * 3. 文件名格式：serial-{port}-{YYYYMMDDHHmmss}.log
   * 4. 使用 Blob + URL.createObjectURL + anchor 下载方式
   *
   * @see requirements.md 需求 6.1, NFR-3.3
   */
  const handleExportLogs = useCallback(() => {
    if (logs.length === 0) {
      Message.warning('暂无日志可导出');
      return;
    }

    try {
      // 生成导出文本内容（含密码遮蔽）
      const textContent = convertLogsToText(logs);

      // 生成文件名：serial-{port}-{YYYYMMDDHHmmss}.log
      // 将端口路径中的特殊字符替换为安全字符（如 COM15 保持不变，/dev/tty.usbserial 替换斜杠）
      const safePort = (defaultPort || 'unknown').replace(/[/\\:]/g, '-');
      const timestamp = formatFilenameTimestamp(Date.now());
      const filename = `serial-${safePort}-${timestamp}.log`;

      // 触发文件下载
      downloadTextFile(textContent, filename);

      Message.success(`已导出 ${logs.length} 条日志`);
    } catch (err) {
      console.error('[SerialMonitorDrawer] Export failed:', err);
      Message.error('日志导出失败，请重试');
    }
  }, [logs, defaultPort]);

  // -------------------------------------------------------------------------
  // 组件卸载时自动断开
  // -------------------------------------------------------------------------

  useEffect(() => {
    return () => {
      // 组件卸载时，如果仍处于连接状态则自动断开
      if (dataUnsubscribeRef.current) {
        dataUnsubscribeRef.current();
        dataUnsubscribeRef.current = null;
      }

      const port = connectedPortRef.current;
      if (port) {
        // 异步断开，不阻塞卸载
        ipcBridge.hwSerial.close.invoke({ port }).catch(() => {
          // 静默处理卸载时的断开错误
        });
        connectedPortRef.current = null;
      }
    };
  }, []);

  // -------------------------------------------------------------------------
  // Drawer 自定义标题
  // -------------------------------------------------------------------------

  const drawerTitle = (
    <div className='flex items-center gap-8px'>
      <span>串口监视器</span>
      {connected && (
        <Tag color='green' size='small'>
          已连接
        </Tag>
      )}
    </div>
  );

  // -------------------------------------------------------------------------
  // JSX
  // -------------------------------------------------------------------------

  return (
    <Drawer title={drawerTitle} visible={visible} onCancel={onClose} footer={null} width={600} unmountOnExit>
      <div className='h-full flex flex-col gap-12px'>
        {/* 顶部控件区域 */}
        <div className='flex items-center gap-8px flex-wrap'>
          {/* 端口显示（只读） */}
          <div className='flex items-center gap-4px'>
            <span className='text-13px text-[var(--color-text-2)] whitespace-nowrap'>端口:</span>
            <span className='text-13px font-mono font-500'>{defaultPort || '未指定'}</span>
          </div>

          {/* 波特率选择 */}
          <Select size='small' value={baudRate} onChange={setBaudRate} disabled={connected} style={{ width: 110 }} options={BAUD_RATE_OPTIONS} />

          <Space size={4}>
            {/* 连接/断开按钮 */}
            {!connected ? (
              <Button type='primary' size='small' icon={<LinkTwo theme='outline' size='14' />} loading={loading} disabled={!defaultPort} onClick={handleConnect}>
                连接
              </Button>
            ) : (
              <Button type='primary' status='danger' size='small' icon={<Connect theme='outline' size='14' />} loading={loading} onClick={handleDisconnect}>
                断开
              </Button>
            )}

            {/* 清除按钮 */}
            <Button size='small' icon={<Delete theme='outline' size='14' />} onClick={handleClearLogs}>
              清除
            </Button>

            {/* 导出日志按钮 */}
            <Button size='small' icon={<Download theme='outline' size='14' fill='currentColor' />} disabled={logs.length === 0} onClick={handleExportLogs}>
              导出日志
            </Button>
          </Space>

          {/* 日志过滤输入框 */}
          <Input size='small' allowClear placeholder='过滤日志...' prefix={<Search theme='outline' size='14' />} value={filterInput} onChange={setFilterInput} style={{ width: 180 }} />
        </div>

        {/* 中部：日志查看器 */}
        <div className='flex-1 min-h-0'>
          <SerialLogViewer logs={filteredLogs} highlightKeyword={debouncedFilter} />
        </div>

        {/* 底部：命令输入框 */}
        <SerialCommandInput onSend={handleSendCommand} disabled={!connected} placeholder={connected ? '输入命令...' : '请先连接串口'} />
      </div>
    </Drawer>
  );
};

export default SerialMonitorDrawer;
