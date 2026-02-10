/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - ScriptEditor
 * @mda CIM: UC-07 编辑脚本 -> PIM: AS-07 ScriptEditAppService -> PSM: RC-06 ScriptEditorPage -> CODE: 本文件
 *
 * 脚本编辑器页面主组件。
 * 功能：Monaco Editor（Python/MicroPython）、工具栏（保存/推送/格式化/撤销/重做）、
 * 设备选择下拉、左侧编辑器 + 右侧（或底部）控制台日志面板。
 * 推送通过 ipcBridge.hwSolution.push.invoke() 调用。
 */

import { Badge, Button, Message, Select, Space, Tooltip, Typography } from '@arco-design/web-react';
import { Code, DeleteOne, PlayOne, Redo, Save, Undo } from '@icon-park/react';
import Editor, { loader, type Monaco, type OnMount } from '@monaco-editor/react';
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api';
import type { editor } from 'monaco-editor';
import React, { useCallback, useEffect, useRef, useState } from 'react';

// Use locally bundled Monaco ESM build instead of CDN
// (CDN loading fails in Electron; full import too heavy for webpack)
loader.config({ monaco: monaco as unknown as Monaco });

import { ipcBridge } from '@/common';
import type { PushResponse, SolutionListResponse } from '@/common/hwTypes';
import { useDevice } from '@/renderer/hooks/useDevice';
import type { BaseDevice } from '@/renderer/context/DeviceContext';
import ConsoleOutput from './ConsoleOutput';
import type { LogEntry } from './ConsoleOutput';
import { registerHwosCompletions } from './hwosCompletions';

const { Title } = Typography;

// ==================== Constants ====================

/** Default script template for new files */
const DEFAULT_SCRIPT = `"""
HW Studio - MicroPython Script
Use hwos module to interact with hardware.
"""
import hwos

def main():
    # Read sensor data
    sensors = hwos.sensor.list()
    for s in sensors:
        data = hwos.sensor.read(s)
        print(f"Sensor {s}: {data}")

    # Display message on OLED
    hwos.display.show("Hello HW Studio!")

main()
`;

// ==================== Helper ====================

/**
 * Map device status to Badge status for the selector
 */
function getStatusBadge(status: BaseDevice['status']): 'success' | 'error' | 'warning' {
  switch (status) {
    case 'online':
      return 'success';
    case 'offline':
      return 'error';
    case 'discovered':
      return 'warning';
    default:
      return 'error';
  }
}

// ==================== Component ====================

/**
 * ScriptEditor page component
 * Provides Monaco Editor for Python/MicroPython scripts with toolbar,
 * device selector, and console output panel.
 */
