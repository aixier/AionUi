/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module DeviceInitDialog - 设备初始化引导对话框
 * @mda CIM: UC-02 设备初始化 -> PIM: DE-02 DeviceInitWizard -> PSM: RC-07 DeviceInitDialog -> CODE: 本文件
 *
 * 多步骤模态对话框，引导用户完成 ESP32 设备的初始化流程：
 *
 * Step 1 - 设备检测：扫描 USB 串口，展示已检测到的 ESP32 设备列表，
 *          用户选择目标设备后点击"下一步"。
 * Step 2 - 固件烧录：显示当前固件版本（如有）与最新可用版本，
 *          用户可选择烧录或跳过。烧录过程中显示进度指示器。
 * Step 3 - 完成：显示成功结果，提供可选的 WiFi 配网入口链接，
 *          点击"完成"关闭对话框。
 *
 * 依赖 IPC 通道：
 * - ipcBridge.hwDevice.detect (IPC-01) - 扫描串口检测设备
 * - ipcBridge.hwFirmware.flash (IPC-06) - 固件烧录
 * - ipcBridge.hwFirmware.progress (IPC-07) - 烧录进度推送
 */

import { Button, List, Modal, Progress, Result, Space, Steps, Typography } from '@arco-design/web-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ipcBridge } from '@/common';
import type { DetectResponse, FlashProgress, FlashResponse } from '@/common/hwTypes';

// ==================== Types ====================

/** DeviceInitDialog 组件属性 */
interface DeviceInitDialogProps {
  /** 是否可见 */
  visible: boolean;
  /** 关闭回调 */
  onClose: () => void;
  /** 初始化完成回调，传入设备所在端口 */
  onComplete?: (deviceId: string) => void;
}

/** 检测到的设备信息（从 DetectResponse 中提取的单个设备） */
type DetectedDevice = DetectResponse['devices'][number];

/** 对话框步骤索引 */
const enum StepIndex {
  /** 设备检测 */
  DETECT = 0,
  /** 固件烧录 */
  FLASH = 1,
  /** 完成 */
  COMPLETE = 2,
}

/** 烧录阶段的中文标签映射 */
const FLASH_STAGE_LABELS: Record<FlashProgress['stage'], string> = {
  connecting: '正在连接设备...',
  erasing: '正在擦除闪存...',
  writing: '正在写入固件...',
  verifying: '正在校验固件...',
  done: '烧录完成',
  error: '烧录出错',
};

// ==================== Constants ====================

/** 最新固件标识（用于 flash 请求） */
const LATEST_FIRMWARE_ID = 'latest';

// ==================== Component ====================

/**
 * DeviceInitDialog - 设备初始化引导对话框
 *
 * 三步骤向导：设备检测 -> 固件烧录 -> 完成。
 * 使用 Arco Design Modal + Steps 布局，通过 ipcBridge 与主进程通信。
 */
