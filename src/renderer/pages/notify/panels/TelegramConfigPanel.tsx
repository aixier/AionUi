/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - TelegramConfigPanel
 * @mda CIM: UC-05 -> PIM: AS-05 -> PSM: RC-05 NotifySettingsPage -> CODE: TelegramConfigPanel
 *
 * Telegram notification channel configuration panel.
 * Displayed inside a Modal/Drawer when user clicks "Configure" on the Telegram channel card.
 * Fields: Bot Token, Chat ID.
 */

import { Form, Input, Modal, Message } from '@arco-design/web-react';
import React, { useCallback, useState } from 'react';

const FormItem = Form.Item;

// ==================== Types ====================

export interface TelegramConfigPanelProps {
  /** Whether the panel is visible */
  visible: boolean;
  /** Callback to close the panel */
  onClose: () => void;
  /** Callback to save configuration */
  onSave: (channelType: string, config: Record<string, unknown>) => Promise<void>;
}

// ==================== Component ====================

/**
 * Telegram configuration panel
 * Collects bot token and chat ID for Telegram notifications.
 */
const TelegramConfigPanel: React.FC<TelegramConfigPanelProps> = ({ visible, onClose, onSave }) => {
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);

  /** Handle form submission */
  const handleSave = useCallback(async () => {
    try {
      const values = await form.validate();
      setSaving(true);
      await onSave('TELEGRAM', {
        botToken: values.botToken,
        chatId: values.chatId,
      });
      Message.success('Telegram 配置已保存');
      onClose();
    } catch (error) {
      // Form validation errors are handled by Arco Design automatically.
      // Only log unexpected errors.
      if (error instanceof Error) {
        console.error('[TelegramConfigPanel] Save failed:', error);
        Message.error('保存失败: ' + error.message);
      }
    } finally {
      setSaving(false);
    }
  }, [form, onSave, onClose]);

  /** Reset form when modal closes */
  const handleClose = useCallback(() => {
    form.resetFields();
    onClose();
  }, [form, onClose]);

  return (
    <Modal title='配置 Telegram 通知' visible={visible} onCancel={handleClose} onOk={handleSave} confirmLoading={saving} okText='保存' cancelText='取消' unmountOnExit>
      <Form form={form} layout='vertical'>
        <FormItem label='Bot Token' field='botToken' rules={[{ required: true, message: '请输入 Bot Token' }]} extra='从 @BotFather 获取的 Bot API Token'>
          <Input placeholder='123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11' />
        </FormItem>
        <FormItem label='Chat ID' field='chatId' rules={[{ required: true, message: '请输入 Chat ID' }]} extra='目标聊天的 ID，可通过 @userinfobot 获取'>
          <Input placeholder='-1001234567890' />
        </FormItem>
      </Form>
    </Modal>
  );
};

export default TelegramConfigPanel;
