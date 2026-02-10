/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - SolutionPreview
 * @mda CIM: UC-03 创建方案 -> PIM: DS-04 -> PSM: RC-01 SolutionPreview -> CODE: 本文件
 *
 * AI 生成方案预览卡片组件
 * 在对话中以卡片形式展示 AI 生成的硬件方案，包含方案名称、描述、
 * 代码预览（前 10 行）、所需模块列表和"推送到设备"按钮。
 */

import { Button, Card, Space, Tag, Typography } from '@arco-design/web-react';
import { Code, LoadingOne } from '@icon-park/react';
import React, { useMemo } from 'react';

const { Title, Paragraph, Text } = Typography;

/** 方案数据结构 */
interface Solution {
  /** 方案名称 */
  name: string;
  /** 方案描述 */
  description: string;
  /** 脚本源码 */
  script: string;
  /** 脚本语言 */
  language: 'python' | 'micropython' | 'lua';
  /** 所需传感器模块列表 */
  modules?: string[];
}

/** SolutionPreview 组件属性 */
interface SolutionPreviewProps {
  /** AI 生成的方案数据 */
  solution: Solution;
  /** 推送到设备回调 */
  onPush?: () => void;
  /** 是否正在推送中 */
  isPushing?: boolean;
}

/** 代码预览最大行数 */
const MAX_PREVIEW_LINES = 10;

/** 语言标签显示映射 */
const LANGUAGE_LABELS: Record<Solution['language'], string> = {
  python: 'Python',
  micropython: 'MicroPython',
  lua: 'Lua',
};

/** 语言标签颜色映射 */
const LANGUAGE_COLORS: Record<Solution['language'], string> = {
  python: 'blue',
  micropython: 'arcoblue',
  lua: 'purple',
};

/**
 * 截取脚本前 N 行作为预览，超出部分显示省略提示
 */
const getCodePreview = (script: string, maxLines: number): { code: string; truncated: boolean } => {
  const lines = script.split('\n');
  if (lines.length <= maxLines) {
    return { code: script, truncated: false };
  }
  return {
    code: lines.slice(0, maxLines).join('\n'),
    truncated: true,
  };
};

/**
 * SolutionPreview - AI 方案预览卡片
 *
 * 在对话流中以卡片样式展示 AI 生成的硬件方案：
 * - 方案名称和描述
 * - 代码预览片段（等宽字体，前 10 行）
 * - 所需传感器模块标签列表
 * - "推送到设备"按钮，带加载状态
 */
const SolutionPreview: React.FC<SolutionPreviewProps> = ({ solution, onPush, isPushing = false }) => {
  const { code, truncated } = useMemo(() => getCodePreview(solution.script, MAX_PREVIEW_LINES), [solution.script]);

  const languageLabel = LANGUAGE_LABELS[solution.language] ?? solution.language;
  const languageColor = LANGUAGE_COLORS[solution.language] ?? 'gray';

  return (
    <Card
      className='my-8px'
      style={{
        maxWidth: 560,
        border: '1px solid var(--color-border-2)',
        borderRadius: 8,
      }}
      bodyStyle={{ padding: '16px' }}
    >
      {/* 标题区域：方案名称 + 语言标签 */}
      <div className='flex items-center justify-between mb-8px'>
        <Space size={8} align='center'>
          <Code theme='outline' size='18' fill='var(--color-primary)' />
          <Title heading={6} style={{ margin: 0 }}>
            {solution.name}
          </Title>
        </Space>
        <Tag color={languageColor} size='small'>
          {languageLabel}
        </Tag>
      </div>

      {/* 方案描述 */}
      <Paragraph type='secondary' style={{ fontSize: 13, marginBottom: 12 }}>
        {solution.description}
      </Paragraph>

      {/* 代码预览区域 */}
      <div
        className='rounded-6px mb-12px'
        style={{
          backgroundColor: 'var(--color-bg-2)',
          border: '1px solid var(--color-border-1)',
          overflow: 'hidden',
        }}
      >
        <pre
          style={{
            margin: 0,
            padding: '12px',
            fontSize: 12,
            lineHeight: 1.6,
            fontFamily: "'Fira Code', 'Cascadia Code', Consolas, monospace",
            overflowX: 'auto',
            color: 'var(--color-text-1)',
            whiteSpace: 'pre',
          }}
        >
          {code}
        </pre>
        {truncated && (
          <div
            className='px-12px py-6px'
            style={{
              borderTop: '1px solid var(--color-border-1)',
              backgroundColor: 'var(--color-bg-3)',
            }}
          >
            <Text type='secondary' style={{ fontSize: 11 }}>
              ... 更多代码已省略
            </Text>
          </div>
        )}
      </div>

      {/* 所需模块列表 */}
      {solution.modules && solution.modules.length > 0 && (
        <div className='mb-12px'>
          <Text type='secondary' style={{ fontSize: 12, marginBottom: 4, display: 'block' }}>
            所需模块
          </Text>
          <Space size={4} wrap>
            {solution.modules.map((mod) => (
              <Tag key={mod} size='small' color='green'>
                {mod}
              </Tag>
            ))}
          </Space>
        </div>
      )}

      {/* 推送按钮 */}
      {onPush && (
        <Button type='primary' long loading={isPushing} disabled={isPushing} icon={isPushing ? <LoadingOne theme='outline' size='14' /> : undefined} onClick={onPush}>
          {isPushing ? '正在推送...' : '推送到设备'}
        </Button>
      )}
    </Card>
  );
};

export default SolutionPreview;
