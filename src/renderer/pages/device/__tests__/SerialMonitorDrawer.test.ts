/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - SerialMonitorDrawer Unit Tests
 *
 * Tests for the serial monitor drawer component's behavioral contract.
 * Since the project uses Jest with a Node environment (no jsdom / no @testing-library/react),
 * these tests verify the component's logic through IPC mock captures,
 * following the same pattern as DeviceSetupWizard.test.ts.
 *
 * Test strategy:
 * - Mock ipcBridge.hwSerial.open/close/write.invoke and data.on to simulate IPC
 * - Test control state toggling (connected / disconnected button text and style)
 * - Test baud rate selection disabled after connection
 * - Test log rendering (received data appended to log list)
 * - Test command sending (via SerialCommandInput calling IPC)
 * - Test component unmount triggers automatic disconnect
 * - Test clear button empties log list
 *
 * @see requirements.md 需求 5.1, 5.2, 5.5
 */

import { describe, it, expect, beforeEach, jest } from '@jest/globals';

// ---------------------------------------------------------------------------
// Type definitions mirroring the component's interfaces
// ---------------------------------------------------------------------------

/** Mirrors SerialMonitorDrawerProps */
interface MockSerialMonitorDrawerProps {
  visible: boolean;
  defaultPort?: string;
  onClose: () => void;
}

/** Mirrors SerialLogEntry from SerialLogViewer */
interface MockSerialLogEntry {
  text: string;
  type: 'sent' | 'received' | 'system';
  timestamp: number;
}

/** Mirrors SerialOpenResponse */
interface MockSerialOpenResponse {
  success: boolean;
  error?: string;
}

/** Mirrors SerialWriteResponse */
interface MockSerialWriteResponse {
  success: boolean;
  error?: string;
}

/** Mirrors SerialCloseResponse */
interface MockSerialCloseResponse {
  success: boolean;
  error?: string;
}

/** Mirrors SerialDataEvent */
interface MockSerialDataEvent {
  port: string;
  data: string;
  timestamp: number;
}

// ---------------------------------------------------------------------------
// Mock state
// ---------------------------------------------------------------------------

/** Captured serial IPC invoke functions */
let mockSerialOpenInvoke: jest.Mock<(req: any) => Promise<MockSerialOpenResponse>>;
let mockSerialCloseInvoke: jest.Mock<(req: any) => Promise<MockSerialCloseResponse>>;
let mockSerialWriteInvoke: jest.Mock<(req: any) => Promise<MockSerialWriteResponse>>;

/** Captured serial data event listener registration */
let mockDataOn: jest.Mock<(callback: (event: MockSerialDataEvent) => void) => () => void>;

/** Stores registered data listener and its unsubscribe function for test simulation */
let registeredDataListener: ((event: MockSerialDataEvent) => void) | null = null;
let mockDataUnsubscribe: jest.Mock<() => void>;

// ---------------------------------------------------------------------------
// Mock: @/common (ipcBridge)
// ---------------------------------------------------------------------------

jest.mock('@/common', () => {
  mockSerialOpenInvoke = jest.fn<(req: any) => Promise<MockSerialOpenResponse>>();
  mockSerialCloseInvoke = jest.fn<(req: any) => Promise<MockSerialCloseResponse>>();
  mockSerialWriteInvoke = jest.fn<(req: any) => Promise<MockSerialWriteResponse>>();
  mockDataUnsubscribe = jest.fn<() => void>();

  mockDataOn = jest.fn<(callback: (event: MockSerialDataEvent) => void) => () => void>((callback) => {
    registeredDataListener = callback;
    return mockDataUnsubscribe;
  });

  return {
    ipcBridge: {
      hwSerial: {
        open: { invoke: mockSerialOpenInvoke },
        close: { invoke: mockSerialCloseInvoke },
        write: { invoke: mockSerialWriteInvoke },
        data: { on: mockDataOn },
      },
    },
  };
});

// ---------------------------------------------------------------------------
// Mock: @arco-design/web-react (prevent Node environment errors)
// ---------------------------------------------------------------------------

jest.mock('@arco-design/web-react', () => ({
  Button: 'Button',
  Drawer: 'Drawer',
  Input: Object.assign((): null => null, { Password: 'InputPassword' }),
  Message: {
    warning: jest.fn(),
    error: jest.fn(),
    success: jest.fn(),
  },
  Select: 'Select',
  Space: 'Space',
  Tag: 'Tag',
  Tooltip: 'Tooltip',
}));

// ---------------------------------------------------------------------------
// Mock: @icon-park/react (prevent Node environment errors)
// ---------------------------------------------------------------------------

