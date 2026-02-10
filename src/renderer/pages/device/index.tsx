/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - Device Page Entry (协调层)
 * @mda CIM: UC-02/UC-04 -> PIM: DS-01/DS-02 -> PSM: RC-02 DevicePanel -> CODE: 本文件
 *
 * 设备管理页面入口 / 协调层
 * 由路由器懒加载（React.lazy），包裹 DevicePanel 主组件，
 * 并在此层集成设备发现通知、串口选择对话框、配网向导和串口监视器。
 *
 * 关注点分离说明：
 * - DevicePanel 负责已注册设备的展示和操作
 * - 本文件负责"发现 → 注册 → 进入向导"的连通逻辑，以及子组件的编排
 *
 * 核心连通逻辑：
 * - DeviceDiscoveryToast "添加设备" → registerDevice → dismissDiscovery → openWizard
 * - 多设备发现时 → PortSelectorDialog 弹出 → 用户选择后同上注册流程
 * - DeviceSetupWizard：完整配网向导（WiFi 配网三步流程）
 * - SerialMonitorDrawer：串口监视器，支持连接/断开、日志查看、命令发送
 */

import { Message, Modal } from '@arco-design/web-react';
import { ipcBridge } from '@/common';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useDevice } from '@/renderer/hooks/useDevice';
import DevicePanel from './DevicePanel';
import DeviceDiscoveryToast from './DeviceDiscoveryToast';
import PortSelectorDialog from './PortSelectorDialog';
import DeviceSetupWizard from './DeviceSetupWizard';
import SerialMonitorDrawer from './SerialMonitorDrawer';

/**
 * 设备管理页面
 * 作为 /device 路由的入口组件，由 router.tsx 中 React.lazy 加载。
 * 同时充当协调层，集成发现通知、串口选择、配网向导和串口监视器。
 */
