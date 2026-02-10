/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - SerialLogViewer
 * @mda CIM: UC-05 -> PIM: DM-02 SerialLogLine -> PSM: RC-05 SerialMonitorDrawer -> CODE: 本文件
 *
 * 串口日志查看器组件
 * 负责渲染串口监视器的日志显示区域，支持以下功能：
 * - 缓冲区机制，最大保留 10000 行日志
 * - 颜色编码：发送(蓝色, > 前缀)、接收(默认色, < 前缀)、[ERROR] 红色、[WARN] 橙色、时间戳灰色
 * - 使用 requestAnimationFrame 批量追加日志（每 16ms 合并一批），支持 >1000 行/秒
 * - 自动滚动开关：默认开启，手动上滚暂停，显示"回到底部"浮动按钮
 * - 时间戳开关：默认显示，格式 [HH:mm:ss.SSS]
 *
 * @see requirements.md 需求 5.3, 5.4, 5.7, 5.8, 5.9, 5.10, NFR-1.2
 */

import { Button, Tooltip } from '@arco-design/web-react';
import { Down } from '@icon-park/react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** 单条日志条目 */
export interface SerialLogEntry {
  /** 日志行文本内容 */
  text: string;
  /** 日志方向/类型 */
  type: 'sent' | 'received' | 'system';
  /** 时间戳（Unix 毫秒） */
  timestamp: number;
}