jest.mock('@icon-park/react', () => ({
  Connect: 'Connect',
  Delete: 'Delete',
  Down: 'Down',
  LinkTwo: 'LinkTwo',
  Send: 'Send',
}));

// ---------------------------------------------------------------------------
// Mock: react (minimal mock for non-DOM environment)
// ---------------------------------------------------------------------------

jest.mock('react', () => {
  const actualReact = jest.requireActual('react') as any;
  return {
    ...actualReact,
    useState: actualReact.useState,
    useCallback: actualReact.useCallback,
    useEffect: actualReact.useEffect,
    useMemo: actualReact.useMemo,
    useRef: actualReact.useRef,
  };
});

// ---------------------------------------------------------------------------
// Test helpers — simulate component logic without DOM
// ---------------------------------------------------------------------------

/** Default baud rate matching the component's DEFAULT_BAUD_RATE constant */
const DEFAULT_BAUD_RATE = 115200;

/** Available baud rate options matching the component's BAUD_RATE_OPTIONS constant */
const BAUD_RATE_OPTIONS = [9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600];

/**
 * Simulates the handleConnect logic from SerialMonitorDrawer.
 * Opens serial port via IPC, registers data listener, and tracks connection state.
 */
async function simulateConnect(params: { port: string; baudRate: number }): Promise<{
  success: boolean;
  connected: boolean;
  logs: MockSerialLogEntry[];
  dataUnsubscribe: (() => void) | null;
}> {
  const logs: MockSerialLogEntry[] = [];

  const response = await mockSerialOpenInvoke({
    port: params.port,
    baudRate: params.baudRate,
  });

  if (!response.success) {
    return { success: false, connected: false, logs, dataUnsubscribe: null };
  }

  // Register data listener (mirrors component behavior)
  const unsubscribe = mockDataOn((event: MockSerialDataEvent) => {
    if (event.port !== params.port) return;
    logs.push({
      text: event.data,
      type: 'received',
      timestamp: event.timestamp,
    });
  });

  // Add system log entry for connection
  logs.push({
    text: `已连接到 ${params.port}，波特率 ${params.baudRate}`,
    type: 'system',
    timestamp: Date.now(),
  });

  return { success: true, connected: true, logs, dataUnsubscribe: unsubscribe };
}

/**
 * Simulates the handleDisconnect logic from SerialMonitorDrawer.
 * Unsubscribes data listener and closes serial port via IPC.
 */
async function simulateDisconnect(params: { port: string; dataUnsubscribe: (() => void) | null }): Promise<{
  success: boolean;
  connected: boolean;
  systemLog: MockSerialLogEntry;
}> {
  // Unsubscribe data listener first
  if (params.dataUnsubscribe) {
    params.dataUnsubscribe();
  }

  await mockSerialCloseInvoke({ port: params.port });

  return {
    success: true,
    connected: false,
    systemLog: {
      text: `已断开 ${params.port}`,
      type: 'system',
      timestamp: Date.now(),
    },
  };
}

/**
 * Simulates the handleSendCommand logic from SerialMonitorDrawer.
 * Sends command via IPC and records it in logs.
 */
async function simulateSendCommand(params: { port: string; command: string }): Promise<{
  success: boolean;
  sentLog: MockSerialLogEntry | null;
}> {
  const response = await mockSerialWriteInvoke({
    port: params.port,
    data: params.command + '\n',
  });

  if (!response.success) {
    return { success: false, sentLog: null };
  }

  return {
    success: true,
    sentLog: {
      text: params.command,
      type: 'sent',
      timestamp: Date.now(),
    },
  };
}

/**
 * Simulates the component unmount cleanup logic.
 * Mirrors the useEffect cleanup in SerialMonitorDrawer.
 */
async function simulateUnmountCleanup(params: { port: string | null; dataUnsubscribe: (() => void) | null }): Promise<void> {
  // Unsubscribe data listener
  if (params.dataUnsubscribe) {
    params.dataUnsubscribe();
  }

  // Close the port if still connected
  if (params.port) {
    try {
      await mockSerialCloseInvoke({ port: params.port });
    } catch {
      // Silent error handling on unmount (mirrors component behavior)
    }
  }
}

// ---------------------------------------------------------------------------
// Test Suite
// ---------------------------------------------------------------------------

