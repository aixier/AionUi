/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module useNotifyChannels - 通知渠道 Hook
 * @mda CIM: UC-05 → PIM: DS-06 → PSM: Hooks/useNotifyChannels → CODE: 本文件
 *
 * 对 NotifyContext 的便捷封装，提供通知渠道列表、加载状态、
 * 刷新/配置/测试/启停等操作。
 *
 * 使用方式：
 * ```ts
 * const { channels, loading, refreshChannels, configureChannel, testChannel, toggleChannel } = useNotifyChannels();
 * ```
 */

import { useNotifyContext } from '@/renderer/context/NotifyContext';
import type { NotifyContextValue, NotifyChannel } from '@/renderer/context/NotifyContext';

/** useNotifyChannels 返回值接口 */
export interface UseNotifyChannelsReturn {
  /** 通知渠道列表 */
  channels: NotifyChannel[];
  /** 是否正在加载 */
  loading: boolean;
  /** 刷新渠道列表 */
  refreshChannels: () => void;
  /** 配置通知渠道 */
  configureChannel: (channelType: string, config: Record<string, unknown>) => Promise<void>;
  /** 测试通知渠道 */
  testChannel: (channelType: string) => Promise<boolean>;
  /** 启用/禁用通知渠道 */
  toggleChannel: (channelType: string, enabled: boolean) => Promise<void>;
}

/**
 * 通知渠道 Hook
 *
 * 对 NotifyContext 的薄封装，提供组件级便捷访问。
 * 必须在 NotifyProvider 内使用，否则抛出异常。
 */
export function useNotifyChannels(): UseNotifyChannelsReturn {
  const ctx: NotifyContextValue = useNotifyContext();

  return {
    channels: ctx.channels,
    loading: ctx.loading,
    refreshChannels: ctx.refreshChannels,
    configureChannel: ctx.configureChannel,
    testChannel: ctx.testChannel,
    toggleChannel: ctx.toggleChannel,
  };
}
