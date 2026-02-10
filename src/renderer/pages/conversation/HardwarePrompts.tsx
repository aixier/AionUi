/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HardwarePrompts - Pre-configured hardware scenario quick prompts
 * @mda CIM: UC-03 创建方案 -> PIM: DE-08 -> PSM: RC-01 HardwarePrompts -> CODE: HardwarePrompts.tsx
 *
 * Displays a responsive grid of prompt cards in the empty chat state,
 * allowing users to quickly start a hardware project by selecting a
 * pre-defined scenario. Each card shows an icon, title, and brief
 * description. Clicking a card triggers onSelect with the full prompt text.
 */

import React from 'react';
import { Card, Grid, Typography } from '@arco-design/web-react';
import { Thermometer, Sun, Wind, Shield, Leaf, VoiceOne } from '@icon-park/react';

const { Row, Col } = Grid;
const { Text } = Typography;

export interface HardwarePromptsProps {
  /** Callback when a prompt card is selected */
  onSelect: (prompt: string) => void;
}

/** Single preset prompt definition */
interface PresetPrompt {
  /** Card icon component */
  icon: React.ReactNode;
  /** Card title */
  title: string;
  /** Brief description shown below the title */
  description: string;
  /** Full prompt text sent to onSelect */
  prompt: string;
}

/**
 * Preset hardware scenario prompts.
 * Each entry corresponds to a common IoT/hardware project that
 * can be implemented on ESP32-based devices.
 */
const PRESET_PROMPTS: PresetPrompt[] = [
  {
    icon: <Thermometer size={20} fill='var(--color-primary-6)' />,
    title: '温湿度监控',
    description: '实时监测环境温度和湿度，支持数据记录和告警',
    prompt: '帮我做一个温度计，能够实时监测环境温度和湿度，当温度或湿度超过阈值时发送告警通知。',
  },
  {
    icon: <Sun size={20} fill='var(--color-primary-6)' />,
    title: '智能灯控',
    description: '灯光亮度和色温控制，支持定时和场景模式',
    prompt: '做一个智能灯控系统，能够控制灯光的开关、亮度和色温，支持定时开关和多种场景模式。',
  },
  {
    icon: <Wind size={20} fill='var(--color-primary-6)' />,
    title: '空气质量',
    description: '监测PM2.5、CO2等空气指标，评估室内空气质量',
    prompt: '创建一个空气质量监测器，能够检测PM2.5、CO2浓度和VOC指标，实时评估室内空气质量并给出改善建议。',
  },
  {
    icon: <Shield size={20} fill='var(--color-primary-6)' />,
    title: '安防报警',
    description: '门窗状态监测，入侵检测和远程告警',
    prompt: '做一个门窗安防系统，能够检测门窗的开关状态，发现异常开启时立即发送告警通知到手机。',
  },
  {
    icon: <Leaf size={20} fill='var(--color-primary-6)' />,
    title: '自动灌溉',
    description: '土壤湿度监测，自动浇水，远程控制',
    prompt: '帮我做一个智能浇花器，能够监测土壤湿度，当湿度低于设定值时自动浇水，支持远程手动控制。',
  },
  {
    icon: <VoiceOne size={20} fill='var(--color-primary-6)' />,
    title: '环境监测',
    description: '噪声分贝监测，环境声音分析和记录',
    prompt: '创建一个噪声监测仪，能够实时监测环境噪声分贝值，记录噪声变化趋势，超标时发送提醒。',
  },
];

/**
 * HardwarePrompts renders a responsive grid of hardware scenario cards
 * displayed in the empty chat state. Each card presents a common IoT
 * project idea that the user can select to quickly start a conversation.
 */
const HardwarePrompts: React.FC<HardwarePromptsProps> = ({ onSelect }) => {
  return (
    <div className='mx-auto w-full max-w-700px px-16px py-24px' style={{ userSelect: 'none' }}>
      {/* Section header */}
      <div className='text-center mb-20px'>
        <Text className='text-18px font-medium' style={{ color: 'var(--color-text-1)' }}>
          想做点什么？
        </Text>
        <div className='mt-4px'>
          <Text className='text-13px' style={{ color: 'var(--color-text-3)' }}>
            选择一个硬件场景快速开始，或直接输入你的想法
          </Text>
        </div>
      </div>

      {/* Prompt cards grid: 2 columns x 3 rows, responsive to 1 column on small screens */}
      <Row gutter={[12, 12]}>
        {PRESET_PROMPTS.map((item) => (
          <Col key={item.title} xs={24} sm={12}>
            <Card
              hoverable
              className='cursor-pointer transition-all'
              style={{
                borderRadius: '12px',
                border: '1px solid var(--color-border-2)',
                background: 'var(--color-bg-2)',
              }}
              bodyStyle={{ padding: '16px' }}
              onClick={() => onSelect(item.prompt)}
            >
              <div className='flex items-start gap-12px'>
                {/* Icon container */}
                <div className='shrink-0 flex items-center justify-center w-36px h-36px rd-8px' style={{ background: 'var(--color-primary-light-1)' }}>
                  {item.icon}
                </div>

                {/* Text content */}
                <div className='flex-1 min-w-0'>
                  <Text className='text-14px font-medium block' style={{ color: 'var(--color-text-1)' }}>
                    {item.title}
                  </Text>
                  <Text className='text-12px mt-2px block' style={{ color: 'var(--color-text-3)' }}>
                    {item.description}
                  </Text>
                </div>
              </div>
            </Card>
          </Col>
        ))}
      </Row>
    </div>
  );
};

export default HardwarePrompts;
