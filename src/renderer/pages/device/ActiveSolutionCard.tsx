/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - ActiveSolutionCard
 * @mda CIM: UC-02/UC-04 -> PIM: DS-01/DS-02 -> PSM: RC-02 DevicePanel -> CODE: 本文件
 *
 * 当前运行方案卡片
 * 展示当前设备正在运行的方案名称、运行状态，
 * 以及停止/重启快捷控制按钮。
 */

import { Badge, Button, Card, Space, Typography } from '@arco-design/web-react';
import { PlayOne, PauseOne } from '@icon-park/react';
import React from 'react';

const { Text, Paragraph } = Typography;

interface ActiveSolutionCardProps {
  /** 当前运行的方案信息（null 表示无运行方案） */
  solution: { id: string; name: string } | null;
  /** 设备是否在线 */
  isConnected: boolean;
}

/**
 * 当前运行方案卡片
 * 展示设备上正在运行的方案，提供停止和重启操作。
 * 当无方案运行时显示空状态提示。
 */
const ActiveSolutionCard: React.FC<ActiveSolutionCardProps> = ({ solution, isConnected }) => {
  return (
    <Card title='当前方案' hoverable style={{ marginBottom: 16, height: '100%' }}>
      {solution ? (
        <div>
          {/* 方案名称和运行状态 */}
          <div className='flex items-center gap-8px mb-12px'>
            <Badge status='processing' />
            <Text bold style={{ fontSize: 16 }}>
              {solution.name}
            </Text>
          </div>

          {/* 运行状态文本 */}
          <Paragraph type='secondary' style={{ marginBottom: 16 }}>
            方案正在运行中
          </Paragraph>

          {/* 快捷控制按钮 */}
          <Space size='small'>
            <Button type='outline' status='danger' size='small' disabled={!isConnected} icon={<PauseOne theme='outline' size='14' fill='currentColor' />}>
              停止
            </Button>
            <Button type='outline' size='small' disabled={!isConnected} icon={<PlayOne theme='outline' size='14' fill='currentColor' />}>
              重启
            </Button>
          </Space>
        </div>
      ) : (
        <div className='text-center py-16px'>
          <Paragraph type='secondary'>当前无运行中的方案。可通过 AI 对话生成方案并推送到设备。</Paragraph>
        </div>
      )}
    </Card>
  );
};

export default ActiveSolutionCard;