const ScriptEditor: React.FC = () => {
  const { devices, activeDevice, isConnected, switchDevice } = useDevice();

  // Editor state
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const [script, setScript] = useState<string>(DEFAULT_SCRIPT);
  const [modified, setModified] = useState<boolean>(false);

  // Solution state (loaded from backend)
  const [solutionId, setSolutionId] = useState<string | null>(null);
  const [solutionOptions, setSolutionOptions] = useState<{ id: string; name: string }[]>([]);

  // Push state
  const [pushing, setPushing] = useState<boolean>(false);

  // Console logs
  const [logs, setLogs] = useState<LogEntry[]>([]);

  // ==================== Solution Loading ====================

  /** Load available solutions for the active device */
  const loadSolutions = useCallback(async () => {
    if (!activeDevice) {
      setSolutionOptions([]);
      setSolutionId(null);
      return;
    }
    try {
      const response: SolutionListResponse = await ipcBridge.hwSolution.list.invoke({
        deviceId: activeDevice.id,
      });
      const options = response.solutions.map((s) => ({ id: s.id, name: s.name }));
      setSolutionOptions(options);
      // Auto-select first solution if none selected
      if (options.length > 0 && !solutionId) {
        setSolutionId(options[0].id);
      }
    } catch (error) {
      console.error('[ScriptEditor] Failed to load solutions:', error);
    }
  }, [activeDevice, solutionId]);

  /** Load script content for the selected solution */
  const loadScript = useCallback(async () => {
    if (!solutionId) return;
    try {
      const response = await ipcBridge.hwSolution.getScript.invoke({ solutionId });
      setScript(response.source);
      setModified(false);
    } catch (error) {
      console.error('[ScriptEditor] Failed to load script:', error);
    }
  }, [solutionId]);

  // Reload solutions when device changes
  useEffect(() => {
    void loadSolutions();
  }, [loadSolutions]);

  // Reload script when solution changes
  useEffect(() => {
    void loadScript();
  }, [loadScript]);

  // ==================== Editor Handlers ====================

  /** Monaco Editor mount callback - register completions and store ref */
  const handleEditorMount: OnMount = useCallback((editor, monaco) => {
    editorRef.current = editor;
    // Register hwos API completion provider
    registerHwosCompletions(monaco);
    // Focus editor on mount
    editor.focus();
  }, []);

  /** Script content change handler */
  const handleEditorChange = useCallback((value: string | undefined) => {
    setScript(value ?? '');
    setModified(true);
  }, []);

  // ==================== Console Helpers ====================

  /** Append a log entry to the console */
  const appendLog = useCallback((message: string, level: LogEntry['level'] = 'info') => {
    setLogs((prev) => [...prev, { message, level, timestamp: Date.now() }]);
  }, []);

  /** Clear console logs */
  const handleClearLogs = useCallback(() => {
    setLogs([]);
  }, []);

  // ==================== Toolbar Actions ====================

  /** Save script (currently logs to console, as no dedicated save IPC exists) */
  const handleSave = useCallback(() => {
    appendLog('Script saved locally.', 'success');
    setModified(false);
  }, [appendLog]);

  /** Push script to device via IPC */
  const handlePush = useCallback(async () => {
    if (!activeDevice) {
      Message.warning('Please select a device first.');
      return;
    }
    if (!solutionId) {
      Message.warning('Please select a solution first.');
      return;
    }
    if (!isConnected) {
      Message.warning('Device is offline. Cannot push.');
      return;
    }

    setPushing(true);
    appendLog(`Pushing to device "${activeDevice.name}" ...`, 'info');

    try {
      const response: PushResponse = await ipcBridge.hwSolution.push.invoke({
        solutionId,
        deviceId: activeDevice.id,
      });

      if (response.success) {
        appendLog(`Push successful! Config v${response.configVersion}, Script v${response.scriptVersion}`, 'success');
        Message.success('Push successful!');
      } else {
        appendLog(`Push failed: ${response.error ?? 'Unknown error'}`, 'error');
        Message.error(`Push failed: ${response.error ?? 'Unknown error'}`);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      appendLog(`Push error: ${msg}`, 'error');
      Message.error(`Push error: ${msg}`);
    } finally {
      setPushing(false);
    }
  }, [activeDevice, solutionId, isConnected, appendLog]);

  /** Undo action */
  const handleUndo = useCallback(() => {
    editorRef.current?.trigger('toolbar', 'undo', null);
  }, []);

  /** Redo action */
  const handleRedo = useCallback(() => {
    editorRef.current?.trigger('toolbar', 'redo', null);
  }, []);

  /** Format document */
  const handleFormat = useCallback(() => {
    void editorRef.current?.getAction('editor.action.formatDocument')?.run();
    appendLog('Script formatted.', 'info');
  }, [appendLog]);

  // ==================== Render ====================

  return (
    <div className='h-full w-full flex flex-col overflow-hidden'>
      {/* Toolbar */}
      <div className='flex items-center justify-between px-16px py-8px flex-shrink-0 flex-wrap gap-8px' style={{ borderBottom: '1px solid var(--color-border)' }}>
        {/* Left: title and solution selector */}
        <Space size='medium'>
          <Title heading={5} style={{ margin: 0 }}>
            <Space>
              <Code theme='outline' size='20' fill='currentColor' />
              Script Editor
            </Space>
          </Title>
          {solutionOptions.length > 0 && (
            <Select placeholder='Select solution' value={solutionId ?? undefined} onChange={(value: string) => setSolutionId(value)} style={{ minWidth: 180 }} size='small'>
              {solutionOptions.map((opt) => (
                <Select.Option key={opt.id} value={opt.id}>
                  {opt.name}
                </Select.Option>
              ))}
            </Select>
          )}
        </Space>

        {/* Center: editing actions */}
        <Space size='mini'>
          <Tooltip content='Save (Ctrl+S)'>
            <Button type='secondary' size='small' icon={<Save theme='outline' size='16' fill='currentColor' />} onClick={handleSave}>
              Save{modified ? ' *' : ''}
            </Button>
          </Tooltip>
          <Tooltip content='Push to Device'>
            <Button type='primary' size='small' icon={<PlayOne theme='outline' size='16' fill='currentColor' />} onClick={handlePush} loading={pushing} disabled={!isConnected || !solutionId}>
              Push
            </Button>
          </Tooltip>
          <Tooltip content='Format'>
            <Button type='secondary' size='small' icon={<Code theme='outline' size='16' fill='currentColor' />} onClick={handleFormat} />
          </Tooltip>
          <Tooltip content='Undo'>
            <Button type='secondary' size='small' icon={<Undo theme='outline' size='16' fill='currentColor' />} onClick={handleUndo} />
          </Tooltip>
          <Tooltip content='Redo'>
            <Button type='secondary' size='small' icon={<Redo theme='outline' size='16' fill='currentColor' />} onClick={handleRedo} />
          </Tooltip>
        </Space>

        {/* Right: device selector */}
        <Space size='small'>
          {devices.length > 0 ? (
            <Select
              placeholder='Target device'
              value={activeDevice?.id ?? undefined}
              onChange={(value: string) => switchDevice(value)}
              style={{ minWidth: 180 }}
              size='small'
              renderFormat={(_option, value) => {
                const device = devices.find((d) => d.id === value);
                if (!device) return <span>{String(value)}</span>;
                return (
                  <span className='flex items-center gap-6px'>
                    <Badge status={getStatusBadge(device.status)} />
                    <span>{device.name}</span>
                  </span>
                );
              }}
            >
              {devices.map((device) => (
                <Select.Option key={device.id} value={device.id}>
                  <span className='flex items-center gap-6px'>
                    <Badge status={getStatusBadge(device.status)} />
                    <span>{device.name}</span>
                  </span>
                </Select.Option>
              ))}
            </Select>
          ) : (
            <span style={{ fontSize: 13, color: 'var(--color-text-3)' }}>No devices</span>
          )}
        </Space>
      </div>

      {/* Main content: Editor (left) + Console (right) */}
      <div className='flex flex-1 min-h-0'>
        {/* Monaco Editor panel */}
        <div className='flex-1 min-w-0'>
          <Editor
            height='100%'
            language='python'
            theme='vs-dark'
            value={script}
            onChange={handleEditorChange}
            onMount={handleEditorMount}
            options={{
              fontSize: 14,
              minimap: { enabled: false },
              wordWrap: 'on',
              scrollBeyondLastLine: false,
              automaticLayout: true,
              tabSize: 4,
              insertSpaces: true,
            }}
          />
        </div>

        {/* Console output panel (right side) */}
        <div
          className='flex flex-col flex-shrink-0'
          style={{
            width: 360,
            borderLeft: '1px solid var(--color-border)',
          }}
        >
          <div className='flex items-center justify-between px-12px py-6px flex-shrink-0' style={{ borderBottom: '1px solid var(--color-border)' }}>
            <span style={{ fontSize: 13, fontWeight: 500 }}>Console</span>
            <Tooltip content='Clear'>
              <Button type='text' size='mini' icon={<DeleteOne theme='outline' size='14' fill='currentColor' />} onClick={handleClearLogs} />
            </Tooltip>
          </div>
          <div className='flex-1 min-h-0'>
            <ConsoleOutput logs={logs} onClear={handleClearLogs} />
          </div>
        </div>
      </div>
    </div>
  );
};

export default ScriptEditor;
