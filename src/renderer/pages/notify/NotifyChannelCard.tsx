/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - NotifyChannelCard
 * @mda CIM: UC-05 -> PIM: AS-05 -> PSM: RC-05 NotifySettingsPage -> CODE: NotifyChannelCard
 *
 * Individual notification channel card component.
 * Displays channel icon, name, type, enable/disable switch, status badge,
 * and action buttons (Configure / Test).
 */

import { Badge, Button, Card, Space, Switch, Tag, Typography } from '@arco-design/web-react';
import { Computer, Send, Earth, Mail, LinkCloud, Remind } from '@icon-park/react';
import React, { useCallback, useMemo, useState } from 'react';
import type { NotifyChannel } from '@/renderer/context/NotifyContext';
import type { ChannelType } from '@/common/hwTypes';

const { Text } = Typography;

// ==================== Types ====================

export interface NotifyChannelCardProps {
  /** Notification channel data */
  channel: NotifyChannel;
  /** Callback when enable/disable toggle changes */
  onToggle: (channelType: string, enabled: boolean) => Promise<void>;
  /** Callback when test button is clicked */
  onTest: (channelType: string) => Promise<boolean>;
  /** Callback when configure button is clicked */
  onConfigure: (channel: NotifyChannel) => void;
}

// ==================== Helpers ====================

/** Channel type display names */
const CHANNEL_LABELS: Record<ChannelType, string> = {
  DESKTOP: '桌面通知',
  TELEGRAM: 'Telegram',
  SERVERCHAN: 'Server酱',
  BARK: 'Bark',
  EMAIL: '邮件通知',
  WEBHOOK: 'Webhook',
};

/** Channel type descriptions */
const CHANNEL_DESCRIPTIONS: Record<ChannelType, string> = {
  DESKTOP: '使用系统原生通知推送告警信息',
  TELEGRAM: '通过 Telegram Bot 发送消息到指定聊天',
  SERVERCHAN: '通过 Server酱 推送到微信',
  BARK: '通过 Bark 推送到 iPhone',
  EMAIL: '通过 SMTP 发送邮件通知',
  WEBHOOK: '通过自定义 Webhook 发送 HTTP 请求',
};

/**
 * Returns an icon component based on the channel type.
 */
function getChannelIcon(type: ChannelType): React.ReactNode {
  const iconProps = { theme: 'outline' as const, size: '24', fill: 'currentColor' };
  switch (type) {
    case 'DESKTOP':
      return <Computer {...iconProps} />;
    case 'TELEGRAM':
      return <Send {...iconProps} />;
    case 'SERVERCHAN':
      return <Remind {...iconProps} />;
    case 'BARK':
      return <Remind {...iconProps} />;
    case 'EMAIL':
      return <Mail {...iconProps} />;
    case 'WEBHOOK':
      return <LinkCloud {...iconProps} />;
    default:
      return <Earth {...iconProps} />;
  }
}

/**
 * Returns status badge color and text.
 */
function getStatusInfo(status: NotifyChannel['status']): { color: string; text: string } {
  switch (status) {
    case 'test_passed':
      return { color: 'green', text: '已连接' };
    case 'configured':
      return { color: 'blue', text: '已配置' };
    case 'not_configured':
    default:
      return { color: 'gray', text: '未配置' };
  }
}

// ==================== Component ====================

/**
 * Notification channel card
 * Displays one notification channel with status, toggle, and action buttons.
 */
const NotifyChannelCard: React.FC<NotifyChannelCardProps> = ({ channel, onToggle, onTest, onConfigure }) => {
  const [toggling, setToggling] = useState(false);
  const [testing, setTesting] = useState(false);

  const icon = useMemo(() => getChannelIcon(channel.type), [channel.type]);
  const statusInfo = useMemo(() => getStatusInfo(channel.status), [channel.status]);
  const label = CHANNEL_LABELS[channel.type] ?? channel.name;
  const description = CHANNEL_DESCRIPTIONS[channel.type] ?? '';

  /** Handle enable/disable toggle */
  const handleToggle = useCallback(
    async (checked: boolean) => {
      setToggling(true);
      try {
        await onToggle(channel.type, checked);
      } finally {
        setToggling(false);
      }
    },
    [channel.type, onToggle]
  );

  /** Handle test button click */
  const handleTest = useCallback(async () => {
    setTesting(true);
    try {
      await onTest(channel.type);
    } finally {
      setTesting(false);
    }
  }, [channel.type, onTest]);

  /** Handle configure button click */
  const handleConfigure = useCallback(() => {
    onConfigure(channel);
  }, [channel, onConfigure]);

  // Desktop notifications have no configuration panel (they are always available)
  const isDesktop = channel.type === 'DESKTOP';
  const canTest = channel.status !== 'not_configured' || isDesktop;

  return (
    <Card hoverable style={{ height: '100%' }}>
      {/* Header: icon + name + status tag */}
      <div className='flex items-center justify-between mb-12px'>
        <Space size='small'>
          <span className='flex items-center text-[var(--color-text-2)]'>{icon}</span>
          <Text bold>{label}</Text>
        </Space>
        <Tag size='small' color={statusInfo.color}>
          {statusInfo.text}
        </Tag>
      </div>

      {/* Description */}
      <div className='mb-12px'>
        <Text type='secondary' style={{ fontSize: 13 }}>
          {description}
        </Text>
      </div>

      {/* Enable/disable toggle */}
      <div className='flex items-center justify-between mb-12px'>
        <Text type='secondary' style={{ fontSize: 13 }}>
          {channel.enabled ? '已启用' : '已禁用'}
        </Text>
        <Switch size='small' checked={channel.enabled} loading={toggling} onChange={handleToggle} />
      </div>

      {/* Action buttons */}
      <div className='flex gap-8px'>
        {!isDesktop && (
          <Button type='outline' size='small' onClick={handleConfigure} style={{ flex: 1 }}>
            配置
          </Button>
        )}
        <Button type='secondary' size='small' loading={testing} disabled={!canTest} onClick={handleTest} style={{ flex: 1 }}>
          测试
        </Button>
      </div>

      {/* Last test time */}
      {channel.lastTestAt != null && channel.lastTestAt > 0 && (
        <div className='mt-8px'>
          <Text type='secondary' style={{ fontSize: 11 }}>
            上次测试: {new Date(channel.lastTestAt).toLocaleString()}
          </Text>
        </div>
      )}
    </Card>
  );
};

export default NotifyChannelCard;
