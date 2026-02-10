/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - DeviceSetupWizard
 * @mda CIM: UC-02 -> PIM: DS-01 -> PSM: RC-02 DevicePanel -> CODE: 本文件
 *
 * 设备配网向导组件
 * 分步引导用户完成 ESP32 设备的 WiFi 配网流程。
 * 使用 Arco Design Modal + Steps 实现三步向导：
 *   Step 1: 选择连接方式（WiFi / 仅 USB）
 *   Step 2: 输入 WiFi 凭证（SSID、密码、高级设置）
 *   Step 3: 实时配网进度（进度条 + 分步状态列表 + 串口日志面板）
 * 配网成功/失败后显示对应的结果界面。
 *
 * 配网流程通过 ipcBridge.hwDevice.provision 单次调用完成，
 * 向导通过定时器模拟分步进度推进，最终由 IPC 响应决定成功或失败。
 */

import { Button, Collapse, Input, Modal, Progress, Radio, Space, Steps, Tag, Typography } from '@arco-design/web-react';
import { CheckOne, CloseOne, Loading, MoreOne, Setting, Wifi, LinkOne } from '@icon-park/react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ipcBridge } from '@/common';

const { Title, Paragraph, Text } = Typography;
const { Step } = Steps;
const CollapseItem = Collapse.Item;

// ==================== Types ====================

/** DeviceSetupWizard 组件属性 */
export interface DeviceSetupWizardProps {
  /** 是否显示配网向导 */
  visible: boolean;
  /** 目标设备信息（为 null 时不渲染向导内容） */
  targetDevice: { id: string; name: string; serialPort: string } | null;
  /** 关闭向导回调 */
  onClose: () => void;
  /** 配网成功回调（可选） */
  onSuccess?: (deviceId: string) => void;
}

/** 配网分步状态 */
type ProvisionStepStatus = 'wait' | 'process' | 'finish' | 'error';

/** 配网步骤定义 */
interface ProvisionStepItem {
  /** 步骤标签 */
  label: string;
  /** 当前状态 */
  status: ProvisionStepStatus;
}

/** 串口日志条目 */
interface SerialLogEntry {
  /** 时间戳（Unix ms） */
  timestamp: number;
  /** 日志内容 */
  content: string;
}

/** 配网结果信息 */
interface ProvisionResult {
  /** 设备 ID */
  deviceId: string;
  /** 设备 IP 地址 */
  ipAddress: string;
}

// ==================== Constants ====================

/** 默认波特率 */
const DEFAULT_BAUD_RATE = 115200;

/** 默认连接超时（毫秒） */
const DEFAULT_TIMEOUT_MS = 15000;

/** 配网 6 个步骤的初始定义 */
const INITIAL_PROVISION_STEPS: ProvisionStepItem[] = [
  { label: '连接串口', status: 'wait' },
  { label: '中断设备执行', status: 'wait' },
  { label: '发送 WiFi 凭证', status: 'wait' },
  { label: '等待设备连接', status: 'wait' },
  { label: '验证网络连接', status: 'wait' },
  { label: '完成配网', status: 'wait' },
];

/** 每个模拟步骤的推进间隔（毫秒） */
const STEP_INTERVAL_MS = 1500;

/** WiFi 配网失败时的常见原因列表 */
const FAILURE_REASONS = ['WiFi 名称或密码错误', 'WiFi 信号太弱，设备无法连接', '设备不支持 5GHz WiFi（仅支持 2.4GHz）'];

// ==================== Helper: Step Status Icon ====================

/**
 * 渲染配网步骤的状态图标
 * - finish: 绿色对勾
 * - process: 蓝色加载动画
 * - error: 红色叉号
 * - wait: 灰色空心圆
 */
function renderStepIcon(status: ProvisionStepStatus): React.ReactNode {
  switch (status) {
    case 'finish':
      return <CheckOne theme='filled' size='18' fill='rgb(var(--green-6))' />;
    case 'process':
      return (
        <span className='inline-flex animate-spin'>
          <Loading theme='outline' size='18' fill='rgb(var(--primary-6))' />
        </span>
      );
    case 'error':
      return <CloseOne theme='filled' size='18' fill='rgb(var(--red-6))' />;
    case 'wait':
    default:
      return <MoreOne theme='outline' size='18' fill='var(--color-text-4)' />;
  }
}