/** SerialLogViewer 组件属性 */
interface SerialLogViewerProps {
  /** 日志条目数组 — 父组件推入新条目，本组件负责渲染 */
  logs: SerialLogEntry[];
  /** 是否显示时间戳（由父组件控制） */
  showTimestamp?: boolean;
  /** 用户请求清空日志时的回调 */
  onClear?: () => void;
  /** 高亮关键词 — 非空时在日志文本中高亮匹配的部分（不区分大小写） */
  highlightKeyword?: string;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** 日志缓冲区最大行数 */
const MAX_LOG_LINES = 10_000;

/**
 * 自动滚动判定阈值（像素）。
 * 当 scrollTop + clientHeight >= scrollHeight - SCROLL_THRESHOLD 时，
 * 认为用户处于"底部"位置，自动滚动保持激活。
 */
const SCROLL_THRESHOLD = 30;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * 将 Unix 毫秒时间戳格式化为 [HH:mm:ss.SSS] 字符串
 *
 * @param ts - Unix 毫秒时间戳
 * @returns 格式化后的时间戳字符串，例如 [14:05:32.017]
 */
function formatTimestamp(ts: number): string {
  const d = new Date(ts);
  const hh = d.getHours().toString().padStart(2, '0');
  const mm = d.getMinutes().toString().padStart(2, '0');
  const ss = d.getSeconds().toString().padStart(2, '0');
  const ms = d.getMilliseconds().toString().padStart(3, '0');
  return `[${hh}:${mm}:${ss}.${ms}]`;
}

/**
 * 根据日志条目的类型和文本内容返回对应的 UnoCSS 颜色类名。
 *
 * 优先级：
 *   1. 文本包含 [ERROR] -> 红色
 *   2. 文本包含 [WARN]  -> 橙色
 *   3. type === 'sent'     -> 蓝色
 *   4. type === 'system'   -> 灰色 + 斜体
 *   5. type === 'received' -> 默认文本色
 */
function getColorClass(entry: SerialLogEntry): string {
  // 错误和警告级别优先于方向
  if (entry.text.includes('[ERROR]')) {
    return 'text-red-500';
  }
  if (entry.text.includes('[WARN]')) {
    return 'text-orange-500';
  }

  switch (entry.type) {
    case 'sent':
      return 'text-blue-500';
    case 'system':
      return 'text-gray-400 italic';
    case 'received':
    default:
      return '';
  }
}

/**
 * 根据日志条目类型返回方向前缀字符
 */
function getDirectionPrefix(type: SerialLogEntry['type']): string {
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
 * 将文本按关键词分段，匹配部分用 <mark> 标签包裹以高亮显示。
 * 不区分大小写匹配。当关键词为空时直接返回原文本。
 *
 * @param text    - 原始文本
 * @param keyword - 高亮关键词（不区分大小写）
 * @returns React 节点数组
 */
function highlightText(text: string, keyword: string): React.ReactNode {
  if (!keyword) {
    return text;
  }

  // 对关键词中的正则特殊字符进行转义
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'gi');
  const parts = text.split(regex);

  if (parts.length <= 1) {
    return text;
  }

  return parts.map((part, idx) => {
    // 奇数索引位置是匹配到的关键词片段
    if (idx % 2 === 1) {
      return (
        <mark key={idx} className='bg-yellow-200 text-inherit rounded-2px px-1px'>
          {part}
        </mark>
      );
    }
    return part;
  });
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

/**
 * 串口日志查看器
 *
 * 接收父组件通过 `logs` 属性推入的日志条目数组，使用 requestAnimationFrame
 * 批量渲染新增条目以保证高吞吐场景（>1000 行/秒）下的流畅度。
 *
 * 内部维护一个截断到 MAX_LOG_LINES 的渲染缓冲区（renderedLogs），当外部
 * logs 数组长度发生变化时检测新增条目并通过 RAF 合并追加到渲染缓冲区。
 *
 * 自动滚动默认开启，当用户手动向上滚动时暂停，并在日志区右下角显示
 * "回到底部"浮动按钮。点击按钮或新日志到达时（若 autoScroll 为 true）
 * 自动滚动到底部。
 */
const SerialLogViewer: React.FC<SerialLogViewerProps> = ({ logs, showTimestamp = true, onClear: _onClear, highlightKeyword }) => {
  // -------------------------------------------------------------------------
  // Refs
  // -------------------------------------------------------------------------

  /** 日志滚动容器的 DOM 引用 */
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  /** 已处理的 logs 数组长度，用于检测新增条目 */
  const processedLengthRef = useRef<number>(0);

  /** requestAnimationFrame 的 ID，用于清理 */
  const rafIdRef = useRef<number | null>(null);

  /** 待追加到渲染缓冲区的新条目暂存区 */
  const pendingEntriesRef = useRef<SerialLogEntry[]>([]);

  // -------------------------------------------------------------------------
  // State
  // -------------------------------------------------------------------------

  /** 实际渲染到 DOM 的日志缓冲区（截断到 MAX_LOG_LINES） */
  const [renderedLogs, setRenderedLogs] = useState<SerialLogEntry[]>([]);

  /** 自动滚动开关，默认开启 */
  const [isAutoScroll, setIsAutoScroll] = useState<boolean>(true);

  // 用 ref 保持 isAutoScroll 最新值，供 RAF 回调读取（避免闭包陈旧值）
  const isAutoScrollRef = useRef<boolean>(true);
  isAutoScrollRef.current = isAutoScroll;

  // -------------------------------------------------------------------------
  // RAF Batching: 累积新条目并每帧合并渲染
  // -------------------------------------------------------------------------

  /**
   * 将待渲染条目刷入 renderedLogs 状态并在需要时滚动到底部。
   * 此函数在 requestAnimationFrame 回调中执行，保证每帧最多触发一次状态更新。
   */
  const flushPendingEntries = useCallback(() => {
    rafIdRef.current = null;

    const pending = pendingEntriesRef.current;
    if (pending.length === 0) {
      return;
    }

    // 取出所有待追加条目并清空暂存区
    pendingEntriesRef.current = [];

    setRenderedLogs((prev) => {
      const merged = prev.concat(pending);
      // 超出缓冲区上限时，截掉最早的条目
      if (merged.length > MAX_LOG_LINES) {
        return merged.slice(merged.length - MAX_LOG_LINES);
      }
      return merged;
    });

    // 状态更新后在下一个微任务中滚动到底部（等待 DOM 更新）
    if (isAutoScrollRef.current) {
      requestAnimationFrame(() => {
        scrollToBottom();
      });
    }
  }, []);

  /**
   * 调度一次 RAF 刷新。如果当前帧已经调度过，则跳过（条目会在下一帧统一刷新）。
   */
  const scheduleFlush = useCallback(() => {
    if (rafIdRef.current === null) {
      rafIdRef.current = requestAnimationFrame(flushPendingEntries);
    }
  }, [flushPendingEntries]);

  // -------------------------------------------------------------------------
  // 检测 logs 属性变化，将新增条目推入暂存区
  // -------------------------------------------------------------------------

  useEffect(() => {
    const prevLength = processedLengthRef.current;
    const currentLength = logs.length;

    if (currentLength > prevLength) {
      // 提取新增条目
      const newEntries = logs.slice(prevLength, currentLength);
      pendingEntriesRef.current = pendingEntriesRef.current.concat(newEntries);
      scheduleFlush();
    } else if (currentLength < prevLength) {
      // logs 被清空（onClear 触发），重置渲染缓冲区
      pendingEntriesRef.current = [];
      setRenderedLogs([]);
    }

    processedLengthRef.current = currentLength;
  }, [logs, scheduleFlush]);

  // -------------------------------------------------------------------------
  // 清理 RAF
  // -------------------------------------------------------------------------

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, []);

  // -------------------------------------------------------------------------
  // 自动滚动逻辑
  // -------------------------------------------------------------------------

  /** 滚动到日志区底部 */
  const scrollToBottom = useCallback(() => {
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, []);

  /**
   * 处理滚动容器的 scroll 事件。
   * 当用户手动向上滚动（离开底部区域）时暂停自动滚动；
   * 当用户手动滚回底部时恢复自动滚动。
   */
  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    const isAtBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - SCROLL_THRESHOLD;

    if (isAtBottom && !isAutoScrollRef.current) {
      setIsAutoScroll(true);
    } else if (!isAtBottom && isAutoScrollRef.current) {
      setIsAutoScroll(false);
    }
  }, []);

