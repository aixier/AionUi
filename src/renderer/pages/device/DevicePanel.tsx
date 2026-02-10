/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - DevicePanel
 * @mda CIM: UC-02/UC-04 -> PIM: DS-01/DS-02 -> PSM: RC-02 DevicePanel -> CODE: 本文件
 *
 * 设备管理面板主组件
 * 包含设备切换器、设备信息卡片、传感器模块网格、当前方案卡片和快捷操作按钮。
 * 所有数据通过 useDevice() hook 从 DeviceContext 获取。
 */

import { Button, Card, Grid, Message, Modal, Space, Tag, Typography } from '@arco-design/web-react';
import { Refresh, Power, UpdateRotation, Terminal, Wifi, Delete, Cpu, Search, AddOne, UsbOne } from '@icon-park/react';
import React, { useCallback, useState } from 'react';
import { ipcBridge } from '@/common';
import type { DetectResponse } from '@/common/hwTypes';
import type { BaseDevice } from '@/renderer/context/DeviceContext';
import { useDevice } from '@/renderer/hooks/useDevice';
import DeviceSelector from './DeviceSelector';
import DeviceInfoCard from './DeviceInfoCard';
import SensorModuleCard from './SensorModuleCard';
import ActiveSolutionCard from './ActiveSolutionCard';

const { Title, Paragraph, Text } = Typography;
const { Row, Col } = Grid;

/** 扫描到的设备类型 */
type ScannedDevice = DetectResponse['devices'][number];

/**
 * 设备管理面板
 * 对应 PSM-02 RC-02 DevicePanelPage 设计。
 */
