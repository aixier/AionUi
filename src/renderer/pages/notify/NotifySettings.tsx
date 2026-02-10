/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - NotifySettings
 * @mda CIM: UC-05 通知配置 -> PIM: AS-05 NotifyConfigAppService -> PSM: RC-05 NotifySettingsPage -> CODE: 本文件
 *
 * Main notification settings page.
 * Displays a card grid of notification channels, each with:
 * - Channel name, type, enabled/disabled toggle, status indicator
 * - "Test" button per channel to send test notification
 * - "Configure" button to open channel-specific config panel
 *
 * Uses useNotifyChannels hook for data and ipcBridge.hwNotify for IPC.
 */

import { Button, Grid, Message, Space, Spin, Typography } from '@arco-design/web-react';
import { Refresh } from '@icon-park/react';
import React, { useCallback, useState } from 'react';

import { useNotifyChannels } from '@/renderer/hooks/useNotifyChannels';
import type { NotifyChannel } from '@/renderer/context/NotifyContext';

import NotifyChannelCard from './NotifyChannelCard';
import TelegramConfigPanel from './panels/TelegramConfigPanel';
import EmailConfigPanel from './panels/EmailConfigPanel';
import WebhookConfigPanel from './panels/WebhookConfigPanel';

const { Title, Paragraph } = Typography;
const { Row, Col } = Grid;

// ==================== Types ====================

/** Which config panel is currently open */
type ActivePanel = 'TELEGRAM' | 'SERVERCHAN' | 'BARK' | 'EMAIL' | 'WEBHOOK' | null;

// ==================== Component ====================

/**
 * Notification settings page
 * Corresponds to PSM-02 RC-05 NotifySettingsPage design.
 */
const NotifySettings: React.FC = () => {
  const { channels, loading, refreshChannels, configureChannel, testChannel, toggleChannel } = useNotifyChannels();

  // Track which configuration panel is currently open
  const [activePanel, setActivePanel] = useState<ActivePanel>(null);

  /** Handle refresh button click */
  const handleRefresh = useCallback(() => {
    refreshChannels();
  }, [refreshChannels]);

  /** Handle channel toggle */
  const handleToggle = useCallback(
    async (channelType: string, enabled: boolean) => {
      try {
        await toggleChannel(channelType, enabled);
        Message.success(enabled ? '通知渠道已启用' : '通知渠道已禁用');
      } catch (error) {
        console.error('[NotifySettings] Toggle failed:', error);
        Message.error('操作失败，请重试');
      }
    },
    [toggleChannel]
  );

  /** Handle channel test */
  const handleTest = useCallback(
    async (channelType: string): Promise<boolean> => {
      try {
        const success = await testChannel(channelType);
        if (success) {
          Message.success('测试通知发送成功');
        } else {
          Message.warning('测试通知发送失败，请检查配置');
        }
        return success;
      } catch (error) {
        console.error('[NotifySettings] Test failed:', error);
        Message.error('测试失败，请检查网络连接');
        return false;
      }
    },
    [testChannel]
  );

  /** Handle configure button - opens the appropriate config panel */
  const handleConfigure = useCallback((channel: NotifyChannel) => {
    switch (channel.type) {
      case 'TELEGRAM':
      case 'SERVERCHAN':
      case 'BARK':
      case 'EMAIL':
      case 'WEBHOOK':
        setActivePanel(channel.type);
        break;
      default:
        // Desktop notifications have no configuration panel
        break;
    }
  }, []);

  /** Handle config panel save */
  const handleConfigSave = useCallback(
    async (channelType: string, config: Record<string, unknown>) => {
      await configureChannel(channelType, config);
    },
    [configureChannel]
  );

  /** Close active config panel */
  const handleClosePanel = useCallback(() => {
    setActivePanel(null);
  }, []);

  return (
    <div className='p-24px w-full box-border overflow-y-auto'>
      {/* Page header */}
      <div className='flex items-center justify-between mb-16px flex-wrap gap-12px'>
        <Typography>
          <Title heading={4} style={{ margin: 0 }}>
            通知设置
          </Title>
        </Typography>
        <Space size='medium'>
          <Button type='secondary' icon={<Refresh theme='outline' size='16' fill='currentColor' />} onClick={handleRefresh} loading={loading}>
            刷新
          </Button>
        </Space>
      </div>

      {/* Page description */}
      <Paragraph type='secondary' style={{ marginBottom: 16 }}>
        配置设备告警和事件的通知渠道。启用后，设备异常、告警触发等事件将通过对应渠道推送通知。
      </Paragraph>

      {/* Loading state */}
      {loading && channels.length === 0 && (
        <div className='flex justify-center py-48px'>
          <Spin size={32} />
        </div>
      )}

      {/* Empty state */}
      {!loading && channels.length === 0 && (
        <div className='text-center py-48px'>
          <Paragraph type='secondary'>暂无可用的通知渠道。请刷新重试或检查服务状态。</Paragraph>
        </div>
      )}

      {/* Channel card grid */}
      {channels.length > 0 && (
        <Row gutter={[16, 16]}>
          {channels.map((channel) => (
            <Col key={channel.type} xs={24} sm={12} md={8} lg={6}>
              <NotifyChannelCard channel={channel} onToggle={handleToggle} onTest={handleTest} onConfigure={handleConfigure} />
            </Col>
          ))}
        </Row>
      )}

      {/* Configuration panels */}
      <TelegramConfigPanel visible={activePanel === 'TELEGRAM'} onClose={handleClosePanel} onSave={handleConfigSave} />
      <EmailConfigPanel visible={activePanel === 'EMAIL'} onClose={handleClosePanel} onSave={handleConfigSave} />
      <WebhookConfigPanel visible={activePanel === 'WEBHOOK'} onClose={handleClosePanel} onSave={handleConfigSave} />
    </div>
  );
};

export default NotifySettings;