  /**
   * "回到底部"按钮点击处理：恢复自动滚动并立即滚到底部
   */
  const handleScrollToBottom = useCallback(() => {
    setIsAutoScroll(true);
    scrollToBottom();
  }, [scrollToBottom]);

  // -------------------------------------------------------------------------
  // 渲染单行日志
  // -------------------------------------------------------------------------

  /** 将单条日志条目渲染为一行 DOM */
  const renderLine = useCallback(
    (entry: SerialLogEntry, index: number) => {
      const timestamp = showTimestamp ? formatTimestamp(entry.timestamp) : '';
      const prefix = getDirectionPrefix(entry.type);
      const colorClass = getColorClass(entry);
      const textContent = highlightKeyword ? highlightText(entry.text, highlightKeyword) : entry.text;

      return (
        <div key={index} className={`font-mono text-13px leading-20px whitespace-pre-wrap break-all ${colorClass}`}>
          {timestamp && <span className='text-gray-400 mr-4px select-text'>{timestamp}</span>}
          <span className='select-text'>
            {prefix}
            {textContent}
          </span>
        </div>
      );
    },
    [showTimestamp, highlightKeyword]
  );

  /** 预计算渲染行列表 */
  const renderedLines = useMemo(() => renderedLogs.map((entry, idx) => renderLine(entry, idx)), [renderedLogs, renderLine]);

  // -------------------------------------------------------------------------
  // JSX
  // -------------------------------------------------------------------------

  return (
    <div className='h-full flex flex-col relative'>
      {/* 日志滚动区域 */}
      <div ref={scrollContainerRef} className='flex-1 overflow-y-auto bg-[var(--color-fill-1)] rounded-4px p-8px font-mono text-13px' onScroll={handleScroll}>
        {renderedLines.length === 0 ? <div className='h-full flex items-center justify-center text-gray-400 text-12px select-none'>暂无日志数据</div> : renderedLines}
      </div>

      {/* "回到底部"浮动按钮 — 仅在自动滚动暂停时显示 */}
      {!isAutoScroll && (
        <div className='absolute bottom-12px right-20px z-10'>
          <Tooltip content='回到底部' position='left'>
            <Button type='primary' shape='circle' size='small' icon={<Down theme='outline' size='14' fill='currentColor' />} onClick={handleScrollToBottom} />
          </Tooltip>
        </div>
      )}
    </div>
  );
};

export default SerialLogViewer;