const DevicePanel: React.FC = () => {
  const { devices, activeDevice, isConnected, sensorModules, switchDevice, refreshDevice, removeDevice, openWizard, openSerialMonitor, registerDevice } = useDevice();

  /** 刷新设备列表和当前设备状态 */
  const handleRefresh = useCallback(() => {
    refreshDevice();
  }, [refreshDevice]);

  /** 手动扫描 loading 状态 */
  const [scanning, setScanning] = useState(false);
  /** 扫描结果列表 */
  const [scannedDevices, setScannedDevices] = useState<ScannedDevice[]>([]);
  /** 正在添加的端口（防止重复点击） */
  const [addingPort, setAddingPort] = useState<string | null>(null);

  /** 手动扫描 — 只枚举端口+识别芯片，不打开串口 */
  const handleManualScan = useCallback(async () => {
    setScanning(true);
    try {
      const result = await ipcBridge.hwDevice.detect.invoke();
      setScannedDevices(result.devices);
      if (result.devices.length === 0) {
        Message.warning('未发现设备，请检查 USB 连接后重试');
      }
    } catch {
      Message.error('扫描失败，请重试');
    } finally {
      setScanning(false);
    }
  }, []);

  /** 从扫描列表添加设备 */
  const handleAddScannedDevice = useCallback(
    async (device: ScannedDevice) => {
      setAddingPort(device.port);
      try {
        const deviceId = await registerDevice(device.port, device.chipModel, device.firmwareVersion);
        if (deviceId) {
          Message.success(`${device.chipModel} (${device.port}) 已添加`);
          setScannedDevices((prev) => prev.filter((d) => d.port !== device.port));
        } else {
          Message.error('添加失败，请重试');
        }
      } finally {
        setAddingPort(null);
      }
    },
    [registerDevice]
  );

  /** 从扫描列表打开串口监视器（无需注册） */
  const handleScanMonitor = useCallback(
    (port: string) => {
      openSerialMonitor(port);
    },
    [openSerialMonitor]
  );

  /** 移除设备 — 弹出确认对话框后调用 removeDevice */
  const handleRemoveDevice = useCallback(
    (device: BaseDevice) => {
      Modal.confirm({
        title: '确认移除设备',
        content: `确定要移除设备「${device.name}」吗？移除后设备记录将被永久删除。`,
        okButtonProps: { status: 'danger' },
        okText: '移除',
        cancelText: '取消',
        onOk: async () => {
          await removeDevice(device.id);
        },
      });
    },
    [removeDevice]
  );

  /** 打开配网向导 — 传入当前设备信息 */
  const handleOpenWizard = useCallback(
    (device: BaseDevice) => {
      openWizard({
        id: device.id,
        name: device.name,
        serialPort: device.serialPort!,
      });
    },
    [openWizard]
  );

  /** 打开串口监视器 — 传入当前设备的串口 */
  const handleOpenSerialMonitor = useCallback(
    (device: BaseDevice) => {
      openSerialMonitor(device.serialPort);
    },
    [openSerialMonitor]
  );

  return (
    <div className='p-24px w-full box-border overflow-y-auto'>
      {/* 页面标题和设备切换器 */}
      <div className='flex items-center justify-between mb-16px flex-wrap gap-12px'>
        <Typography>
          <Title heading={4} style={{ margin: 0 }}>
            设备管理
          </Title>
        </Typography>
        <Space size='medium'>
          <DeviceSelector devices={devices} activeDeviceId={activeDevice?.id ?? null} onSwitch={switchDevice} />
          <Button type='secondary' icon={<Refresh theme='outline' size='16' fill='currentColor' />} onClick={handleRefresh}>
            刷新
          </Button>
        </Space>
      </div>

      {/* 无设备时：扫描引导 + 扫描结果列表 */}
      {devices.length === 0 && (
        <div>
          {/* 扫描操作栏 */}
          <div className='flex items-center gap-12px mb-16px'>
            <Button type='primary' loading={scanning} icon={<Search theme='outline' size='16' fill='currentColor' />} onClick={handleManualScan}>
              {scanning ? '扫描中...' : '扫描串口'}
            </Button>
            {scannedDevices.length > 0 && <Text type='secondary'>发现 {scannedDevices.length} 个设备</Text>}
          </div>

          {/* 扫描结果列表 */}
          {scannedDevices.length > 0 ? (
            <div className='flex flex-col gap-8px'>
              {scannedDevices.map((device) => (
                <Card key={device.port} size='small' style={{ borderColor: 'var(--color-border-2)' }} className='hover:border-[var(--color-primary-light-4)] transition-colors'>
                  <div className='flex items-center justify-between'>
                    {/* 左侧：设备信息 */}
                    <div className='flex items-center gap-12px'>
                      <UsbOne theme='outline' size='20' fill='var(--color-text-3)' />
                      <div>
                        <div className='flex items-center gap-8px'>
                          <Text bold>{device.port}</Text>
                          <Tag size='small' color='arcoblue'>
                            {device.chipModel}
                          </Tag>
                          {device.vendorId && (
                            <Text type='secondary' style={{ fontSize: 12 }}>
                              VID:{device.vendorId} PID:{device.productId}
                            </Text>
                          )}
                        </div>
                      </div>
                    </div>
                    {/* 右侧：操作按钮 */}
                    <Space size='small'>
                      <Button size='small' type='outline' icon={<Terminal theme='outline' size='14' fill='currentColor' />} onClick={() => handleScanMonitor(device.port)}>
                        监视器
                      </Button>
                      <Button size='small' type='primary' loading={addingPort === device.port} icon={<AddOne theme='outline' size='14' fill='currentColor' />} onClick={() => handleAddScannedDevice(device)}>
                        添加设备
                      </Button>
                    </Space>
                  </div>
                </Card>
              ))}
            </div>
          ) : !scanning ? (
            /* 未扫描时的空状态引导 */
            <div className='flex flex-col items-center justify-center py-48px'>
              <div className='mb-16px opacity-30'>
                <Cpu theme='outline' size='48' fill='currentColor' />
              </div>
              <Title heading={6} style={{ marginBottom: 8 }}>
                暂无设备
              </Title>
              <Paragraph type='secondary' style={{ textAlign: 'center', fontSize: 13 }}>
                连接 ESP32 开发板后点击「扫描串口」
                <br />
                支持 ESP32-S3、ESP32-C3 等系列
              </Paragraph>
            </div>
          ) : null}
        </div>
      )}

      {/* 设备信息和方案区域 */}
      {activeDevice && (
        <Row gutter={16}>
          {/* 左侧：设备信息 */}
          <Col xs={24} md={14} lg={16}>
            <DeviceInfoCard device={activeDevice} isConnected={isConnected} />
          </Col>

          {/* 右侧：当前运行方案 */}
          <Col xs={24} md={10} lg={8}>
            <ActiveSolutionCard solution={activeDevice.activeSolution ?? null} isConnected={isConnected} />
          </Col>
        </Row>
      )}

      {/* 传感器模块网格 */}
      {activeDevice && sensorModules.length > 0 && (
        <div className='mt-16px'>
          <Title heading={6} style={{ marginBottom: 12 }}>
            传感器模块
          </Title>
          <Row gutter={[16, 16]}>
            {sensorModules.map((module) => (
              <Col key={module.id} xs={24} sm={12} md={8} lg={6}>
                <SensorModuleCard module={module} />
              </Col>
            ))}
          </Row>
        </div>
      )}

      {/* 快捷操作 — 按设备状态动态显示可用操作按钮 */}
      {activeDevice && (
        <div className='mt-24px'>
          <Title heading={6} style={{ marginBottom: 12 }}>
            快捷操作
          </Title>
          <Space size='medium' wrap>
            {/* online 状态：更新固件、重启设备 */}
            {activeDevice.status === 'online' && (
              <>
                <Button type='outline' icon={<UpdateRotation theme='outline' size='16' fill='currentColor' />}>
                  更新固件
                </Button>
                <Button type='outline' status='warning' icon={<Power theme='outline' size='16' fill='currentColor' />}>
                  重启设备
                </Button>
              </>
            )}

            {/* discovered 状态：配网 */}
            {activeDevice.status === 'discovered' && (
              <Button type='outline' icon={<Wifi theme='outline' size='16' fill='currentColor' />} onClick={() => handleOpenWizard(activeDevice)}>
                配网
              </Button>
            )}

            {/* offline 和 online 状态：重新配网 */}
            {(activeDevice.status === 'offline' || activeDevice.status === 'online') && (
              <Button type='outline' icon={<Wifi theme='outline' size='16' fill='currentColor' />} onClick={() => handleOpenWizard(activeDevice)}>
                重新配网
              </Button>
            )}

            {/* 所有状态：串口监视器 */}
            <Button type='outline' icon={<Terminal theme='outline' size='16' fill='currentColor' />} onClick={() => handleOpenSerialMonitor(activeDevice)}>
              串口监视器
            </Button>

            {/* 所有状态：移除设备 */}
            <Button type='outline' status='danger' icon={<Delete theme='outline' size='16' fill='currentColor' />} onClick={() => handleRemoveDevice(activeDevice)}>
              移除设备
            </Button>
          </Space>
        </div>
      )}
    </div>
  );
};

export default DevicePanel;