const DevicePage: React.FC = () => {
  const { pendingDiscoveries, registerDevice, dismissDiscovery, openWizard, wizardState, closeWizard, refreshDevice, serialMonitorState, closeSerialMonitor } = useDevice();

  // ==================== PortSelectorDialog 状态 ====================

  /** 串口选择对话框是否可见 */
  const [portSelectorVisible, setPortSelectorVisible] = useState(false);

  // ==================== 多设备自动弹出逻辑 ====================

  /**
   * 当 pendingDiscoveries 中有多个设备时，自动弹出 PortSelectorDialog。
   * 只有在对话框尚未打开时才触发，避免重复弹出。
   */
  useEffect(() => {
    if (pendingDiscoveries.length > 1 && !portSelectorVisible) {
      setPortSelectorVisible(true);
    }
  }, [pendingDiscoveries.length, portSelectorVisible]);

  // ==================== PortSelectorDialog 数据 ====================

  /** 将 pendingDiscoveries 映射为 PortSelectorDialog 所需的设备格式 */
  const portSelectorDevices = useMemo(
    () =>
      pendingDiscoveries.map((d) => ({
        port: d.port,
        chipModel: d.chipModel,
        bridgeDesc: d.bridgeDesc,
        hasFirmware: d.hasFirmware,
        firmwareVersion: d.firmwareVersion,
      })),
    [pendingDiscoveries]
  );

  // ==================== 核心回调函数 ====================

  /**
   * 处理"添加设备"操作
   * 从 pendingDiscoveries 中找到对应端口的设备信息，
   * 调用 registerDevice 注册到数据库，成功后关闭通知并打开配网向导。
   *
   * @param port - 要注册的设备串口路径
   */
  const handleAddDevice = useCallback(
    async (port: string) => {
      // 从 pendingDiscoveries 中查找设备信息
      const device = pendingDiscoveries.find((d) => d.port === port);
      if (!device) {
        console.warn('[DevicePage] Cannot find device in pendingDiscoveries for port:', port);
        return;
      }

      // 调用 IPC 注册设备
      const deviceId = await registerDevice(port, device.chipModel, device.firmwareVersion);
      if (deviceId) {
        // 注册成功：关闭通知
        dismissDiscovery(port);

        // 打开配网向导（有固件的设备进入配网流程）
        if (device.hasFirmware) {
          openWizard({
            id: deviceId,
            name: `${device.chipModel} (${port})`,
            serialPort: port,
          });
        }
      } else {
        // 注册失败：显示错误提示（需求 2.7：失败向用户显示错误提示）
        Message.error('设备注册失败，请重试');
      }
    },
    [pendingDiscoveries, registerDevice, dismissDiscovery, openWizard]
  );

  /**
   * 处理"烧录固件"操作
   * 弹出固件烧录引导对话框，提供 Web 烧录器入口（需求 2.6）。
   * 用户确认后通过系统浏览器打开 ESP Web 烧录器页面。
   *
   * @param port - 设备串口路径
   */
  const handleFlashFirmware = useCallback(
    (port: string) => {
      dismissDiscovery(port);

      Modal.confirm({
        title: '需要烧录 HW-OS 固件',
        content: '当前设备未检测到 HW-OS 固件，需要先烧录固件才能使用设备管理功能。' + '\n\n' + '请通过 Web 烧录器将 HW-OS 固件写入设备，烧录完成后重新插入 USB 即可继续。',
        okText: '使用 Web 烧录器',
        cancelText: '取消',
        onOk: () => {
          // 通过系统浏览器打开 ESP Web 烧录器
          ipcBridge.shell.openExternal.invoke('https://espressif.github.io/esptool-js/').catch((err) => {
            console.error('[DevicePage] Failed to open web flasher:', err);
          });
        },
      });
    },
    [dismissDiscovery]
  );

  /**
   * 处理"稍后处理"操作
   * 关闭对应端口的发现通知，不做任何注册操作。
   *
   * @param port - 设备串口路径
   */
  const handleDismissDiscovery = useCallback(
    (port: string) => {
      dismissDiscovery(port);
    },
    [dismissDiscovery]
  );

  /**
   * 处理 PortSelectorDialog 确认操作
   * 用户在多设备选择中确认后，走同样的注册流程。
   *
   * @param port - 用户选中的串口路径
   */
  const handlePortConfirm = useCallback(
    async (port: string) => {
      setPortSelectorVisible(false);
      await handleAddDevice(port);
    },
    [handleAddDevice]
  );

  /**
   * 处理 PortSelectorDialog 取消操作
   */
  const handlePortCancel = useCallback(() => {
    setPortSelectorVisible(false);
  }, []);

  /**
   * 处理配网向导成功回调
   * 配网成功后刷新设备列表以同步最新状态。
   *
   * @param _deviceId - 配网成功的设备 ID
   */
  const handleWizardSuccess = useCallback(
    (_deviceId: string) => {
      refreshDevice();
    },
    [refreshDevice]
  );

  // ==================== 渲染 ====================

  return (
    <>
      {/* 主面板：已注册设备管理 */}
      <DevicePanel />

      {/* 设备发现通知：监听 pendingDiscoveries，弹出 Toast */}
      <DeviceDiscoveryToast discoveries={pendingDiscoveries} onAddDevice={handleAddDevice} onFlashFirmware={handleFlashFirmware} onDismiss={handleDismissDiscovery} />

      {/* 多设备串口选择对话框 */}
      <PortSelectorDialog visible={portSelectorVisible} devices={portSelectorDevices} onConfirm={handlePortConfirm} onCancel={handlePortCancel} />

      {/* 配网向导 */}
      <DeviceSetupWizard visible={wizardState.visible} targetDevice={wizardState.targetDevice} onClose={closeWizard} onSuccess={handleWizardSuccess} />

      {/* 串口监视器 */}
      <SerialMonitorDrawer visible={serialMonitorState.visible} defaultPort={serialMonitorState.defaultPort} onClose={closeSerialMonitor} />
    </>
  );
};

export default DevicePage;
