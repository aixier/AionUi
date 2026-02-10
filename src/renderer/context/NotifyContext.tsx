/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module NotifyContext
 * @mda CIM: UC-05 通知配置 -> PIM: DS-06 NotifyService -> PSM: RC-05 NotifyContext -> CODE: 本文件
 *
 * 通知渠道上下文 - 提供通知渠道列表、配置、测试和启停能力。
 * 使用 ipcBridge.hwNotify 通道与主进程通信。
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ipcBridge } from '@/common';
import type { ChannelType } from '@/common/hwTypes';

/**
 * Notification channel information
 * 通知渠道信息（与 IPC-11 NotifyListResponse.channels 对齐）
 */
export interface NotifyChannel {
  type: ChannelType;
  name: string;
  status: 'not_configured' | 'configured' | 'test_passed';
  enabled: boolean;
  lastTestAt?: number;
}

/**
 * Notify context value interface
 * 通知上下文值接口
 */
export interface NotifyContextValue {
  /** 通知渠道列表 */
  channels: NotifyChannel[];
  /** 是否正在加载 */
  loading: boolean;
  /** 刷新渠道列表 */
  refreshChannels(): void;
  /** 配置通知渠道 */
  configureChannel(channelType: string, config: Record<string, unknown>): Promise<void>;
  /** 测试通知渠道 */
  testChannel(channelType: string): Promise<boolean>;
  /** 启用/禁用通知渠道 */
  toggleChannel(channelType: string, enabled: boolean): Promise<void>;
}

/**
 * Notify context
 * 通知上下文
 */
const NotifyContext = createContext<NotifyContextValue | null>(null);

/**
 * Notify context provider
 * 通知上下文提供者
 */
export const NotifyProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [channels, setChannels] = useState<NotifyChannel[]>([]);
  const [loading, setLoading] = useState(false);

  // 加载通知渠道列表
  const loadChannels = useCallback(async () => {
    setLoading(true);
    try {
      const response = await ipcBridge.hwNotify.list.invoke();
      setChannels(response.channels);
    } catch (error) {
      console.error('[NotifyContext] Failed to load channels:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadChannels();
  }, [loadChannels]);

  // 刷新渠道列表
  const refreshChannels = useCallback(() => {
    void loadChannels();
  }, [loadChannels]);

  // 配置通知渠道
  const configureChannel = useCallback(
    async (channelType: string, config: Record<string, unknown>) => {
      await ipcBridge.hwNotify.configure.invoke({
        channelType: channelType as ChannelType,
        config,
      });
      // 配置成功后刷新列表
      await loadChannels();
    },
    [loadChannels]
  );

  // 测试通知渠道
  const testChannel = useCallback(
    async (channelType: string): Promise<boolean> => {
      const response = await ipcBridge.hwNotify.test.invoke({
        channelType: channelType as ChannelType,
      });
      // 测试后刷新列表以更新状态
      await loadChannels();
      return response.success;
    },
    [loadChannels]
  );

  // 启用/禁用通知渠道
  const toggleChannel = useCallback(
    async (channelType: string, enabled: boolean) => {
      await ipcBridge.hwNotify.toggle.invoke({
        channelType: channelType as ChannelType,
        enabled,
      });
      // 操作成功后刷新列表
      await loadChannels();
    },
    [loadChannels]
  );

  const value = useMemo<NotifyContextValue>(
    () => ({
      channels,
      loading,
      refreshChannels,
      configureChannel,
      testChannel,
      toggleChannel,
    }),
    [channels, loading, refreshChannels, configureChannel, testChannel, toggleChannel]
  );

  return <NotifyContext.Provider value={value}>{children}</NotifyContext.Provider>;
};

/**
 * Hook to use notify context
 * 使用通知上下文的 Hook
 * @throws {Error} 必须在 NotifyProvider 内使用
 */
export const useNotifyContext = (): NotifyContextValue => {
  const context = useContext(NotifyContext);
  if (!context) {
    throw new Error('useNotifyContext must be used within NotifyProvider');
  }
  return context;
};
