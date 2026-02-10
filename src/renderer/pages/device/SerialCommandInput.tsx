/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - SerialCommandInput
 * @mda CIM: UC-02/UC-05 -> PIM: DS-05 SerialMonitor -> PSM: RC-02 DevicePanel -> CODE: 本文件
 *
 * 串口命令输入组件
 * 提供命令输入框和"发送"按钮，支持 Enter 键发送命令，
 * 以及上/下方向键浏览命令历史记录（最多保留 100 条）。
 * 作为 SerialMonitorDrawer 的子组件使用。
 */

import { Button, Input } from '@arco-design/web-react';
import { Send } from '@icon-park/react';
import React, { useCallback, useRef, useState } from 'react';

import { STORAGE_KEYS } from '@/common/storageKeys';

/** 命令历史记录的最大保留条数 */
const MAX_HISTORY_SIZE = 100;

/**
 * 从 localStorage 中读取持久化的命令历史记录。
 * 使用 try-catch 包裹以防止损坏的数据导致崩溃。
 */
function loadHistoryFromStorage(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.HW_SERIAL_COMMAND_HISTORY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    // 校验解析结果确实是字符串数组
    if (Array.isArray(parsed) && parsed.every((item) => typeof item === 'string')) {
      return parsed.slice(-MAX_HISTORY_SIZE);
    }
    return [];
  } catch {
    return [];
  }
}

/**
 * 将命令历史记录写入 localStorage。
 * 使用 try-catch 包裹以防止写入失败时中断组件运行。
 */
function saveHistoryToStorage(history: string[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.HW_SERIAL_COMMAND_HISTORY, JSON.stringify(history));
  } catch {
    // 写入失败（如存储空间不足）时静默忽略，不影响组件正常使用
  }
}

export interface SerialCommandInputProps {
  /** 用户发送命令时的回调 */
  onSend: (command: string) => void;
  /** 输入是否禁用（例如串口未连接时） */
  disabled?: boolean;
  /** 输入框占位文本 */
  placeholder?: string;
}

/**
 * 串口命令输入组件
 *
 * 功能说明：
 * - 用户在输入框中键入命令，按 Enter 键或点击"发送"按钮发送
 * - 发送后命令被追加到历史记录（避免连续重复项）
 * - 上方向键浏览历史中更早的命令，下方向键浏览更近的命令或回到当前输入
 * - 进入历史浏览时自动保存当前输入，退出浏览时恢复
 */
const SerialCommandInput: React.FC<SerialCommandInputProps> = ({ onSend, disabled = false, placeholder = '输入命令...' }) => {
  /** 当前输入框的文本值 */
  const [value, setValue] = useState('');

  /** 已发送命令的历史记录数组（初始化时从 localStorage 恢复） */
  const [history, setHistory] = useState<string[]>(loadHistoryFromStorage);

  /**
   * 历史记录浏览的当前索引。
   * -1 表示不在历史浏览状态（用户正在编辑新输入）。
   * 使用 ref 避免频繁触发重渲染。
   */
  const historyIndexRef = useRef(-1);

  /**
   * 进入历史浏览前保存的当前输入文本。
   * 当用户从历史浏览回到最新状态时恢复此值。
   */
  const savedInputRef = useRef('');

  /**
   * 发送命令逻辑：
   * 1. 去除首尾空白，空值则跳过
   * 2. 调用 onSend 回调
   * 3. 追加到历史记录（跳过连续重复，超出上限则裁剪）
   * 4. 重置输入和历史浏览状态
   */
  const handleSend = useCallback(() => {
    const trimmed = value.trim();
    if (!trimmed) return;

    onSend(trimmed);

    setHistory((prev) => {
      // 避免连续重复的命令
      if (prev.length > 0 && prev[prev.length - 1] === trimmed) {
        return prev;
      }
      const next = [...prev, trimmed];
      // 超出最大条数时移除最早的记录
      const trimmedHistory = next.length > MAX_HISTORY_SIZE ? next.slice(-MAX_HISTORY_SIZE) : next;
      // 同步持久化到 localStorage
      saveHistoryToStorage(trimmedHistory);
      return trimmedHistory;
    });

    setValue('');
    historyIndexRef.current = -1;
    savedInputRef.current = '';
  }, [value, onSend]);

  /**
   * 键盘事件处理：
   * - Enter（非 Shift）：发送命令
   * - ArrowUp：向上浏览历史（更早的命令）
   * - ArrowDown：向下浏览历史（更近的命令）或回到当前输入
   */
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleSend();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (history.length === 0) return;

        if (historyIndexRef.current === -1) {
          // 首次进入历史浏览，保存当前输入
          savedInputRef.current = value;
          historyIndexRef.current = history.length - 1;
        } else if (historyIndexRef.current > 0) {
          // 向更早的历史移动
          historyIndexRef.current--;
        }
        setValue(history[historyIndexRef.current]);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (historyIndexRef.current === -1) return;

        if (historyIndexRef.current < history.length - 1) {
          // 向更近的历史移动
          historyIndexRef.current++;
          setValue(history[historyIndexRef.current]);
        } else {
          // 已到历史末尾，恢复保存的输入
          historyIndexRef.current = -1;
          setValue(savedInputRef.current);
        }
      }
    },
    [handleSend, history, value]
  );

  return (
    <div className='flex gap-8px items-center'>
      <Input className='flex-1' value={value} onChange={setValue} onKeyDown={handleKeyDown} placeholder={placeholder} disabled={disabled} allowClear />
      <Button type='primary' icon={<Send theme='outline' size='16' />} onClick={handleSend} disabled={disabled || !value.trim()}>
        发送
      </Button>
    </div>
  );
};

export default SerialCommandInput;
