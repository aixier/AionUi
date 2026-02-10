/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module PushButton - One-click solution push to device
 * @mda CIM: UC-03 创建方案 -> PIM: DS-04/DS-05 -> PSM: RC-01 PushButton -> CODE: PushButton.tsx
 *
 * Compact icon button placed next to the SendBox for pushing
 * the current solution script to a connected hardware device.
 * Calls ipcBridge.hwSolution.push and displays status feedback
 * via Arco Design Message toasts.
 */

import React, { useState, useCallback } from 'react';
import { Button, Tooltip, Message } from '@arco-design/web-react';
import { Upload } from '@icon-park/react';
import { ipcBridge } from '@/common';

export interface PushButtonProps {
  /** The solution ID to push */
  solutionId?: string;
  /** The target device ID */
  deviceId?: string;
  /** Whether push is disabled (no device connected or no script available) */
  disabled?: boolean;
  /** Callback after push completes */
  onPushComplete?: (success: boolean) => void;
}

/**
 * PushButton renders a compact icon button that triggers a solution push
 * to the connected hardware device via IPC. It manages its own loading
 * state and displays success/error feedback through Arco Message toasts.
 *
 * Usage:
 * ```tsx
 * <PushButton
 *   solutionId={currentSolutionId}
 *   deviceId={activeDevice?.id}
 *   disabled={!isConnected || !hasSolution}
 *   onPushComplete={(ok) => console.log('push result:', ok)}
 * />
 * ```
 */
const PushButton: React.FC<PushButtonProps> = ({ solutionId, deviceId, disabled = false, onPushComplete }) => {
  const [loading, setLoading] = useState(false);

  /** Whether the button should be non-interactive */
  const isDisabled = disabled || !solutionId || !deviceId || loading;

  const handlePush = useCallback(async () => {
    if (!solutionId || !deviceId) {
      Message.warning('没有可推送的方案或未连接设备');
      return;
    }

    setLoading(true);
    try {
      const response = await ipcBridge.hwSolution.push.invoke({
        solutionId,
        deviceId,
      });

      if (response.success) {
        Message.success('方案已成功推送到设备');
        onPushComplete?.(true);
      } else {
        Message.error(response.error || '推送失败，请重试');
        onPushComplete?.(false);
      }
    } catch (error) {
      console.error('[PushButton] Push failed:', error);
      Message.error('推送异常，请检查设备连接');
      onPushComplete?.(false);
    } finally {
      setLoading(false);
    }
  }, [solutionId, deviceId, onPushComplete]);

  return (
    <Tooltip content='推送到设备' position='top'>
      <Button type='text' size='small' loading={loading} disabled={isDisabled} icon={<Upload size={18} />} onClick={handlePush} style={{ color: isDisabled ? 'var(--color-text-4)' : 'var(--color-primary-6)' }} aria-label='推送到设备' />
    </Tooltip>
  );
};

export default PushButton;
