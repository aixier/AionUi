/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - PortSelectorDialog
 * @mda CIM: UC-02 -> PIM: DS-01 -> PSM: RC-02 DevicePanel -> CODE: 本文件
 *
 * 多串口选择对话框
 * 当同时检测到多个未注册 ESP32 设备时，提供列表供用户选择要注册的设备。
 * 每个选项显示串口路径、芯片型号、桥接芯片描述和固件状态。
 * 默认选中第一个有固件的设备。无固件设备显示灰色提示。
 */

import { Modal, Radio, Space, Tag, Typography } from '@arco-design/web-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';

const { Text, Paragraph } = Typography;

// ==================== Types ====================

/** 待选择的设备信息 */
interface PortDevice {
  /** 串口路径，如 COM15 或 /dev/ttyUSB0 */
  port: string;
  /** 芯片型号，如 ESP32-S3 */
  chipModel: string;
  /** USB 桥接芯片描述，如 Espressif Native USB */
  bridgeDesc: string;
  /** 是否已烧录 HW-OS 固件 */
  hasFirmware: boolean;
  /** 固件版本号（仅在 hasFirmware 为 true 时存在） */
  firmwareVersion?: string;
}

/** PortSelectorDialog 组件属性 */
interface PortSelectorDialogProps {
  /** 是否显示对话框 */
  visible: boolean;
  /** 待选择的设备列表 */
  devices: PortDevice[];
  /** 选择确认回调，返回用户选中的串口路径 */
  onConfirm: (selectedPort: string) => void;
  /** 取消回调 */
  onCancel: () => void;
}

// ==================== Helpers ====================

/**
 * 从设备列表中查找第一个有固件的设备的串口路径
 * 如果没有有固件的设备，则返回第一个设备的串口路径
 */
function getDefaultSelectedPort(devices: PortDevice[]): string {
  if (devices.length === 0) return '';
  const withFirmware = devices.find((d) => d.hasFirmware);
  return withFirmware ? withFirmware.port : devices[0].port;
}

// ==================== Component ====================

/**
 * 多串口选择对话框
 * 使用 Arco Design Modal + Radio.Group 实现。
 * 当同时发现多个未注册设备时弹出，由用户选择要注册的设备。
 */
const PortSelectorDialog: React.FC<PortSelectorDialogProps> = ({ visible, devices, onConfirm, onCancel }) => {
  const [selectedPort, setSelectedPort] = useState<string>('');

  // 当对话框打开或设备列表变化时，重置默认选中项
  useEffect(() => {
    if (visible && devices.length > 0) {
      setSelectedPort(getDefaultSelectedPort(devices));
    }
  }, [visible, devices]);

  /** 确认按钮是否禁用（未选中任何设备时禁用） */
  const isConfirmDisabled = useMemo(() => !selectedPort, [selectedPort]);

  /** 处理确认操作 */
  const handleConfirm = useCallback(() => {
    if (selectedPort) {
      onConfirm(selectedPort);
    }
  }, [selectedPort, onConfirm]);

  /** 处理 Radio 选择变更 */
  const handleRadioChange = useCallback((value: string) => {
    setSelectedPort(value);
  }, []);

  return (
    <Modal title='选择要添加的设备' visible={visible} onOk={handleConfirm} onCancel={onCancel} okText='添加选中设备' cancelText='取消' okButtonProps={{ disabled: isConfirmDisabled }} unmountOnExit style={{ maxWidth: 520 }}>
      <Paragraph type='secondary' style={{ marginBottom: 16 }}>
        检测到多个 ESP32 设备，请选择要添加的设备：
      </Paragraph>

      <Radio.Group value={selectedPort} onChange={handleRadioChange} direction='vertical' style={{ width: '100%' }}>
        {devices.map((device) => (
          <Radio key={device.port} value={device.port} style={{ marginBottom: 8, width: '100%' }}>
            {({ checked }) => (
              <div
                className='flex flex-col p-12px rounded-6px w-full cursor-pointer'
                style={{
                  border: `1px solid ${checked ? 'var(--color-primary-light-4)' : 'var(--color-border)'}`,
                  backgroundColor: checked ? 'var(--color-primary-light-1)' : 'transparent',
                  transition: 'all 0.2s',
                }}
              >
                {/* 第一行：串口路径 + 芯片型号 */}
                <div className='flex items-center justify-between mb-4px'>
                  <Space size='small'>
                    <Text bold>{device.port}</Text>
                    <Tag size='small' color='arcoblue'>
                      {device.chipModel}
                    </Tag>
                  </Space>
                  {/* 固件状态标签 */}
                  {device.hasFirmware ? (
                    <Tag size='small' color='green'>
                      {device.firmwareVersion ?? 'HW-OS'}
                    </Tag>
                  ) : (
                    <Text type='secondary' style={{ fontSize: 12, color: 'var(--color-text-4)' }}>
                      未检测到固件
                    </Text>
                  )}
                </div>
                {/* 第二行：桥接芯片描述 */}
                <Text type='secondary' style={{ fontSize: 12 }}>
                  {device.bridgeDesc || '未知桥接芯片'}
                </Text>
              </div>
            )}
          </Radio>
        ))}
      </Radio.Group>
    </Modal>
  );
};

export default PortSelectorDialog;
