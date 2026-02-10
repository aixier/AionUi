/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module FirmwareFlashDialog - 固件烧录进度对话框
 * @mda CIM: UC-02/UC-09 -> PIM: DE-05 -> PSM: RC-09 FirmwareFlashDialog -> CODE: 本文件
 *
 * 独立的固件烧录进度对话框，展示烧录全过程的实时状态。
 * 通过 ipcBridge.hwFirmware.flash 发起烧录，订阅 ipcBridge.hwFirmware.progress
 * 接收实时进度推送。
 *
 * 功能特性：
 * - 显示固件版本信息（当前 -> 目标）
 * - 订阅 IPC-07 hw.firmware.progress 实时进度推送
 * - 进度条显示百分比
 * - 日志输出区域展示烧录步骤
 * - 取消按钮（烧录开始前）/ 关闭按钮（完成后）
 * - 错误状态与重试选项
 */

import { Modal, Button, Progress, Typography, Space, Message } from '@arco-design/web-react';
import { IconCheck, IconClose } from '@arco-design/web-react/icon';
import React, { useState, useCallback, useEffect, useRef } from 'react';
import { ipcBridge } from '@/common';
import type { FlashProgress } from '@/common/hwTypes';

const { Text, Title } = Typography;

// ==================== Types ====================

/** FirmwareFlashDialog 组件 Props */
interface FirmwareFlashDialogProps {
  /** 控制对话框显示/隐藏 */
  visible: boolean;
  /** 设备 ID */
  deviceId: string;
  /** 串口路径（如 COM3） */
  port: string;
  /** 目标固件版本号（可选，用于显示版本信息） */
  firmwareVersion?: string;
  /** 关闭对话框回调 */
  onClose: () => void;
  /** 烧录完成回调 */
  onComplete?: () => void;
}

/** 烧录总体状态 */
type FlashStatus = 'idle' | 'flashing' | 'done' | 'error';

/** 日志条目 */
interface LogEntry {
  /** 日志时间戳 */
  time: string;
  /** 日志内容 */
  message: string;
  /** 日志级别 */
  level: 'info' | 'success' | 'error';
}

// ==================== Constants ====================

/** 烧录阶段到中文描述的映射 */
const STAGE_LABELS: Record<FlashProgress['stage'], string> = {
  connecting: '连接设备',
  erasing: '擦除 Flash',
  writing: '写入固件',
  verifying: '校验固件',
  done: '烧录完成',
  error: '烧录出错',
};

/** 日志输出区域最大显示条数 */
const MAX_LOG_ENTRIES = 200;

// ==================== Helpers ====================

/**
 * 获取当前格式化时间字符串（HH:mm:ss）
 */
function getTimeString(): string {
  const now = new Date();
  return now.toLocaleTimeString('zh-CN', { hour12: false });
}

/**
 * 根据烧录阶段确定日志级别
 */
function getLogLevel(stage: FlashProgress['stage']): LogEntry['level'] {
  if (stage === 'done') return 'success';
  if (stage === 'error') return 'error';
  return 'info';
}

// ==================== Component ====================

/**
 * FirmwareFlashDialog - 固件烧录进度对话框
 *
 * 发起固件烧录并实时展示进度。使用 IPC-06 hw.firmware.flash 发起烧录，
 * 订阅 IPC-07 hw.firmware.progress 接收进度推送。
 *
 * 进度推送的 stage 依次为：connecting -> erasing -> writing -> verifying -> done。
 * 如果任何阶段出错，stage 变为 error。
 */
