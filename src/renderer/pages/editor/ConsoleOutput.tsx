/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - ConsoleOutput
 * @mda CIM: UC-07 编辑脚本 -> PIM: AS-07 ScriptEditAppService -> PSM: RC-06 ConsoleOutput -> CODE: 本文件
 *
 * Console output panel for the Script Editor.
 * Displays push logs and device output with color-coded entries,
 * timestamps, auto-scroll, and a clear button.
 */

import React, { useEffect, useRef } from 'react';

// ==================== Types ====================

/** Log entry level for color coding */
export type LogLevel = 'info' | 'success' | 'error' | 'warning';

/** Single log entry */
export interface LogEntry {
  /** Log message text */
  message: string;
  /** Entry level (determines color) */
  level: LogLevel;
  /** Unix timestamp in milliseconds */
  timestamp: number;
}

/** ConsoleOutput component props */
export interface ConsoleOutputProps {
  /** Array of log entries to display */
  logs: LogEntry[];
  /** Callback to clear all logs */
  onClear: () => void;
}

// ==================== Helpers ====================

/** Color map for log levels */
const LEVEL_COLORS: Record<LogLevel, string> = {
  info: 'var(--color-text-2)',
  success: '#00b42a',
  error: '#f53f3f',
  warning: '#ff7d00',
};

/** Level label prefix */
const LEVEL_LABELS: Record<LogLevel, string> = {
  info: 'INFO',
  success: 'OK',
  error: 'ERR',
  warning: 'WARN',
};

/**
 * Format a Unix timestamp (ms) into HH:MM:SS
 */
function formatTimestamp(ts: number): string {
  const date = new Date(ts);
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

// ==================== Component ====================

/**
 * Console output panel component.
 * Renders a scrollable log area with monospace font, color-coded entries,
 * timestamp prefix, and auto-scroll to bottom on new entries.
 *
 * The clear button is managed externally by the parent toolbar;
 * onClear is provided as a prop for external triggers.
 */
const ConsoleOutput: React.FC<ConsoleOutputProps> = ({ logs }) => {
  const scrollRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to bottom when new log entries are added
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [logs]);

  return (
    <div
      ref={scrollRef}
      style={{
        height: '100%',
        overflowY: 'auto',
        backgroundColor: '#1e1e1e',
        padding: '8px 12px',
        fontFamily: '"Cascadia Code", "Fira Code", "Source Code Pro", Consolas, monospace',
        fontSize: 12,
        lineHeight: '20px',
      }}
    >
      {logs.length === 0 && <div style={{ color: 'var(--color-text-4, #666)', fontStyle: 'italic' }}>Console output will appear here...</div>}
      {logs.map((entry, index) => (
        <div
          key={`${entry.timestamp}-${index}`}
          style={{
            color: LEVEL_COLORS[entry.level],
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-all',
          }}
        >
          <span style={{ color: '#858585', marginRight: 8 }}>[{formatTimestamp(entry.timestamp)}]</span>
          <span style={{ color: LEVEL_COLORS[entry.level], fontWeight: 500, marginRight: 6 }}>{LEVEL_LABELS[entry.level]}</span>
          {entry.message}
        </div>
      ))}
    </div>
  );
};

export default ConsoleOutput;
