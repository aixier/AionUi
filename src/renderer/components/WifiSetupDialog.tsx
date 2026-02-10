/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module WifiSetupDialog - WiFi 配网 fallback 对话框
 * @mda CIM: UC-02 设备初始化 -> PIM: DE-03 -> PSM: RC-08 WifiSetupDialog -> CODE: 本文件
 *
 * 当 SmartConfig 自动配网失败时，提供手动 WiFi 配网的 fallback 界面。
 * 用户输入 WiFi SSID 和密码后，通过 ipcBridge.hwDevice.provision 发送凭证到设备。
 *
 * 功能特性：
 * - WiFi SSID 输入框
 * - WiFi 密码输入框（含显示/隐藏切换）
 * - "连接" 按钮发送 WiFi 凭证
 * - 连接进度/状态指示器
 * - 错误处理与重试选项
 */

import { Modal, Button, Input, Typography, Space, Message, Spin } from '@arco-design/web-react';
import { IconWifi, IconLock, IconCheck, IconClose } from '@arco-design/web-react/icon';
import React, { useState, useCallback, useEffect } from 'react';
import { ipcBridge } from '@/common';

const { Text, Title } = Typography;

// ==================== Types ====================

/** WifiSetupDialog 组件 Props */
interface WifiSetupDialogProps {
  /** 控制对话框显示/隐藏 */
  visible: boolean;
  /** 当前配网设备的 ID（用于配网请求中的端口定位） */
  deviceId: string;
  /** 关闭对话框回调 */
  onClose: () => void;
  /** 配网成功回调 */
  onSuccess?: () => void;
}

/** 配网连接状态 */
type ConnectionStatus = 'idle' | 'connecting' | 'success' | 'error';

// ==================== Constants ====================

/** 连接状态到 UI 配置的映射 */
const STATUS_CONFIG: Record<ConnectionStatus, { text: string; color: string }> = {
  idle: { text: '', color: '' },
  connecting: { text: '正在连接 WiFi...', color: 'var(--color-text-3)' },
  success: { text: 'WiFi 连接成功', color: 'rgb(var(--green-6))' },
  error: { text: '连接失败，请检查凭证后重试', color: 'rgb(var(--red-6))' },
};

// ==================== Component ====================

/**
 * WifiSetupDialog - WiFi 手动配网对话框
 *
 * 作为 SmartConfig 自动配网的 fallback 方案，允许用户手动输入 WiFi 名称
 * 和密码，通过 IPC 通道将凭证发送到 ESP32 设备完成配网。
 *
 * 使用 ipcBridge.hwDevice.provision (IPC-02) 进行配网通信。
 */
const WifiSetupDialog: React.FC<WifiSetupDialogProps> = ({ visible, deviceId, onClose, onSuccess }) => {
  // ---- State ----
  const [ssid, setSsid] = useState('');
  const [password, setPassword] = useState('');
  const [status, setStatus] = useState<ConnectionStatus>('idle');
  const [errorMessage, setErrorMessage] = useState('');

  // ---- Reset state when dialog opens ----
  useEffect(() => {
    if (visible) {
      setSsid('');
      setPassword('');
      setStatus('idle');
      setErrorMessage('');
    }
  }, [visible]);

  // ---- Handlers ----

  /**
   * 提交 WiFi 凭证进行配网
   * 调用 IPC-02 hw.device.provision 通道
   */
  const handleConnect = useCallback(async () => {
    if (!ssid.trim()) {
      void Message.warning('请输入 WiFi 名称');
      return;
    }

    setStatus('connecting');
    setErrorMessage('');

    try {
      const response = await ipcBridge.hwDevice.provision.invoke({
        port: deviceId,
        ssid: ssid.trim(),
        password,
      });

      if (response.success) {
        setStatus('success');
        void Message.success(`设备已连接，IP: ${response.ipAddress ?? '获取中...'}`);
        onSuccess?.();
      } else {
        setStatus('error');
        setErrorMessage(response.error ?? '配网失败，请检查 WiFi 凭证');
      }
    } catch (err) {
      setStatus('error');
      const message = err instanceof Error ? err.message : '发生未知错误';
      setErrorMessage(message);
    }
  }, [ssid, password, deviceId, onSuccess]);

  /**
   * 重试配网（重置状态到 idle）
   */
  const handleRetry = useCallback(() => {
    setStatus('idle');
    setErrorMessage('');
  }, []);

  /**
   * 关闭对话框（连接中时阻止关闭）
   */
  const handleClose = useCallback(() => {
    if (status === 'connecting') return;
    onClose();
  }, [status, onClose]);

  // ---- Derived state ----
  const isConnecting = status === 'connecting';
  const isSuccess = status === 'success';
  const isError = status === 'error';
  const canSubmit = ssid.trim().length > 0 && !isConnecting && !isSuccess;

  // ---- Render ----

  return (
    <Modal visible={visible} title='WiFi 配网' onCancel={handleClose} closable={!isConnecting} maskClosable={false} escToExit={!isConnecting} style={{ width: 420 }} footer={null} unmountOnExit>
      <div style={{ padding: '8px 0' }}>
        {/* WiFi SSID 输入 */}
        <div style={{ marginBottom: 16 }}>
          <Text style={{ display: 'block', marginBottom: 6, fontWeight: 500 }}>WiFi 名称</Text>
          <Input prefix={<IconWifi />} placeholder='输入 WiFi SSID' value={ssid} onChange={setSsid} disabled={isConnecting || isSuccess} allowClear size='large' />
        </div>

        {/* WiFi 密码输入 */}
        <div style={{ marginBottom: 20 }}>
          <Text style={{ display: 'block', marginBottom: 6, fontWeight: 500 }}>WiFi 密码</Text>
          <Input.Password prefix={<IconLock />} placeholder='输入 WiFi 密码' value={password} onChange={setPassword} disabled={isConnecting || isSuccess} size='large' />
        </div>

        {/* 连接状态指示 */}
        {status !== 'idle' && (
          <div
            style={{
              marginBottom: 16,
              padding: '10px 12px',
              borderRadius: 8,
              background: 'var(--color-fill-2)',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            {isConnecting && <Spin size={16} />}
            {isSuccess && <IconCheck style={{ color: 'rgb(var(--green-6))' }} />}
            {isError && <IconClose style={{ color: 'rgb(var(--red-6))' }} />}
            <Text style={{ color: STATUS_CONFIG[status].color }}>{errorMessage || STATUS_CONFIG[status].text}</Text>
          </div>
        )}

        {/* 操作按钮 */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          {isError && <Button onClick={handleRetry}>重试</Button>}
          {isSuccess ? (
            <Button type='primary' onClick={handleClose}>
              完成
            </Button>
          ) : (
            <Space>
              <Button onClick={handleClose} disabled={isConnecting}>
                取消
              </Button>
              <Button type='primary' onClick={() => void handleConnect()} disabled={!canSubmit} loading={isConnecting}>
                连接
              </Button>
            </Space>
          )}
        </div>
      </div>
    </Modal>
  );
};

export default WifiSetupDialog;
