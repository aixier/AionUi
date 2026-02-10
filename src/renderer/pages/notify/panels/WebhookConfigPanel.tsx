/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - WebhookConfigPanel
 * @mda CIM: UC-05 -> PIM: AS-05 -> PSM: RC-05 NotifySettingsPage -> CODE: WebhookConfigPanel
 *
 * Webhook notification channel configuration panel.
 * Displayed inside a Modal when user clicks "Configure" on the Webhook channel card.
 * Fields: URL, HTTP method (GET/POST), custom headers (JSON), body template.
 */

import { Form, Input, Modal, Message, Select } from '@arco-design/web-react';
import React, { useCallback, useState } from 'react';

const FormItem = Form.Item;
const { TextArea } = Input;

// ==================== Types ====================

export interface WebhookConfigPanelProps {
  /** Whether the panel is visible */
  visible: boolean;
  /** Callback to close the panel */
  onClose: () => void;
  /** Callback to save configuration */
  onSave: (channelType: string, config: Record<string, unknown>) => Promise<void>;
}

// ==================== Helpers ====================

/**
 * Validates that a string is valid JSON.
 * Returns true if valid or if the string is empty.
 */
function isValidJsonOrEmpty(value: string | undefined): boolean {
  if (!value || value.trim() === '') return true;
  try {
    JSON.parse(value);
    return true;
  } catch {
    return false;
  }
}

// ==================== Component ====================

/**
 * Webhook configuration panel
 * Collects URL, method, headers, and body template for webhook notifications.
 */
const WebhookConfigPanel: React.FC<WebhookConfigPanelProps> = ({ visible, onClose, onSave }) => {
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);

  /** Handle form submission */
  const handleSave = useCallback(async () => {
    try {
      const values = await form.validate();

      // Parse headers JSON string into object
      let headers: Record<string, string> = {};
      if (values.headers && values.headers.trim() !== '') {
        try {
          headers = JSON.parse(values.headers);
        } catch {
          Message.error('请求头 JSON 格式无效');
          return;
        }
      }

      setSaving(true);
      await onSave('WEBHOOK', {
        url: values.url,
        method: values.method,
        headers,
        bodyTemplate: values.bodyTemplate,
      });
      Message.success('Webhook 配置已保存');
      onClose();
    } catch (error) {
      if (error instanceof Error) {
        console.error('[WebhookConfigPanel] Save failed:', error);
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
    <Modal title='配置 Webhook 通知' visible={visible} onCancel={handleClose} onOk={handleSave} confirmLoading={saving} okText='保存' cancelText='取消' unmountOnExit style={{ width: 560 }}>
      <Form form={form} layout='vertical'>
        <FormItem
          label='请求 URL'
          field='url'
          rules={[
            { required: true, message: '请输入 Webhook URL' },
            { type: 'url', message: '请输入有效的 URL 地址' },
          ]}
        >
          <Input placeholder='https://example.com/webhook' />
        </FormItem>
        <FormItem label='请求方法' field='method' initialValue='POST' rules={[{ required: true, message: '请选择请求方法' }]}>
          <Select>
            <Select.Option value='GET'>GET</Select.Option>
            <Select.Option value='POST'>POST</Select.Option>
          </Select>
        </FormItem>
        <FormItem
          label='请求头 (JSON)'
          field='headers'
          rules={[
            {
              validator: (value: string | undefined, callback: (error?: string) => void) => {
                if (!isValidJsonOrEmpty(value)) {
                  callback('请输入有效的 JSON 格式');
                } else {
                  callback();
                }
              },
            },
          ]}
          extra='可选，JSON 格式的自定义请求头'
        >
          <TextArea placeholder='{"Content-Type": "application/json", "Authorization": "Bearer xxx"}' autoSize={{ minRows: 2, maxRows: 4 }} />
        </FormItem>
        <FormItem label='请求体模板' field='bodyTemplate' extra='可选，支持 {{message}} 和 {{title}} 变量占位符'>
          <TextArea placeholder='{"text": "{{title}}: {{message}}"}' autoSize={{ minRows: 3, maxRows: 6 }} />
        </FormItem>
      </Form>
    </Modal>
  );
};

export default WebhookConfigPanel;