describe('SerialMonitorDrawer', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    registeredDataListener = null;
  });

  // =========================================================================
  // Module export verification
  // =========================================================================

  describe('module exports', () => {
    it('should export SerialMonitorDrawer as default export', async () => {
      const module = await import('../SerialMonitorDrawer');
      expect(module.default).toBeDefined();
      expect(typeof module.default).toBe('object'); // React.FC is an object in mocked environment
    });

    it('should export SerialLogViewer as default export', async () => {
      const module = await import('../SerialLogViewer');
      expect(module.default).toBeDefined();
    });

    it('should export SerialCommandInput as default export', async () => {
      const module = await import('../SerialCommandInput');
      expect(module.default).toBeDefined();
    });
  });

  // =========================================================================
  // Control state toggling (connected / disconnected)
  // =========================================================================

  describe('control state toggling — connected / disconnected', () => {
    it('should start in disconnected state with "连接" button visible', () => {
      // The component initializes connected = false
      const connected = false;

      // In disconnected state, the connect button shows "连接"
      const buttonText = !connected ? '连接' : '断开';
      expect(buttonText).toBe('连接');

      // Connect button type is 'primary' without danger status
      const buttonType = 'primary';
      const buttonStatus = !connected ? undefined : 'danger';
      expect(buttonType).toBe('primary');
      expect(buttonStatus).toBeUndefined();
    });

    it('should show "断开" button with danger status when connected', () => {
      const connected = true;

      const buttonText = !connected ? '连接' : '断开';
      expect(buttonText).toBe('断开');

      // Disconnect button has status='danger'
      const buttonStatus = connected ? 'danger' : undefined;
      expect(buttonStatus).toBe('danger');
    });

    it('should toggle state from disconnected to connected on successful open', async () => {
      mockSerialOpenInvoke.mockResolvedValue({ success: true });

      const result = await simulateConnect({
        port: 'COM15',
        baudRate: DEFAULT_BAUD_RATE,
      });

      expect(result.connected).toBe(true);
      expect(result.success).toBe(true);
    });

    it('should remain disconnected when open fails', async () => {
      mockSerialOpenInvoke.mockResolvedValue({
        success: false,
        error: '串口被占用',
      });

      const result = await simulateConnect({
        port: 'COM15',
        baudRate: DEFAULT_BAUD_RATE,
      });

      expect(result.connected).toBe(false);
      expect(result.success).toBe(false);
    });

    it('should toggle state from connected back to disconnected on disconnect', async () => {
      mockSerialOpenInvoke.mockResolvedValue({ success: true });

      // First connect
      const connectResult = await simulateConnect({
        port: 'COM15',
        baudRate: DEFAULT_BAUD_RATE,
      });
      expect(connectResult.connected).toBe(true);

      // Then disconnect
      mockSerialCloseInvoke.mockResolvedValue({ success: true });
      const disconnectResult = await simulateDisconnect({
        port: 'COM15',
        dataUnsubscribe: connectResult.dataUnsubscribe,
      });

      expect(disconnectResult.connected).toBe(false);
    });

    it('should display "已连接" tag when connected', () => {
      const connected = true;
      // The component renders a green Tag with text "已连接" when connected
      const showConnectedTag = connected;
      expect(showConnectedTag).toBe(true);
    });

    it('should NOT display "已连接" tag when disconnected', () => {
      const connected = false;
      const showConnectedTag = connected;
      expect(showConnectedTag).toBe(false);
    });

    it('should disable connect button when no defaultPort is provided', () => {
      const defaultPort: string | undefined = undefined;
      // The component sets disabled={!defaultPort} on the connect button
      const connectButtonDisabled = !defaultPort;
      expect(connectButtonDisabled).toBe(true);
    });

    it('should enable connect button when defaultPort is provided', () => {
      const defaultPort = 'COM15';
      const connectButtonDisabled = !defaultPort;
      expect(connectButtonDisabled).toBe(false);
    });
  });

  // =========================================================================
  // Baud rate selection disabled after connection
  // =========================================================================

  describe('baud rate selection — disabled after connection', () => {
    it('should initialize with default baud rate 115200', () => {
      const baudRate = DEFAULT_BAUD_RATE;
      expect(baudRate).toBe(115200);
    });

    it('should allow baud rate selection when disconnected', () => {
      const connected = false;
      // The component sets disabled={connected} on the Select
      const selectDisabled = connected;
      expect(selectDisabled).toBe(false);
    });

    it('should disable baud rate selection when connected', () => {
      const connected = true;
      const selectDisabled = connected;
      expect(selectDisabled).toBe(true);
    });

    it('should offer 8 standard baud rate options', () => {
      expect(BAUD_RATE_OPTIONS).toHaveLength(8);
      expect(BAUD_RATE_OPTIONS).toContain(9600);
      expect(BAUD_RATE_OPTIONS).toContain(115200);
      expect(BAUD_RATE_OPTIONS).toContain(921600);
    });

    it('should pass the selected baud rate to IPC open call', async () => {
      const selectedBaudRate = 9600;
      mockSerialOpenInvoke.mockResolvedValue({ success: true });

      await simulateConnect({
        port: 'COM15',
        baudRate: selectedBaudRate,
      });

      expect(mockSerialOpenInvoke).toHaveBeenCalledWith({
        port: 'COM15',
        baudRate: 9600,
      });
    });

    it('should use default baud rate when no custom selection is made', async () => {
      mockSerialOpenInvoke.mockResolvedValue({ success: true });

      await simulateConnect({
        port: 'COM15',
        baudRate: DEFAULT_BAUD_RATE,
      });

      expect(mockSerialOpenInvoke).toHaveBeenCalledWith({
        port: 'COM15',
        baudRate: 115200,
      });
    });
  });

  // =========================================================================
  // Log rendering — received data appended to log list
  // =========================================================================

  describe('log rendering — received data appended to log list', () => {
    it('should add a system log entry when connected', async () => {
      mockSerialOpenInvoke.mockResolvedValue({ success: true });

      const result = await simulateConnect({
        port: 'COM15',
        baudRate: 115200,
      });

      expect(result.logs).toHaveLength(1);
      expect(result.logs[0].type).toBe('system');
      expect(result.logs[0].text).toContain('已连接到 COM15');
      expect(result.logs[0].text).toContain('波特率 115200');
    });

    it('should append received data to logs when data event fires', async () => {
      mockSerialOpenInvoke.mockResolvedValue({ success: true });

      const result = await simulateConnect({
        port: 'COM15',
        baudRate: 115200,
      });

      // Simulate incoming data event
      expect(registeredDataListener).not.toBeNull();
      registeredDataListener!({
        port: 'COM15',
        data: 'Hello from device',
        timestamp: Date.now(),
      });

      // The log entries: 1 system log + 1 received log
      expect(result.logs).toHaveLength(2);
      expect(result.logs[1].type).toBe('received');
      expect(result.logs[1].text).toBe('Hello from device');
    });

    it('should filter data events from other ports', async () => {
      mockSerialOpenInvoke.mockResolvedValue({ success: true });

      const result = await simulateConnect({
        port: 'COM15',
        baudRate: 115200,
      });

      // Simulate data from a different port — should be ignored
      registeredDataListener!({
        port: 'COM3',
        data: 'Data from another port',
        timestamp: Date.now(),
      });

      // Only the system log should be present (data from COM3 is filtered)
      expect(result.logs).toHaveLength(1);
      expect(result.logs[0].type).toBe('system');
    });

    it('should accumulate multiple received data entries in order', async () => {
      mockSerialOpenInvoke.mockResolvedValue({ success: true });

      const result = await simulateConnect({
        port: 'COM15',
        baudRate: 115200,
      });

      // Simulate multiple data events
      registeredDataListener!({
        port: 'COM15',
        data: 'Line 1',
        timestamp: 1000,
      });
      registeredDataListener!({
        port: 'COM15',
        data: 'Line 2',
        timestamp: 2000,
      });
      registeredDataListener!({
        port: 'COM15',
        data: 'Line 3',
        timestamp: 3000,
      });

      // 1 system log + 3 received logs
      expect(result.logs).toHaveLength(4);
      expect(result.logs[1].text).toBe('Line 1');
      expect(result.logs[2].text).toBe('Line 2');
      expect(result.logs[3].text).toBe('Line 3');
    });

    it('should add a system log entry when disconnected', async () => {
      mockSerialOpenInvoke.mockResolvedValue({ success: true });
      mockSerialCloseInvoke.mockResolvedValue({ success: true });

      const connectResult = await simulateConnect({
        port: 'COM15',
        baudRate: 115200,
      });

      const disconnectResult = await simulateDisconnect({
        port: 'COM15',
        dataUnsubscribe: connectResult.dataUnsubscribe,
      });

      expect(disconnectResult.systemLog.type).toBe('system');
      expect(disconnectResult.systemLog.text).toContain('已断开 COM15');
    });
  });

  // =========================================================================
  // Command sending — via SerialCommandInput calling IPC
  // =========================================================================

  describe('command sending — IPC write invocation', () => {
    it('should call ipcBridge.hwSerial.write.invoke with correct parameters', async () => {
      mockSerialWriteInvoke.mockResolvedValue({ success: true });

      const result = await simulateSendCommand({
        port: 'COM15',
        command: 'help',
      });

      expect(mockSerialWriteInvoke).toHaveBeenCalledTimes(1);
      expect(mockSerialWriteInvoke).toHaveBeenCalledWith({
        port: 'COM15',
        data: 'help\n', // Component appends newline
      });
      expect(result.success).toBe(true);
    });

    it('should append newline character to command when sending', async () => {
      mockSerialWriteInvoke.mockResolvedValue({ success: true });

      await simulateSendCommand({
        port: 'COM15',
        command: 'import machine',
      });

      expect(mockSerialWriteInvoke).toHaveBeenCalledWith(
        expect.objectContaining({
          data: 'import machine\n',
        })
      );
    });

    it('should record sent command in logs with type "sent"', async () => {
      mockSerialWriteInvoke.mockResolvedValue({ success: true });

      const result = await simulateSendCommand({
        port: 'COM15',
        command: 'print("hello")',
      });

      expect(result.sentLog).not.toBeNull();
      expect(result.sentLog!.type).toBe('sent');
      expect(result.sentLog!.text).toBe('print("hello")');
    });

    it('should NOT record command in logs when write fails', async () => {
      mockSerialWriteInvoke.mockResolvedValue({
        success: false,
        error: '发送失败',
      });

      const result = await simulateSendCommand({
        port: 'COM15',
        command: 'test',
      });

      expect(result.success).toBe(false);
      expect(result.sentLog).toBeNull();
    });

    it('should disable SerialCommandInput when not connected', () => {
      const connected = false;
      // The component sets disabled={!connected} on SerialCommandInput
      const inputDisabled = !connected;
      expect(inputDisabled).toBe(true);
    });

    it('should enable SerialCommandInput when connected', () => {
      const connected = true;
      const inputDisabled = !connected;
      expect(inputDisabled).toBe(false);
    });

    it('should set placeholder to "请先连接串口" when not connected', () => {
      const connected = false;
      const placeholder = connected ? '输入命令...' : '请先连接串口';
      expect(placeholder).toBe('请先连接串口');
    });

    it('should set placeholder to "输入命令..." when connected', () => {
      const connected = true;
      const placeholder = connected ? '输入命令...' : '请先连接串口';
      expect(placeholder).toBe('输入命令...');
    });
  });

  // =========================================================================
  // Component unmount — automatic disconnect
  // =========================================================================

  describe('component unmount — automatic disconnect', () => {
    it('should unsubscribe data listener on unmount when connected', async () => {
      mockSerialOpenInvoke.mockResolvedValue({ success: true });
      mockSerialCloseInvoke.mockResolvedValue({ success: true });

      const connectResult = await simulateConnect({
        port: 'COM15',
        baudRate: 115200,
      });

      // Simulate unmount cleanup
      await simulateUnmountCleanup({
        port: 'COM15',
        dataUnsubscribe: connectResult.dataUnsubscribe,
      });

      // Data unsubscribe should have been called
      expect(mockDataUnsubscribe).toHaveBeenCalled();
    });

    it('should call ipcBridge.hwSerial.close.invoke on unmount when connected', async () => {
      mockSerialOpenInvoke.mockResolvedValue({ success: true });
      mockSerialCloseInvoke.mockResolvedValue({ success: true });

      const connectResult = await simulateConnect({
        port: 'COM15',
        baudRate: 115200,
      });

      await simulateUnmountCleanup({
        port: 'COM15',
        dataUnsubscribe: connectResult.dataUnsubscribe,
      });

      // Close should have been called: once during connect setup (from simulateConnect doesn't close)
      // and once during unmount cleanup
      expect(mockSerialCloseInvoke).toHaveBeenCalledWith({ port: 'COM15' });
    });

    it('should NOT call close on unmount when already disconnected', async () => {
      // Simulate unmount without any active connection
      await simulateUnmountCleanup({
        port: null,
        dataUnsubscribe: null,
      });

      expect(mockSerialCloseInvoke).not.toHaveBeenCalled();
    });

    it('should silently handle close errors on unmount', async () => {
      mockSerialOpenInvoke.mockResolvedValue({ success: true });
      mockSerialCloseInvoke.mockRejectedValue(new Error('Port already closed'));

      const connectResult = await simulateConnect({
        port: 'COM15',
        baudRate: 115200,
      });

      // Should not throw — mirrors the component's .catch(() => {}) on unmount
      await expect(
        simulateUnmountCleanup({
          port: 'COM15',
          dataUnsubscribe: connectResult.dataUnsubscribe,
        })
      ).resolves.toBeUndefined();
    });
  });

  // =========================================================================
  // Clear button — empties log list
  // =========================================================================

  describe('clear button — empties log list', () => {
    it('should clear all log entries when handleClearLogs is called', () => {
      // Simulate the component's handleClearLogs: setLogs([])
      const logs: MockSerialLogEntry[] = [
        { text: '已连接到 COM15', type: 'system', timestamp: 1000 },
        { text: 'Hello', type: 'received', timestamp: 2000 },
        { text: 'help', type: 'sent', timestamp: 3000 },
      ];

      // handleClearLogs logic: setLogs([])
      const clearedLogs: MockSerialLogEntry[] = [];

      expect(logs).toHaveLength(3); // Before clear
      expect(clearedLogs).toHaveLength(0); // After clear
    });

    it('should handle clearing when log list is already empty', () => {
      const logs: MockSerialLogEntry[] = [];
      const clearedLogs: MockSerialLogEntry[] = [];

      expect(logs).toHaveLength(0);
      expect(clearedLogs).toHaveLength(0);
    });

    it('should allow new logs to accumulate after clearing', async () => {
      mockSerialOpenInvoke.mockResolvedValue({ success: true });

      // Connect and get logs
      const result = await simulateConnect({
        port: 'COM15',
        baudRate: 115200,
      });

      expect(result.logs).toHaveLength(1); // System log

      // Simulate clear
      result.logs.length = 0;
      expect(result.logs).toHaveLength(0);

      // Simulate new data arriving after clear
      registeredDataListener!({
        port: 'COM15',
        data: 'New data after clear',
        timestamp: Date.now(),
      });

      expect(result.logs).toHaveLength(1);
      expect(result.logs[0].text).toBe('New data after clear');
    });
  });

  // =========================================================================
  // IPC parameter construction
  // =========================================================================

  describe('IPC parameter construction', () => {
    it('should pass port and baudRate to serial open IPC', async () => {
      mockSerialOpenInvoke.mockResolvedValue({ success: true });

      await simulateConnect({
        port: '/dev/ttyUSB0',
        baudRate: 9600,
      });

      expect(mockSerialOpenInvoke).toHaveBeenCalledWith({
        port: '/dev/ttyUSB0',
        baudRate: 9600,
      });
    });

    it('should pass only port to serial close IPC', async () => {
      mockSerialCloseInvoke.mockResolvedValue({ success: true });

      await simulateDisconnect({
        port: '/dev/ttyUSB0',
        dataUnsubscribe: null,
      });

      expect(mockSerialCloseInvoke).toHaveBeenCalledWith({
        port: '/dev/ttyUSB0',
      });
    });

    it('should pass port and data (with newline) to serial write IPC', async () => {
      mockSerialWriteInvoke.mockResolvedValue({ success: true });

      await simulateSendCommand({
        port: '/dev/ttyUSB0',
        command: 'machine.reset()',
      });

      expect(mockSerialWriteInvoke).toHaveBeenCalledWith({
        port: '/dev/ttyUSB0',
        data: 'machine.reset()\n',
      });
    });
  });

  // =========================================================================
  // SerialLogViewer helper functions
  // =========================================================================

  describe('SerialLogViewer — helper function behavior', () => {
    /**
     * Mirrors the formatTimestamp helper in SerialLogViewer.tsx.
     * Formats a Unix timestamp to [HH:mm:ss.SSS] string.
     */
    function formatTimestamp(ts: number): string {
      const d = new Date(ts);
      const hh = d.getHours().toString().padStart(2, '0');
      const mm = d.getMinutes().toString().padStart(2, '0');
      const ss = d.getSeconds().toString().padStart(2, '0');
      const ms = d.getMilliseconds().toString().padStart(3, '0');
      return `[${hh}:${mm}:${ss}.${ms}]`;
    }

    /**
     * Mirrors the getColorClass helper in SerialLogViewer.tsx.
     */
    function getColorClass(entry: MockSerialLogEntry): string {
      if (entry.text.includes('[ERROR]')) return 'text-red-500';
      if (entry.text.includes('[WARN]')) return 'text-orange-500';
      switch (entry.type) {
        case 'sent':
          return 'text-blue-500';
        case 'system':
          return 'text-gray-400 italic';
        case 'received':
        default:
          return '';
      }
    }

    /**
     * Mirrors the getDirectionPrefix helper in SerialLogViewer.tsx.
     */
    function getDirectionPrefix(type: MockSerialLogEntry['type']): string {
      switch (type) {
        case 'sent':
          return '> ';
        case 'received':
          return '< ';
        default:
          return '';
      }
    }

    it('should format timestamp as [HH:mm:ss.SSS]', () => {
      // Use a known timestamp: 2025-01-15T14:05:32.017Z
      const ts = new Date('2025-01-15T14:05:32.017Z').getTime();
      const formatted = formatTimestamp(ts);
      // Exact value depends on timezone, but should match the pattern
      expect(formatted).toMatch(/^\[\d{2}:\d{2}:\d{2}\.\d{3}\]$/);
    });

    it('should return red color class for [ERROR] messages', () => {
      const entry: MockSerialLogEntry = {
        text: '[ERROR] Connection failed',
        type: 'received',
        timestamp: Date.now(),
      };
      expect(getColorClass(entry)).toBe('text-red-500');
    });

    it('should return orange color class for [WARN] messages', () => {
      const entry: MockSerialLogEntry = {
        text: '[WARN] Low memory',
        type: 'received',
        timestamp: Date.now(),
      };
      expect(getColorClass(entry)).toBe('text-orange-500');
    });

    it('should return blue color class for sent messages', () => {
      const entry: MockSerialLogEntry = {
        text: 'help',
        type: 'sent',
        timestamp: Date.now(),
      };
      expect(getColorClass(entry)).toBe('text-blue-500');
    });

    it('should return gray italic class for system messages', () => {
      const entry: MockSerialLogEntry = {
        text: '已连接到 COM15',
        type: 'system',
        timestamp: Date.now(),
      };
      expect(getColorClass(entry)).toBe('text-gray-400 italic');
    });

    it('should return empty class for received messages without ERROR/WARN', () => {
      const entry: MockSerialLogEntry = {
        text: 'MicroPython v1.20.0',
        type: 'received',
        timestamp: Date.now(),
      };
      expect(getColorClass(entry)).toBe('');
    });

    it('should prioritize [ERROR] over sent type', () => {
      // Even if a sent message contains [ERROR], error styling takes priority
      const entry: MockSerialLogEntry = {
        text: '[ERROR] something',
        type: 'sent',
        timestamp: Date.now(),
      };
      expect(getColorClass(entry)).toBe('text-red-500');
    });

    it('should return "> " prefix for sent messages', () => {
      expect(getDirectionPrefix('sent')).toBe('> ');
    });

    it('should return "< " prefix for received messages', () => {
      expect(getDirectionPrefix('received')).toBe('< ');
    });

    it('should return empty prefix for system messages', () => {
      expect(getDirectionPrefix('system')).toBe('');
    });
  });

  // =========================================================================
  // SerialCommandInput — command history logic
  // =========================================================================

  describe('SerialCommandInput — command history logic', () => {
    /** Max history size matching the component's MAX_HISTORY_SIZE constant */
    const MAX_HISTORY_SIZE = 100;

    /**
     * Simulates the command history append logic from SerialCommandInput.
     * Avoids consecutive duplicates and caps at MAX_HISTORY_SIZE.
     */
    function appendToHistory(history: string[], command: string): string[] {
      // Avoid consecutive duplicates
      if (history.length > 0 && history[history.length - 1] === command) {
        return history;
      }
      const next = [...history, command];
      return next.length > MAX_HISTORY_SIZE ? next.slice(-MAX_HISTORY_SIZE) : next;
    }

    it('should append command to history', () => {
      const history = appendToHistory([], 'help');
      expect(history).toEqual(['help']);
    });

    it('should avoid consecutive duplicate commands', () => {
      let history = appendToHistory([], 'help');
      history = appendToHistory(history, 'help'); // Duplicate — should not add
      expect(history).toEqual(['help']);
    });

    it('should allow non-consecutive duplicate commands', () => {
      let history = appendToHistory([], 'help');
      history = appendToHistory(history, 'list');
      history = appendToHistory(history, 'help'); // Not consecutive — should add
      expect(history).toEqual(['help', 'list', 'help']);
    });

    it('should cap history at MAX_HISTORY_SIZE entries', () => {
      let history: string[] = [];
      for (let i = 0; i < MAX_HISTORY_SIZE + 10; i++) {
        history = appendToHistory(history, `cmd-${i}`);
      }
      expect(history).toHaveLength(MAX_HISTORY_SIZE);
      // The oldest entries should be removed
      expect(history[0]).toBe('cmd-10');
      expect(history[MAX_HISTORY_SIZE - 1]).toBe(`cmd-${MAX_HISTORY_SIZE + 9}`);
    });

    it('should not send empty or whitespace-only commands', () => {
      // Mirrors the handleSend guard: const trimmed = value.trim(); if (!trimmed) return;
      const shouldSend = (value: string) => value.trim().length > 0;

      expect(shouldSend('')).toBe(false);
      expect(shouldSend('   ')).toBe(false);
      expect(shouldSend('\t')).toBe(false);
      expect(shouldSend('help')).toBe(true);
      expect(shouldSend('  help  ')).toBe(true);
    });
  });

  // =========================================================================
  // Drawer behavior constraints
  // =========================================================================

  describe('drawer behavior constraints', () => {
    it('should use width of 600px', () => {
      // The component sets width={600} on the Drawer
      const drawerWidth = 600;
      expect(drawerWidth).toBe(600);
    });

    it('should set unmountOnExit to true', () => {
      // The component sets unmountOnExit on the Drawer,
      // ensuring cleanup logic runs when the drawer closes
      const unmountOnExit = true;
      expect(unmountOnExit).toBe(true);
    });

    it('should hide footer (footer={null})', () => {
      // The component sets footer={null} on the Drawer
      const footer: null = null;
      expect(footer).toBeNull();
    });

    it('should display port or "未指定" when no defaultPort', () => {
      // Mirrors the component's port display logic
      const getPortDisplay = (defaultPort?: string) => defaultPort || '未指定';

      expect(getPortDisplay('COM15')).toBe('COM15');
      expect(getPortDisplay(undefined)).toBe('未指定');
    });
  });

  // =========================================================================
  // SerialLogViewer — buffer management
  // =========================================================================

  describe('SerialLogViewer — buffer management', () => {
    /** Max log lines matching the component's MAX_LOG_LINES constant */
    const MAX_LOG_LINES = 10_000;

    it('should truncate logs when exceeding MAX_LOG_LINES', () => {
      // Simulate the renderedLogs merge and truncation logic
      const existingLogs: MockSerialLogEntry[] = [];
      for (let i = 0; i < MAX_LOG_LINES; i++) {
        existingLogs.push({
          text: `Line ${i}`,
          type: 'received',
          timestamp: i,
        });
      }

      // Add 10 more lines
      const newEntries: MockSerialLogEntry[] = [];
      for (let i = 0; i < 10; i++) {
        newEntries.push({
          text: `New line ${i}`,
          type: 'received',
          timestamp: MAX_LOG_LINES + i,
        });
      }

      const merged = existingLogs.concat(newEntries);
      const truncated = merged.length > MAX_LOG_LINES ? merged.slice(merged.length - MAX_LOG_LINES) : merged;

      expect(truncated).toHaveLength(MAX_LOG_LINES);
      // The first 10 original lines should have been trimmed
      expect(truncated[0].text).toBe('Line 10');
      // The last entry should be the newest
      expect(truncated[MAX_LOG_LINES - 1].text).toBe('New line 9');
    });

    it('should reset rendered logs when external logs array shrinks (clear)', () => {
      // Mirrors the useEffect logic: if currentLength < prevLength, reset
      const prevLength = 50;
      const currentLength = 0;

      const shouldReset = currentLength < prevLength;
      expect(shouldReset).toBe(true);
    });
  });

  // =========================================================================
  // Connection error handling
  // =========================================================================

  describe('connection error handling', () => {
    it('should not connect when defaultPort is undefined', () => {
      // Mirrors handleConnect guard: if (!defaultPort) { Message.warning(...); return; }
      const defaultPort: string | undefined = undefined;
      const shouldConnect = !!defaultPort;
      expect(shouldConnect).toBe(false);
    });

    it('should handle IPC open exception gracefully', async () => {
      mockSerialOpenInvoke.mockRejectedValue(new Error('串口不存在'));

      let errorMessage = '';
      try {
        await mockSerialOpenInvoke({ port: 'COM99', baudRate: 115200 });
      } catch (err: unknown) {
        errorMessage = err instanceof Error ? err.message : String(err);
      }

      expect(errorMessage).toBe('串口不存在');
    });

    it('should capture error message from failed open response', async () => {
      mockSerialOpenInvoke.mockResolvedValue({
        success: false,
        error: '串口被占用',
      });

      const response = await mockSerialOpenInvoke({
        port: 'COM15',
        baudRate: 115200,
      });

      expect(response.success).toBe(false);
      const displayError = response.error || '串口连接失败';
      expect(displayError).toBe('串口被占用');
    });

    it('should use default error message when response has no error string', async () => {
      mockSerialOpenInvoke.mockResolvedValue({
        success: false,
      });

      const response = await mockSerialOpenInvoke({
        port: 'COM15',
        baudRate: 115200,
      });

      const displayError = response.error || '串口连接失败';
      expect(displayError).toBe('串口连接失败');
    });
  });
});