const FirmwareFlashDialog: React.FC<FirmwareFlashDialogProps> = ({ visible, deviceId, port, firmwareVersion, onClose, onComplete }) => {
  // ---- State ----
  const [status, setStatus] = useState<FlashStatus>('idle');
  const [progress, setProgress] = useState(0);
  const [currentStage, setCurrentStage] = useState<FlashProgress['stage'] | ''>('');
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [errorMessage, setErrorMessage] = useState('');

  // ---- Refs ----
  const logContainerRef = useRef<HTMLDivElement>(null);
  const unsubscribeRef = useRef<(() => void) | null>(null);

  // ---- Log helper ----

  /**
   * 添加日志条目并自动滚动到底部
   */
  const appendLog = useCallback((message: string, level: LogEntry['level'] = 'info') => {
    setLogs((prev) => {
      const entry: LogEntry = { time: getTimeString(), message, level };
      const next = [...prev, entry];
      // 限制日志条数防止内存泄漏
      return next.length > MAX_LOG_ENTRIES ? next.slice(-MAX_LOG_ENTRIES) : next;
    });
  }, []);

  // ---- Auto scroll log area ----
  useEffect(() => {
    if (logContainerRef.current) {
      logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
    }
  }, [logs]);

  // ---- Cleanup progress subscription ----
  const cleanupSubscription = useCallback(() => {
    if (unsubscribeRef.current) {
      unsubscribeRef.current();
      unsubscribeRef.current = null;
    }
  }, []);

  // ---- Reset state when dialog opens ----
  useEffect(() => {
    if (visible) {
      setStatus('idle');
      setProgress(0);
      setCurrentStage('');
      setLogs([]);
      setErrorMessage('');
      cleanupSubscription();
    }

    return () => {
      cleanupSubscription();
    };
  }, [visible, cleanupSubscription]);

  // ---- Handlers ----

  /**
   * 开始固件烧录
   * 1. 订阅 hw.firmware.progress 进度推送
   * 2. 调用 hw.firmware.flash 发起烧录
   */
  const handleStartFlash = useCallback(async () => {
    setStatus('flashing');
    setProgress(0);
    setErrorMessage('');
    appendLog('开始固件烧录...');

    // 订阅进度推送（IPC-07）
    const unsubscribe = ipcBridge.hwFirmware.progress.on((data: FlashProgress) => {
      const stageLabel = STAGE_LABELS[data.stage] ?? data.stage;
      setCurrentStage(data.stage);
      setProgress(data.percent);
      appendLog(`[${stageLabel}] ${data.message}`, getLogLevel(data.stage));

      if (data.stage === 'done') {
        setStatus('done');
        void Message.success('固件烧录成功');
        onComplete?.();
      } else if (data.stage === 'error') {
        setStatus('error');
        setErrorMessage(data.message || '烧录过程中发生错误');
      }
    });
    unsubscribeRef.current = unsubscribe;

    // 发起烧录请求（IPC-06）
    try {
      const response = await ipcBridge.hwFirmware.flash.invoke({
        port,
        firmwareId: firmwareVersion ?? 'latest',
        eraseFlash: false,
      });

      if (!response.success && status !== 'done') {
        setStatus('error');
        setErrorMessage(response.error ?? '烧录请求失败');
        appendLog(`烧录失败: ${response.error ?? '未知错误'}`, 'error');
      }
    } catch (err) {
      // 只在非 done 状态时设置错误（进度推送可能已经标记完成）
      setStatus((prevStatus) => {
        if (prevStatus === 'done') return 'done';
        const message = err instanceof Error ? err.message : '发生未知错误';
        setErrorMessage(message);
        appendLog(`烧录异常: ${message}`, 'error');
        return 'error';
      });
    }
  }, [port, firmwareVersion, appendLog, onComplete, status]);

  /**
   * 重试烧录
   */
  const handleRetry = useCallback(() => {
    cleanupSubscription();
    setStatus('idle');
    setProgress(0);
    setCurrentStage('');
    setLogs([]);
    setErrorMessage('');
  }, [cleanupSubscription]);

  /**
   * 关闭对话框（烧录中时阻止关闭）
   */
  const handleClose = useCallback(() => {
    if (status === 'flashing') return;
    cleanupSubscription();
    onClose();
  }, [status, onClose, cleanupSubscription]);

  // ---- Derived state ----
  const isFlashing = status === 'flashing';
  const isDone = status === 'done';
  const isError = status === 'error';
  const isIdle = status === 'idle';

  /** 进度条状态映射 */
  const progressStatus = isDone ? 'success' : isError ? 'error' : 'normal';

  // ---- Log entry color ----
  const getLogColor = (level: LogEntry['level']): string => {
    switch (level) {
      case 'success':
        return 'rgb(var(--green-6))';
      case 'error':
        return 'rgb(var(--red-6))';
      default:
        return 'var(--color-text-2)';
    }
  };

  // ---- Render ----

  return (
    <Modal visible={visible} title='固件烧录' onCancel={handleClose} closable={!isFlashing} maskClosable={false} escToExit={!isFlashing} style={{ width: 520 }} footer={null} unmountOnExit>
      <div style={{ padding: '8px 0' }}>
        {/* 版本信息 */}
        <div
          style={{
            marginBottom: 16,
            padding: '10px 14px',
            borderRadius: 8,
            background: 'var(--color-fill-2)',
          }}
        >
          <Space direction='vertical' size={4} style={{ width: '100%' }}>
            <Text type='secondary' style={{ fontSize: 12 }}>
              目标设备
            </Text>
            <Text style={{ fontWeight: 500 }}>
              {deviceId} ({port})
            </Text>
            {firmwareVersion && (
              <>
                <Text type='secondary' style={{ fontSize: 12, marginTop: 4 }}>
                  目标版本
                </Text>
                <Text style={{ fontWeight: 500 }}>{firmwareVersion}</Text>
              </>
            )}
          </Space>
        </div>

        {/* 进度条（烧录开始后显示） */}
        {!isIdle && (
          <div style={{ marginBottom: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
              <Text type='secondary' style={{ fontSize: 12 }}>
                {currentStage ? (STAGE_LABELS[currentStage as FlashProgress['stage']] ?? currentStage) : '准备中'}
              </Text>
              <Text type='secondary' style={{ fontSize: 12 }}>
                {progress}%
              </Text>
            </div>
            <Progress percent={progress} status={progressStatus} animation size='large' />
          </div>
        )}

        {/* 日志输出区域（烧录开始后显示） */}
        {logs.length > 0 && (
          <div
            ref={logContainerRef}
            style={{
              marginBottom: 16,
              padding: '8px 12px',
              borderRadius: 8,
              background: 'var(--color-fill-1)',
              border: '1px solid var(--color-border-2)',
              maxHeight: 200,
              overflowY: 'auto',
              fontFamily: 'monospace',
              fontSize: 12,
              lineHeight: 1.6,
            }}
          >
            {logs.map((entry, index) => (
              <div key={index} style={{ color: getLogColor(entry.level) }}>
                <Text type='secondary' style={{ fontSize: 11, marginRight: 6, fontFamily: 'monospace' }}>
                  [{entry.time}]
                </Text>
                <span>{entry.message}</span>
              </div>
            ))}
          </div>
        )}

        {/* 错误信息 */}
        {isError && errorMessage && (
          <div
            style={{
              marginBottom: 16,
              padding: '10px 12px',
              borderRadius: 8,
              background: 'var(--color-danger-light-1)',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <IconClose style={{ color: 'rgb(var(--red-6))', flexShrink: 0 }} />
            <Text style={{ color: 'rgb(var(--red-6))' }}>{errorMessage}</Text>
          </div>
        )}

        {/* 成功信息 */}
        {isDone && (
          <div
            style={{
              marginBottom: 16,
              padding: '10px 12px',
              borderRadius: 8,
              background: 'var(--color-success-light-1)',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <IconCheck style={{ color: 'rgb(var(--green-6))', flexShrink: 0 }} />
            <Text style={{ color: 'rgb(var(--green-6))' }}>固件烧录成功完成</Text>
          </div>
        )}

        {/* 操作按钮 */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          {isIdle && (
            <Space>
              <Button onClick={handleClose}>取消</Button>
              <Button type='primary' onClick={() => void handleStartFlash()}>
                开始烧录
              </Button>
            </Space>
          )}
          {isFlashing && (
            <Text type='secondary' style={{ lineHeight: '32px' }}>
              烧录进行中，请勿断开设备...
            </Text>
          )}
          {isError && (
            <Space>
              <Button onClick={handleClose}>关闭</Button>
              <Button type='primary' onClick={handleRetry}>
                重试
              </Button>
            </Space>
          )}
          {isDone && (
            <Button type='primary' onClick={handleClose}>
              完成
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
};

export default FirmwareFlashDialog;
