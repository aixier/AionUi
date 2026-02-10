/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - EmailConfigPanel
 * @mda CIM: UC-05 -> PIM: AS-05 -> PSM: RC-05 NotifySettingsPage -> CODE: EmailConfigPanel
 *
 * Email notification channel configuration panel.
 * Displayed inside a Modal when user clicks "Configure" on the Email channel card.
 * Fields: SMTP host, port, user, password, from address, recipient address.
 */

import { Form, Input, InputNumber, Modal, Message } from '@arco-design/web-react';
import React, { useCallback, useState } from 'react';

const FormItem = Form.Item;

// ==================== Types ====================

export interface EmailConfigPanelProps {
  /** Whether the panel is visible */
  visible: boolean;
  /** Callback to close the panel */
  onClose: () => void;
  /** Callback to save configuration */
  onSave: (channelType: string, config: Record<string, unknown>) => Promise<void>;
}

// ==================== Component ====================

/**
 * Email configuration panel
 * Collects SMTP server details and email addresses for email notifications.
 */
const EmailConfigPanel: React.FC<EmailConfigPanelProps> = ({ visible, onClose, onSave }) => {
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);

  /** Handle form submission */
  const handleSave = useCallback(async () => {
    try {
      const values = await form.validate();
      setSaving(true);
      await onSave('EMAIL', {
        smtpHost: values.smtpHost,
        smtpPort: values.smtpPort,
        smtpUser: values.smtpUser,
        smtpPass: values.smtpPass,
        recipient: values.recipient,
      });
      Message.success('邮件通知配置已保存');
      onClose();
    } catch (error) {
      if (error instanceof Error) {
        console.error('[EmailConfigPanel] Save failed:', error);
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
    <Modal title='配置邮件通知' visible={visible} onCancel={handleClose} onOk={handleSave} confirmLoading={saving} okText='保存' cancelText='取消' unmountOnExit>
      <Form form={form} layout='vertical'>
        <FormItem label='SMTP 服务器' field='smtpHost' rules={[{ required: true, message: '请输入 SMTP 服务器地址' }]}>
          <Input placeholder='smtp.gmail.com' />
        </FormItem>
        <FormItem label='SMTP 端口' field='smtpPort' rules={[{ required: true, message: '请输入 SMTP 端口' }]} initialValue={465}>
          <InputNumber placeholder='465' min={1} max={65535} style={{ width: '100%' }} />
        </FormItem>
        <FormItem label='用户名' field='smtpUser' rules={[{ required: true, message: '请输入 SMTP 用户名' }]}>
          <Input placeholder='your-email@gmail.com' />
        </FormItem>
        <FormItem label='密码 / 授权码' field='smtpPass' rules={[{ required: true, message: '请输入密码或授权码' }]} extra='部分邮箱需要使用应用专用密码或授权码'>
          <Input.Password placeholder='请输入密码' />
        </FormItem>
        <FormItem
          label='收件人邮箱'
          field='recipient'
          rules={[
            { required: true, message: '请输入收件人邮箱' },
            { type: 'email', message: '请输入有效的邮箱地址' },
          ]}
        >
          <Input placeholder='recipient@example.com' />
        </FormItem>
      </Form>
    </Modal>
  );
};

export default EmailConfigPanel;