// ==================== Component ====================

/**
 * 设备配网向导
 *
 * 三步引导 + 成功/失败结果界面：
 * 1. 选择连接方式（WiFi / 仅 USB 调试模式）
 * 2. WiFi 凭证输入（SSID、密码、高级设置：波特率、超时）
 * 3. 配网进度（进度条 + 6 步状态 + 串口日志面板）
 * 4. 结果界面（成功 / 失败）
 *
 * 需求覆盖：3.1 - 3.12
 */
const DeviceSetupWizard: React.FC<DeviceSetupWizardProps> = ({ visible, targetDevice, onClose, onSuccess }) => {
  // ==================== 向导步骤状态 ====================

  /** 当前步骤索引：0=选择连接方式, 1=WiFi 凭证, 2=配网进度 */
  const [currentStep, setCurrentStep] = useState(0);

  /** 连接方式：wifi 或 usb_only */
  const [connectionType, setConnectionType] = useState<'wifi' | 'usb_only'>('wifi');

  // ==================== WiFi 表单状态 ====================

  /** WiFi SSID */
  const [ssid, setSsid] = useState('');

  /** WiFi 密码 */
  const [password, setPassword] = useState('');

  /** 密码是否可见 */
  const [passwordVisible, setPasswordVisible] = useState(false);

  /** 波特率（高级设置） */
  const [baudRate, setBaudRate] = useState(DEFAULT_BAUD_RATE);

  /** 超时时间（毫秒，高级设置） */
  const [timeout, setTimeout_] = useState(DEFAULT_TIMEOUT_MS);

  // ==================== 配网进度状态 ====================

  /** 配网总体状态 */
  const [provisionStatus, setProvisionStatus] = useState<'idle' | 'in_progress' | 'success' | 'failed'>('idle');

  /** 6 个配网步骤的状态 */
  const [provisionSteps, setProvisionSteps] = useState<ProvisionStepItem[]>(INITIAL_PROVISION_STEPS.map((s) => ({ ...s })));

  /** 串口日志列表 */
  const [serialLogs, setSerialLogs] = useState<SerialLogEntry[]>([]);

  /** 配网成功结果 */
  const [result, setResult] = useState<ProvisionResult | null>(null);

  /** 配网失败错误信息 */
  const [errorMessage, setErrorMessage] = useState('');

  /** 配网失败时后端返回的原因列表（优先使用后端返回，fallback 到默认列表） */
  const [failureReasons, setFailureReasons] = useState<string[]>([]);

  // ==================== Refs ====================

  /** 步骤推进定时器 ID（用于清理） */
  const stepTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  /** 当前模拟推进到的步骤索引 */
  const currentSimStepRef = useRef(0);

  /** 日志面板滚动容器 */
  const logContainerRef = useRef<HTMLDivElement>(null);

  /** 标记组件是否已卸载，防止异步操作后更新已卸载组件状态 */
  const mountedRef = useRef(true);

  // ==================== 计算属性 ====================

  /** 进度百分比（基于已完成的步骤数量） */
  const progressPercent = useMemo(() => {
    const finished = provisionSteps.filter((s) => s.status === 'finish').length;
    return Math.round((finished / provisionSteps.length) * 100);
  }, [provisionSteps]);

  /** "开始配网"按钮是否禁用（SSID 为空时禁用） */
  const isStartDisabled = useMemo(() => !ssid.trim(), [ssid]);

  // ==================== 生命周期 ====================

  /** 组件卸载清理 */
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (stepTimerRef.current) {
        clearInterval(stepTimerRef.current);
        stepTimerRef.current = null;
      }
    };
  }, []);

  /** 当向导关闭时重置所有状态 */
  useEffect(() => {
    if (!visible) {
      // 延迟重置，避免关闭动画中看到状态跳变
      const timer = window.setTimeout(() => {
        if (!mountedRef.current) return;
        setCurrentStep(0);
        setConnectionType('wifi');
        setSsid('');
        setPassword('');
        setPasswordVisible(false);
        setBaudRate(DEFAULT_BAUD_RATE);
        setTimeout_(DEFAULT_TIMEOUT_MS);
        setProvisionStatus('idle');
        setProvisionSteps(INITIAL_PROVISION_STEPS.map((s) => ({ ...s })));
        setSerialLogs([]);
        setResult(null);
        setErrorMessage('');
        setFailureReasons([]);
        currentSimStepRef.current = 0;
        if (stepTimerRef.current) {
          clearInterval(stepTimerRef.current);
          stepTimerRef.current = null;
        }
      }, 300);
      return () => window.clearTimeout(timer);
    }
  }, [visible]);

  /** 串口日志追加时自动滚动到底部 */
  useEffect(() => {
    if (logContainerRef.current) {
      logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
    }
  }, [serialLogs]);

  // ==================== 日志辅助方法 ====================

  /** 追加一条串口日志 */
  const appendLog = useCallback((content: string) => {
    if (!mountedRef.current) return;
    setSerialLogs((prev) => [...prev, { timestamp: Date.now(), content }]);
  }, []);

  // ==================== 配网步骤模拟推进 ====================

  /**
   * 将指定步骤设置为指定状态
   */
  const updateStepStatus = useCallback((stepIndex: number, status: ProvisionStepStatus) => {
    if (!mountedRef.current) return;
    setProvisionSteps((prev) => prev.map((s, i) => (i === stepIndex ? { ...s, status } : s)));
  }, []);

  /**
   * 启动模拟步骤推进
   * 每隔 STEP_INTERVAL_MS 将下一个步骤从 wait -> process，
   * 并将上一个 process 步骤标记为 finish。
   * 最多推进到第 5 步（索引 4，即"验证网络连接"），
   * 第 6 步（完成配网）由实际 IPC 响应决定。
   */
  const startStepSimulation = useCallback(() => {
    currentSimStepRef.current = 0;

    // 立即设置第一步为 process
    updateStepStatus(0, 'process');
    appendLog('[系统] 正在连接串口...');

    stepTimerRef.current = setInterval(() => {
      if (!mountedRef.current) {
        if (stepTimerRef.current) clearInterval(stepTimerRef.current);
        return;
      }

      const currentIdx = currentSimStepRef.current;

      // 将当前步骤标记为完成
      updateStepStatus(currentIdx, 'finish');

      const nextIdx = currentIdx + 1;
      currentSimStepRef.current = nextIdx;

      // 最多推进到第 5 步（索引 4），等待 IPC 响应来决定最后一步
      if (nextIdx < 5) {
        updateStepStatus(nextIdx, 'process');

        // 追加模拟日志
        const stepLabels = [
          '', // 0: 已经在开始时打过日志了
          '[系统] 正在中断设备当前执行...',
          '[系统] 正在发送 WiFi 凭证...',
          '[系统] 等待设备连接 WiFi 网络...',
          '[系统] 正在验证网络连接...',
        ];
        if (stepLabels[nextIdx]) {
          appendLog(stepLabels[nextIdx]);
        }
      } else {
        // 已推进完前 5 步，停止定时器
        if (stepTimerRef.current) {
          clearInterval(stepTimerRef.current);
          stepTimerRef.current = null;
        }
      }
    }, STEP_INTERVAL_MS);
  }, [updateStepStatus, appendLog]);

  /**
   * 停止步骤模拟推进
   */
  const stopStepSimulation = useCallback(() => {
    if (stepTimerRef.current) {
      clearInterval(stepTimerRef.current);
      stepTimerRef.current = null;
    }
  }, []);

  // ==================== 核心操作回调 ====================

  /**
   * Step 1: 点击"下一步"
   * 如果选择了 USB Only，直接关闭向导
   * 如果选择了 WiFi，进入 Step 2
   */
  const handleStep1Next = useCallback(() => {
    if (connectionType === 'usb_only') {
      // 仅 USB 串口模式 → 关闭向导，设备保持 discovered 状态（需求 3.3）
      onClose();
      return;
    }
    setCurrentStep(1);
  }, [connectionType, onClose]);

  /**
   * Step 1: 点击"跳过"
   * 关闭向导，设备保持注册但未配网状态
   */
  const handleSkip = useCallback(() => {
    onClose();
  }, [onClose]);

  /**
   * Step 2: 点击"上一步"
   * 回退到 Step 1
   */
  const handleStep2Back = useCallback(() => {
    setCurrentStep(0);
  }, []);

  /**
   * Step 2: 点击"开始配网"
   * 进入 Step 3 并发起 IPC 配网调用
   */
  const handleStartProvision = useCallback(async () => {
    if (!targetDevice || !ssid.trim()) return;

    // 进入 Step 3
    setCurrentStep(2);
    setProvisionStatus('in_progress');
    setSerialLogs([]);
    setResult(null);
    setErrorMessage('');
    setProvisionSteps(INITIAL_PROVISION_STEPS.map((s) => ({ ...s })));

    // 启动模拟步骤推进
    startStepSimulation();

    try {
      // 调用 IPC 执行配网（单次调用，内部处理所有 6 步）
      const response = await ipcBridge.hwDevice.provision.invoke({
        port: targetDevice.serialPort,
        ssid: ssid.trim(),
        password,
      });

      if (!mountedRef.current) return;

      // 停止模拟推进
      stopStepSimulation();

      if (response.success) {
        // 配网成功 — 将所有步骤标记为完成（需求 3.8）
        setProvisionSteps((prev) => prev.map((s) => ({ ...s, status: 'finish' as ProvisionStepStatus })));
        setProvisionStatus('success');
        setResult({
          deviceId: response.deviceId ?? targetDevice.id,
          ipAddress: response.ipAddress ?? '',
        });
        appendLog('[系统] 配网成功！设备已上线。');
      } else {
        // 配网失败 — 将当前 process 步骤标记为 error（需求 3.9）
        setProvisionSteps((prev) => prev.map((s) => (s.status === 'process' ? { ...s, status: 'error' as ProvisionStepStatus } : s)));
        setProvisionStatus('failed');
        setErrorMessage(response.error ?? '配网失败，请检查 WiFi 配置后重试。');
        // 使用后端返回的 reasons（如果有），否则 fallback 到默认列表（需求 15.3）
        setFailureReasons(response.reasons && response.reasons.length > 0 ? response.reasons : FAILURE_REASONS);
        appendLog(`[错误] ${response.error ?? '配网失败'}`);
      }
    } catch (err: unknown) {
      if (!mountedRef.current) return;

      // IPC 调用异常
      stopStepSimulation();

      setProvisionSteps((prev) => prev.map((s) => (s.status === 'process' ? { ...s, status: 'error' as ProvisionStepStatus } : s)));
      setProvisionStatus('failed');
      const message = err instanceof Error ? err.message : '配网过程中发生未知错误';
      setErrorMessage(message);
      // IPC 异常时使用默认原因列表
      setFailureReasons(FAILURE_REASONS);
      appendLog(`[错误] ${message}`);
    }
  }, [targetDevice, ssid, password, startStepSimulation, stopStepSimulation, appendLog]);

  /**
   * 失败后点击"重试" — 回退到 Step 2 并保留之前填写的 WiFi 凭证（需求 3.10）
   */
  const handleRetry = useCallback(() => {
    setCurrentStep(1);
    setProvisionStatus('idle');
    setProvisionSteps(INITIAL_PROVISION_STEPS.map((s) => ({ ...s })));
    setSerialLogs([]);
    setResult(null);
    setErrorMessage('');
    setFailureReasons([]);
    currentSimStepRef.current = 0;
  }, []);

  /**
   * 失败后点击"查看串口日志"
   * 关闭向导，由父组件打开串口监视器
   */
  const handleViewSerialLog = useCallback(() => {
    onClose();
  }, [onClose]);

  /**
   * 成功后点击"进入设备管理"
   */
  const handleEnterDeviceManagement = useCallback(() => {
    if (result) {
      onSuccess?.(result.deviceId);
    }
    onClose();
  }, [result, onSuccess, onClose]);

  /**
   * 成功后点击"完成"
   */
  const handleComplete = useCallback(() => {
    if (result) {
      onSuccess?.(result.deviceId);
    }
    onClose();
  }, [result, onSuccess, onClose]);

  /**
   * 取消配网 — 终止配网操作，关闭向导（需求 3.11）
   */
  const handleCancel = useCallback(() => {
    stopStepSimulation();
    onClose();
  }, [stopStepSimulation, onClose]);

  // ==================== Steps 组件的当前步骤索引 ====================

  /**
   * Arco Steps 组件的 current 属性值。
   * Step 0/1/2 分别对应 Steps 的 1/2/3。
   * 配网进度阶段（currentStep=2）进一步细分为成功/失败界面，
   * 但 Steps 指示器始终停在第 3 步。
   */
  const stepsCurrentIndex = useMemo(() => {
    return currentStep + 1;
  }, [currentStep]);

  // ==================== 渲染方法 ====================

  /**
   * 格式化时间戳为 HH:mm:ss 格式
   */
  const formatTimestamp = useCallback((ts: number): string => {
    const d = new Date(ts);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  }, []);

  /**
   * Step 1: 选择连接方式
   */
  const renderStep1 = () => (
    <div className='flex flex-col gap-16px py-16px'>
      <Paragraph type='secondary'>请选择设备的网络连接方式：</Paragraph>

      <Radio.Group value={connectionType} onChange={(val: string) => setConnectionType(val as 'wifi' | 'usb_only')} direction='vertical' style={{ width: '100%' }}>
        {/* WiFi 无线连接 */}
        <Radio value='wifi' style={{ marginBottom: 8, width: '100%' }}>
          {({ checked }) => (
            <div
              className='flex items-center gap-12px p-12px rounded-6px w-full cursor-pointer'
              style={{
                border: `1px solid ${checked ? 'var(--color-primary-light-4)' : 'var(--color-border)'}`,
                backgroundColor: checked ? 'var(--color-primary-light-1)' : 'transparent',
                transition: 'all 0.2s',
              }}
            >
              <Wifi theme='outline' size='24' fill={checked ? 'rgb(var(--primary-6))' : 'var(--color-text-3)'} />
              <div className='flex flex-col'>
                <Text bold>WiFi 无线连接</Text>
                <Text type='secondary' style={{ fontSize: 12 }}>
                  通过 WiFi 连接局域网，支持无线数据传输和远程控制
                </Text>
              </div>
            </div>
          )}
        </Radio>

        {/* 仅 USB 串口 */}
        <Radio value='usb_only' style={{ width: '100%' }}>
          {({ checked }) => (
            <div
              className='flex items-center gap-12px p-12px rounded-6px w-full cursor-pointer'
              style={{
                border: `1px solid ${checked ? 'var(--color-primary-light-4)' : 'var(--color-border)'}`,
                backgroundColor: checked ? 'var(--color-primary-light-1)' : 'transparent',
                transition: 'all 0.2s',
              }}
            >
              <LinkOne theme='outline' size='24' fill={checked ? 'rgb(var(--primary-6))' : 'var(--color-text-3)'} />
              <div className='flex flex-col'>
                <Text bold>仅 USB 串口（调试模式）</Text>
                <Text type='secondary' style={{ fontSize: 12 }}>
                  仅通过 USB 串口通信，适合开发调试场景
                </Text>
              </div>
            </div>
          )}
        </Radio>
      </Radio.Group>

      {/* 操作按钮 */}
      <div className='flex justify-end gap-8px mt-8px'>
        <Button onClick={handleSkip}>跳过</Button>
        <Button type='primary' onClick={handleStep1Next}>
          下一步
        </Button>
      </div>
    </div>
  );

  /**
   * Step 2: WiFi 凭证输入
   */
  const renderStep2 = () => (
    <div className='flex flex-col gap-16px py-16px'>
      <Paragraph type='secondary'>请输入目标 WiFi 网络的连接信息：</Paragraph>

      {/* WiFi SSID */}
      <div className='flex flex-col gap-4px'>
        <Text style={{ fontSize: 13 }}>
          WiFi 名称 <Text type='error'>*</Text>
        </Text>
        <Input placeholder='请输入 WiFi 名称（SSID）' value={ssid} onChange={(val) => setSsid(val)} allowClear />
        {!ssid.trim() && ssid !== '' && (
          <Text type='error' style={{ fontSize: 12 }}>
            WiFi 名称不能为空
          </Text>
        )}
      </div>

      {/* WiFi 密码 */}
      <div className='flex flex-col gap-4px'>
        <Text style={{ fontSize: 13 }}>WiFi 密码</Text>
        <Input.Password placeholder='请输入 WiFi 密码' value={password} onChange={(val) => setPassword(val)} visibility={passwordVisible} onVisibilityChange={setPasswordVisible} />
      </div>

      {/* 高级设置折叠区域 */}
      <Collapse bordered={false} style={{ backgroundColor: 'transparent' }}>
        <CollapseItem
          header={
            <Text type='secondary' style={{ fontSize: 13 }}>
              高级设置
            </Text>
          }
          name='advanced'
        >
          <div className='flex flex-col gap-12px'>
            {/* 波特率 */}
            <div className='flex flex-col gap-4px'>
              <Text type='secondary' style={{ fontSize: 12 }}>
                波特率
              </Text>
              <Input
                placeholder='115200'
                value={String(baudRate)}
                onChange={(val) => {
                  const num = parseInt(val, 10);
                  if (!isNaN(num) && num > 0) {
                    setBaudRate(num);
                  }
                }}
                addAfter='bps'
                style={{ width: 200 }}
              />
            </div>

            {/* 连接超时 */}
            <div className='flex flex-col gap-4px'>
              <Text type='secondary' style={{ fontSize: 12 }}>
                连接超时
              </Text>
              <Input
                placeholder='15000'
                value={String(timeout)}
                onChange={(val) => {
                  const num = parseInt(val, 10);
                  if (!isNaN(num) && num > 0) {
                    setTimeout_(num);
                  }
                }}
                addAfter='ms'
                style={{ width: 200 }}
              />
            </div>
          </div>
        </CollapseItem>
      </Collapse>

      {/* 操作按钮 */}
      <div className='flex justify-end gap-8px mt-8px'>
        <Button onClick={handleStep2Back}>上一步</Button>
        <Button type='primary' disabled={isStartDisabled} onClick={handleStartProvision}>
          开始配网
        </Button>
      </div>
    </div>
  );

  /**
   * Step 3: 配网进度（含成功/失败界面）
   */
  const renderStep3 = () => {
    // ===== 成功界面 =====
    if (provisionStatus === 'success' && result) {
      return (
        <div className='flex flex-col items-center gap-16px py-24px'>
          <CheckOne theme='filled' size='48' fill='rgb(var(--green-6))' />
          <Title heading={5} style={{ margin: 0 }}>
            配网成功
          </Title>

          {/* 设备信息 */}
          <div className='flex flex-col gap-8px w-full' style={{ maxWidth: 320 }}>
            <div className='flex items-center justify-between'>
              <Text type='secondary'>设备名称</Text>
              <Text>{targetDevice?.name ?? '--'}</Text>
            </div>
            <div className='flex items-center justify-between'>
              <Text type='secondary'>IP 地址</Text>
              <Tag color='arcoblue'>{result.ipAddress || '--'}</Tag>
            </div>
            <div className='flex items-center justify-between'>
              <Text type='secondary'>固件版本</Text>
              <Text>{targetDevice ? 'HW-OS' : '--'}</Text>
            </div>
          </div>

          {/* 操作按钮 */}
          <Space size='medium' style={{ marginTop: 8 }}>
            <Button type='primary' onClick={handleEnterDeviceManagement}>
              进入设备管理
            </Button>
            <Button onClick={handleComplete}>完成</Button>
          </Space>
        </div>
      );
    }

    // ===== 失败界面 =====
    if (provisionStatus === 'failed') {
      return (
        <div className='flex flex-col items-center gap-16px py-24px'>
          <CloseOne theme='filled' size='48' fill='rgb(var(--red-6))' />
          <Title heading={5} style={{ margin: 0 }}>
            配网失败
          </Title>

          {/* 错误信息 */}
          <Paragraph style={{ textAlign: 'center', maxWidth: 360 }}>{errorMessage || '配网过程中发生错误，请检查配置后重试。'}</Paragraph>

          {/* 可能原因列表 — 优先使用后端返回的 reasons，fallback 到默认列表（需求 15.3） */}
          {failureReasons.length > 0 && (
            <div className='flex flex-col gap-4px w-full' style={{ maxWidth: 360 }}>
              <Text type='secondary' style={{ fontSize: 13, marginBottom: 4 }}>
                可能原因：
              </Text>
              {failureReasons.map((reason, index) => (
                <div key={index} className='flex items-start gap-6px'>
                  <Text type='secondary' style={{ fontSize: 12, lineHeight: '20px' }}>
                    {index + 1}.
                  </Text>
                  <Text type='secondary' style={{ fontSize: 12, lineHeight: '20px' }}>
                    {reason}
                  </Text>
                </div>
              ))}
            </div>
          )}

          {/* 操作按钮 */}
          <Space size='medium' style={{ marginTop: 8 }}>
            <Button type='primary' onClick={handleRetry}>
              重试
            </Button>
            <Button onClick={handleViewSerialLog}>查看串口日志</Button>
            <Button onClick={handleCancel}>取消</Button>
          </Space>
        </div>
      );
    }

    // ===== 配网进行中界面 =====
    return (
      <div className='flex flex-col gap-16px py-16px'>
        {/* 进度条 */}
        <Progress percent={progressPercent} status={undefined} animation />

        {/* 分步状态列表 */}
        <div className='flex flex-col gap-8px'>
          {provisionSteps.map((step, index) => (
            <div key={index} className='flex items-center gap-8px'>
              {renderStepIcon(step.status)}
              <Text
                style={{
                  color: step.status === 'finish' ? 'rgb(var(--green-6))' : step.status === 'process' ? 'rgb(var(--primary-6))' : step.status === 'error' ? 'rgb(var(--red-6))' : 'var(--color-text-3)',
                  fontSize: 13,
                }}
              >
                {step.label}
              </Text>
            </div>
          ))}
        </div>

        {/* 实时串口日志面板 */}
        <div className='flex flex-col gap-4px'>
          <Text type='secondary' style={{ fontSize: 12 }}>
            串口日志
          </Text>
          <div
            ref={logContainerRef}
            className='rounded-6px p-8px overflow-y-auto'
            style={{
              backgroundColor: 'var(--color-fill-2)',
              border: '1px solid var(--color-border)',
              height: 140,
              fontFamily: 'monospace',
              fontSize: 12,
              lineHeight: '18px',
            }}
          >
            {serialLogs.length === 0 ? (
              <Text type='secondary' style={{ fontSize: 12 }}>
                等待串口数据...
              </Text>
            ) : (
              serialLogs.map((log, index) => (
                <div key={index} className='flex gap-6px'>
                  <span style={{ color: 'var(--color-text-4)', whiteSpace: 'nowrap' }}>[{formatTimestamp(log.timestamp)}]</span>
                  <span
                    style={{
                      color: log.content.startsWith('[错误]') ? 'rgb(var(--red-6))' : log.content.startsWith('[系统]') ? 'var(--color-text-2)' : 'var(--color-text-1)',
                      wordBreak: 'break-all',
                    }}
                  >
                    {log.content}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        {/* 取消按钮 */}
        <div className='flex justify-end mt-4px'>
          <Button onClick={handleCancel}>取消</Button>
        </div>
      </div>
    );
  };

  // ==================== Modal 渲染 ====================

  return (
    <Modal
      title={
        <span className='flex items-center gap-8px'>
          <Setting theme='outline' size='18' fill='currentColor' />
          配网向导
          {targetDevice && (
            <Tag size='small' color='arcoblue' style={{ marginLeft: 4 }}>
              {targetDevice.name}
            </Tag>
          )}
        </span>
      }
      visible={visible}
      onCancel={handleCancel}
      footer={null}
      unmountOnExit
      maskClosable={provisionStatus !== 'in_progress'}
      closable={provisionStatus !== 'in_progress'}
      style={{ maxWidth: 520 }}
    >
      {/* Arco Steps 顶部指示器 */}
      <Steps current={stepsCurrentIndex} size='small' style={{ marginBottom: 16 }}>
        <Step title='连接方式' />
        <Step title='WiFi 配置' />
        <Step title='配网' />
      </Steps>

      {/* 步骤内容 */}
      {currentStep === 0 && renderStep1()}
      {currentStep === 1 && renderStep2()}
      {currentStep === 2 && renderStep3()}
    </Modal>
  );
};

export default DeviceSetupWizard;