const DeviceInitDialog: React.FC<DeviceInitDialogProps> = ({ visible, onClose, onComplete }) => {
  // ---- 步骤状态 ----
  const [currentStep, setCurrentStep] = useState<StepIndex>(StepIndex.DETECT);

  // ---- Step 1: 设备检测 ----
  const [devices, setDevices] = useState<DetectedDevice[]>([]);
  const [selectedDevice, setSelectedDevice] = useState<DetectedDevice | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [detectError, setDetectError] = useState<string | null>(null);

  // ---- Step 2: 固件烧录 ----
  const [flashing, setFlashing] = useState(false);
  const [flashProgress, setFlashProgress] = useState<FlashProgress | null>(null);
  const [flashError, setFlashError] = useState<string | null>(null);
  const [flashSuccess, setFlashSuccess] = useState(false);
  const progressUnsubRef = useRef<(() => void) | null>(null);

  // ---- Step 3: 完成 ----
  const [showWifiSetup, setShowWifiSetup] = useState(false);

  // ==================== 重置状态 ====================

  /**
   * 对话框关闭或重新打开时，重置所有内部状态
   */
  const resetState = useCallback(() => {
    setCurrentStep(StepIndex.DETECT);
    setDevices([]);
    setSelectedDevice(null);
    setDetecting(false);
    setDetectError(null);
    setFlashing(false);
    setFlashProgress(null);
    setFlashError(null);
    setFlashSuccess(false);
    setShowWifiSetup(false);

    // 清理进度监听
    if (progressUnsubRef.current) {
      progressUnsubRef.current();
      progressUnsubRef.current = null;
    }
  }, []);

  // ==================== 设备检测 ====================

  /**
   * 调用 IPC 扫描串口，获取已连接的 ESP32 设备列表
   */
  const scanDevices = useCallback(async () => {
    setDetecting(true);
    setDetectError(null);
    setSelectedDevice(null);

    try {
      const response: DetectResponse = await ipcBridge.hwDevice.detect.invoke();
      setDevices(response.devices);
      if (response.devices.length === 0) {
        setDetectError('未检测到 ESP32 设备，请确认设备已通过 USB 连接');
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : '设备检测失败，请检查 USB 连接';
      setDetectError(message);
      setDevices([]);
    } finally {
      setDetecting(false);
    }
  }, []);

  // 对话框打开时自动扫描
  useEffect(() => {
    if (visible) {
      resetState();
      void scanDevices();
    }
    return () => {
      // 对话框关闭时清理进度监听
      if (progressUnsubRef.current) {
        progressUnsubRef.current();
        progressUnsubRef.current = null;
      }
    };
  }, [visible, resetState, scanDevices]);

  // ==================== 固件烧录 ====================

  /**
   * 订阅固件烧录进度推送
   * 返回取消订阅函数
   */
  const subscribeFlashProgress = useCallback((): (() => void) => {
    return ipcBridge.hwFirmware.progress.on((progress: FlashProgress) => {
      setFlashProgress(progress);

      if (progress.stage === 'done') {
        setFlashing(false);
        setFlashSuccess(true);
      } else if (progress.stage === 'error') {
        setFlashing(false);
        setFlashError(progress.message || '固件烧录失败');
      }
    });
  }, []);

  /**
   * 发起固件烧录请求
   */
  const startFlash = useCallback(async () => {
    if (!selectedDevice) return;

    setFlashing(true);
    setFlashProgress(null);
    setFlashError(null);
    setFlashSuccess(false);

    // 先订阅进度事件
    if (progressUnsubRef.current) {
      progressUnsubRef.current();
    }
    progressUnsubRef.current = subscribeFlashProgress();

    try {
      const response: FlashResponse = await ipcBridge.hwFirmware.flash.invoke({
        port: selectedDevice.port,
        firmwareId: LATEST_FIRMWARE_ID,
        eraseFlash: !selectedDevice.hasFirmware,
      });

      if (!response.success) {
        setFlashing(false);
        setFlashError(response.error || '固件烧录失败');
      }
      // 成功情况由进度推送的 'done' 阶段处理
    } catch (err) {
      setFlashing(false);
      const message = err instanceof Error ? err.message : '固件烧录请求失败';
      setFlashError(message);
    }
  }, [selectedDevice, subscribeFlashProgress]);

  /**
   * 跳过固件烧录，直接进入完成步骤
   */
  const skipFlash = useCallback(() => {
    setCurrentStep(StepIndex.COMPLETE);
  }, []);

  // ==================== 步骤导航 ====================

  /** 从检测步骤进入烧录步骤 */
  const goToFlashStep = useCallback(() => {
    if (!selectedDevice) return;
    setCurrentStep(StepIndex.FLASH);
  }, [selectedDevice]);

  /** 从烧录步骤进入完成步骤 */
  const goToCompleteStep = useCallback(() => {
    setCurrentStep(StepIndex.COMPLETE);
  }, []);

  /** 完成初始化 */
  const handleComplete = useCallback(() => {
    if (selectedDevice && onComplete) {
      onComplete(selectedDevice.port);
    }
    onClose();
  }, [selectedDevice, onComplete, onClose]);

  /** 打开 WiFi 配网（标记状态，由父组件处理） */
  const handleOpenWifiSetup = useCallback(() => {
    setShowWifiSetup(true);
    // WiFi 配网对话框由父组件控制
    // 此处仅通知完成并关闭本对话框
    if (selectedDevice && onComplete) {
      onComplete(selectedDevice.port);
    }
    onClose();
  }, [selectedDevice, onComplete, onClose]);

  // ==================== 渲染：Step 1 设备检测 ====================

  const renderDetectStep = () => (
    <div className='py-16px'>
      <Space direction='vertical' style={{ width: '100%' }} size='medium'>
        <div className='flex justify-between items-center'>
          <Typography.Text type='secondary'>扫描 USB 串口上的 ESP32 设备</Typography.Text>
          <Button size='small' onClick={() => void scanDevices()} loading={detecting}>
            {detecting ? '扫描中...' : '重新扫描'}
          </Button>
        </div>

        {/* 错误提示 */}
        {detectError && !detecting && <Typography.Text type='warning'>{detectError}</Typography.Text>}

        {/* 设备列表 */}
        <List
          bordered
          loading={detecting}
          dataSource={devices}
          noDataElement={detecting ? undefined : <div className='p-16px text-center text-t-secondary'>未检测到设备</div>}
          render={(device: DetectedDevice, index: number) => {
            const isSelected = selectedDevice?.port === device.port;
            return (
              <List.Item
                key={device.port || index}
                style={{
                  cursor: 'pointer',
                  background: isSelected ? 'var(--color-primary-light-1)' : undefined,
                  borderLeft: isSelected ? '3px solid var(--color-primary-6)' : '3px solid transparent',
                  padding: '12px 16px',
                }}
                onClick={() => setSelectedDevice(device)}
              >
                <div className='flex justify-between items-center w-full'>
                  <div>
                    <Typography.Text bold>{device.chipModel || 'ESP32'}</Typography.Text>
                    <Typography.Text type='secondary' style={{ marginLeft: 8, fontSize: 12 }}>
                      {device.port}
                    </Typography.Text>
                  </div>
                  <div className='flex items-center gap-8px'>
                    <Typography.Text type='secondary' style={{ fontSize: 12 }}>
                      VID: {device.vendorId} / PID: {device.productId}
                    </Typography.Text>
                    {device.hasFirmware && (
                      <Typography.Text type='success' style={{ fontSize: 12 }}>
                        v{device.firmwareVersion}
                      </Typography.Text>
                    )}
                  </div>
                </div>
              </List.Item>
            );
          }}
        />
      </Space>
    </div>
  );

  // ==================== 渲染：Step 2 固件烧录 ====================

  const renderFlashStep = () => {
    const currentVersion = selectedDevice?.hasFirmware ? selectedDevice.firmwareVersion : '未安装';
    const progressPercent = flashProgress?.percent ?? 0;
    const stageLabel = flashProgress ? FLASH_STAGE_LABELS[flashProgress.stage] : '';

    return (
      <div className='py-16px'>
        <Space direction='vertical' style={{ width: '100%' }} size='medium'>
          {/* 版本信息 */}
          <div className='flex justify-between items-center p-12px bg-fill-1 rd-8px'>
            <div>
              <Typography.Text type='secondary' style={{ fontSize: 12 }}>
                当前固件
              </Typography.Text>
              <div>
                <Typography.Text>{currentVersion || '无'}</Typography.Text>
              </div>
            </div>
            <Typography.Text type='secondary'>{'-->'}</Typography.Text>
            <div style={{ textAlign: 'right' }}>
              <Typography.Text type='secondary' style={{ fontSize: 12 }}>
                最新固件
              </Typography.Text>
              <div>
                <Typography.Text type='primary'>latest</Typography.Text>
              </div>
            </div>
          </div>

          {/* 烧录进度 */}
          {(flashing || flashSuccess || flashError) && (
            <div>
              <Progress percent={flashSuccess ? 100 : progressPercent} status={flashError ? 'error' : flashSuccess ? 'success' : 'normal'} animation />
              {stageLabel && (
                <Typography.Text type={flashError ? 'error' : 'secondary'} style={{ fontSize: 12, marginTop: 4, display: 'block' }}>
                  {stageLabel}
                </Typography.Text>
              )}
            </div>
          )}

          {/* 错误信息 */}
          {flashError && <Typography.Text type='error'>{flashError}</Typography.Text>}

          {/* 操作按钮 */}
          {!flashing && !flashSuccess && (
            <div className='flex gap-12px justify-center'>
              <Button type='primary' onClick={() => void startFlash()} disabled={flashing}>
                开始烧录
              </Button>
              {selectedDevice?.hasFirmware && <Button onClick={skipFlash}>跳过烧录</Button>}
            </div>
          )}

          {/* 烧录成功后进入下一步 */}
          {flashSuccess && (
            <div className='flex justify-center'>
              <Button type='primary' onClick={goToCompleteStep}>
                下一步
              </Button>
            </div>
          )}

          {/* 烧录失败后重试 */}
          {flashError && !flashing && (
            <div className='flex gap-12px justify-center'>
              <Button type='primary' onClick={() => void startFlash()}>
                重试
              </Button>
              <Button onClick={skipFlash}>跳过</Button>
            </div>
          )}
        </Space>
      </div>
    );
  };

  // ==================== 渲染：Step 3 完成 ====================

  const renderCompleteStep = () => (
    <div className='py-16px'>
      <Result
        status='success'
        title='设备初始化完成'
        subTitle={selectedDevice ? `${selectedDevice.chipModel || 'ESP32'} (${selectedDevice.port}) 已就绪` : '设备已就绪'}
        extra={
          <Space direction='vertical' size='medium' align='center'>
            <Button type='primary' onClick={handleComplete}>
              完成
            </Button>
            <Button type='text' onClick={handleOpenWifiSetup}>
              配置 WiFi 连接
            </Button>
          </Space>
        }
      />
    </div>
  );

  // ==================== 步骤内容渲染分发 ====================

  const renderStepContent = () => {
    switch (currentStep) {
      case StepIndex.DETECT:
        return renderDetectStep();
      case StepIndex.FLASH:
        return renderFlashStep();
      case StepIndex.COMPLETE:
        return renderCompleteStep();
      default:
        return null;
    }
  };

  // ==================== Modal Footer ====================

  const renderFooter = () => {
    // Step 1: 下一步按钮
    if (currentStep === StepIndex.DETECT) {
      return (
        <div className='flex justify-between w-full'>
          <Button onClick={onClose}>取消</Button>
          <Button type='primary' disabled={!selectedDevice} onClick={goToFlashStep}>
            下一步
          </Button>
        </div>
      );
    }

    // Step 2: 不显示默认 footer（内容区域已有操作按钮）
    if (currentStep === StepIndex.FLASH) {
      return (
        <div className='flex justify-between w-full'>
          <Button onClick={onClose} disabled={flashing}>
            取消
          </Button>
          <span />
        </div>
      );
    }

    // Step 3: 不显示默认 footer（Result 组件已有按钮）
    return null;
  };

  // ==================== Render ====================

  return (
    <Modal visible={visible} title='设备初始化' onCancel={onClose} closable={!flashing} maskClosable={false} escToExit={!flashing} footer={renderFooter()} style={{ width: 'min(560px, 90vw)' }} wrapStyle={{ zIndex: 3000 }} maskStyle={{ zIndex: 2990 }} unmountOnExit>
      {/* 步骤指示器 */}
      <Steps current={currentStep + 1} style={{ marginBottom: 16 }} size='small'>
        <Steps.Step title='设备检测' />
        <Steps.Step title='固件烧录' />
        <Steps.Step title='完成' />
      </Steps>

      {/* 步骤内容 */}
      {renderStepContent()}
    </Modal>
  );
};

export default DeviceInitDialog;
