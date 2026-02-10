/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - Hardware-Aware Agent Manager
 * @mda CIM: UC-03 -> PIM: AS-03 SolutionAppService -> PSM: EA-03 HwAgentManager -> CODE: 本文件
 *
 * Extends AcpAgentManager with hardware-specific behaviors:
 *
 * 1. Hardware Context Injection:
 *    On conversation start, injects the current device state, sensor data,
 *    and smart home device info into the system prompt, so the AI agent
 *    knows the user's hardware setup.
 *
 * 2. MCP Auto-Configuration:
 *    Automatically registers the built-in device-mcp and sensor-mcp servers
 *    so the AI agent can directly call hardware tools without manual setup.
 *
 * 3. Permission Interception:
 *    Blocks destructive hardware operations (firmware flash, WiFi credential
 *    write, factory reset) unless the user explicitly confirms.
 *
 * 4. Device Event Forwarding:
 *    Converts hardware events (device discovered, online/offline, sensor
 *    data changes) into assistant messages in the conversation.
 *
 * Pattern: Follows AcpAgentManager from src/process/task/AcpAgentManager.ts
 */

import { ipcBridge } from '@/common';
import type { IResponseMessage } from '@/common/ipcBridge';
import type { DeviceEvent, SensorDataPush } from '@/common/hwTypes';
import { uuid } from '@/common/utils';
import type { AcpBackend, AcpPermissionOption } from '@/types/acpTypes';
import { AcpHwAdapter } from '@/agent/hw/acp-hw-adapter';
import type { HardwareContext } from '@/agent/hw/acp-hw-adapter';
import AcpAgentManager from './AcpAgentManager';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const LOG_PREFIX = '[HwAgentManager]';

/**
 * Destructive hardware operations that require user confirmation.
 *
 * When the AI agent attempts to call one of these MCP tools, the
 * operation is intercepted and the user is shown a confirmation dialog.
 */
const DESTRUCTIVE_OPERATIONS = new Set([
  'update_firmware',
  'init_device', // Writes WiFi credentials to device
  'push_script', // Deploys code to device
  'push_config', // Deploys configuration to device
  'repl_exec', // Arbitrary code execution on device
]);

/**
 * Built-in MCP server configurations for auto-registration.
 *
 * These are the device-mcp and sensor-mcp servers managed by McpEmbedded.
 */
const HW_MCP_SERVERS = [
  {
    name: 'device-mcp',
    description: 'Hardware device management tools (init, scan, push, status, repl, firmware)',
  },
  {
    name: 'sensor-mcp',
    description: 'Sensor data access tools (list, read, stream, analyze)',
  },
];

// ---------------------------------------------------------------------------
// HwAgentManager Data Interface
// ---------------------------------------------------------------------------

interface HwAgentManagerData {
  workspace?: string;
  backend: AcpBackend;
  cliPath?: string;
  customWorkspace?: boolean;
  conversation_id: string;
  customAgentId?: string;
  presetContext?: string;
  enabledSkills?: string[];
  /** Initial hardware context to inject */
  hardwareContext?: HardwareContext;
}

// ---------------------------------------------------------------------------
// HwAgentManager
// ---------------------------------------------------------------------------

/**
 * Hardware-aware agent manager.
 *
 * Extends AcpAgentManager to add hardware context injection, MCP
 * auto-configuration, permission interception for destructive operations,
 * and device event forwarding.
 *
 * Usage:
 * 1. Create with conversation data (same as AcpAgentManager)
 * 2. Optionally set initial hardware context
 * 3. Call sendMessage() to start a conversation
 * 4. Forward device events via onDeviceEvent()
 * 5. Forward sensor data via onSensorData()
 */
class HwAgentManager extends AcpAgentManager {
  /** Hardware adapter for context formatting */
  private hwAdapter: AcpHwAdapter;

  /** Whether the hardware context has been injected into the first message */
  private hwContextInjected = false;

  /** Device event listener cleanup functions */
  private eventCleanups: Array<() => void> = [];

  /** HW-specific options */
  private hwOptions: HwAgentManagerData;

  constructor(data: HwAgentManagerData) {
    // Build the preset context: combine any existing preset context with
    // hardware-specific system prompt instructions
    const hwSystemPrompt = buildHwSystemPrompt();
    const combinedPresetContext = data.presetContext ? `${data.presetContext}\n\n${hwSystemPrompt}` : hwSystemPrompt;

    super({
      ...data,
      presetContext: combinedPresetContext,
    });

    this.hwOptions = data;
    this.hwAdapter = new AcpHwAdapter(data.conversation_id);

    // Inject initial hardware context if provided
    if (data.hardwareContext) {
      this.hwAdapter.injectHardwareContext(data.hardwareContext);
    }

    // Set up device event forwarding
    this.setupEventForwarding();
  }

  // -------------------------------------------------------------------------
  // Message Handling Override
  // -------------------------------------------------------------------------

  /**
   * Send a message to the AI agent, injecting hardware context on first message.
   *
   * On the first message in a conversation, the hardware summary is
   * prepended to the user's message to give the AI full awareness of
   * the user's hardware setup.
   */
  async sendMessage(data: { content: string; files?: string[]; msg_id?: string }): Promise<{ success: boolean; msg?: string; message?: string }> {
    // Inject hardware context into the first message
    if (!this.hwContextInjected) {
      const hwSummary = this.hwAdapter.getHardwareSummary();
      if (hwSummary) {
        data = {
          ...data,
          content: `${data.content}\n\n<hardware_context>\n${hwSummary}\n</hardware_context>`,
        };
      }
      this.hwContextInjected = true;
    }

    return super.sendMessage(data);
  }

  // -------------------------------------------------------------------------
  // Hardware Event Forwarding
  // -------------------------------------------------------------------------

  /**
   * Handle an incoming device event.
   *
   * Converts the hardware event to a formatted text message and emits
   * it to the conversation as an assistant/system message, so the AI
   * stays aware of hardware state changes.
   *
   * @param event - Device event from the hardware layer
   */
  onDeviceEvent(event: DeviceEvent): void {
    const eventText = this.hwAdapter.handleDeviceEvent(event);
    this.emitHwEventMessage(eventText);
  }

  /**
   * Handle incoming sensor data.
   *
   * Converts the sensor reading to a formatted text message and emits
   * it to the conversation.
   *
   * @param data - Sensor data push event
   */
  onSensorData(data: SensorDataPush): void {
    const sensorText = this.hwAdapter.handleSensorData(data);
    this.emitHwEventMessage(sensorText);
  }

  /**
   * Update the hardware context (e.g. when device state changes).
   *
   * @param context - Updated hardware context
   */
  updateHardwareContext(context: HardwareContext): void {
    this.hwAdapter.injectHardwareContext(context);
  }

  // -------------------------------------------------------------------------
  // MCP Auto-Configuration
  // -------------------------------------------------------------------------

  /**
   * Get the list of MCP servers that should be automatically registered
   * for hardware-aware conversations.
   *
   * @returns Array of MCP server info objects
   */
  static getHwMcpServers(): Array<{ name: string; description: string }> {
    return HW_MCP_SERVERS;
  }

  // -------------------------------------------------------------------------
  // Permission Interception
  // -------------------------------------------------------------------------

  /**
   * Check if a tool call requires user confirmation.
   *
   * Destructive hardware operations (firmware flash, WiFi credential
   * write, etc.) are intercepted and require explicit user approval.
   *
   * @param toolName - MCP tool name
   * @returns true if the operation requires confirmation
   */
  static isDestructiveOperation(toolName: string): boolean {
    return DESTRUCTIVE_OPERATIONS.has(toolName);
  }

  // -------------------------------------------------------------------------
  // Cleanup
  // -------------------------------------------------------------------------

  /**
   * Override stop to clean up hardware event subscriptions.
   */
  async stop(): Promise<void> {
    // Clean up event forwarding
    for (const cleanup of this.eventCleanups) {
      try {
        cleanup();
      } catch (error) {
        console.error(`${LOG_PREFIX} Error cleaning up event listener:`, error);
      }
    }
    this.eventCleanups = [];

    return super.stop();
  }

  // -------------------------------------------------------------------------
  // Internal: Event Setup
  // -------------------------------------------------------------------------

  /**
   * Set up forwarding of device events and sensor data into the conversation.
   *
   * Subscribes to the IPC event emitters for device events and sensor data,
   * and converts them into conversation messages.
   */
  private setupEventForwarding(): void {
    // Forward device events from the IPC bridge
    try {
      const deviceEventHandler = (event: DeviceEvent) => {
        this.onDeviceEvent(event);
      };

      // Register with IPC event emitter
      // The ipcBridge.hwDevice.event is a buildEmitter, which supports .on()
      const unsubDevice = ipcBridge.hwDevice.event.on(deviceEventHandler);
      if (typeof unsubDevice === 'function') {
        this.eventCleanups.push(unsubDevice);
      }
    } catch (error) {
      // IPC emitter may not be available in all contexts
      console.warn(`${LOG_PREFIX} Could not subscribe to device events:`, error);
    }

    // Forward sensor data events from the IPC bridge
    try {
      const sensorDataHandler = (data: SensorDataPush) => {
        this.onSensorData(data);
      };

      const unsubSensor = ipcBridge.hwSensor.data.on(sensorDataHandler);
      if (typeof unsubSensor === 'function') {
        this.eventCleanups.push(unsubSensor);
      }
    } catch (error) {
      console.warn(`${LOG_PREFIX} Could not subscribe to sensor data:`, error);
    }
  }

  /**
   * Emit a hardware event as a system message in the conversation.
   *
   * @param text - Formatted event text
   */
  private emitHwEventMessage(text: string): void {
    const message: IResponseMessage = {
      type: 'content',
      conversation_id: this.hwOptions.conversation_id,
      msg_id: uuid(),
      data: text,
    };

    ipcBridge.acpConversation.responseStream.emit(message);
  }
}

// ---------------------------------------------------------------------------
// Internal: System Prompt Builder
// ---------------------------------------------------------------------------

/**
 * Build the hardware-specific system prompt instructions.
 *
 * This text tells the AI agent about the available MCP tools and
 * how to interact with hardware devices.
 */
function buildHwSystemPrompt(): string {
  return [
    'You are a hardware-aware AI assistant for HW Studio.',
    'You have access to the following MCP tool servers:',
    '',
    '1. **device-mcp** - Hardware device management:',
    '   - init_device: Initialize and provision a new device',
    '   - scan_modules: Scan for connected sensor modules',
    '   - push_config: Push JSON configuration to a device',
    '   - push_script: Deploy Python scripts to a device',
    '   - get_status: Get device status and metrics',
    '   - repl_exec: Execute commands on the device REPL',
    '   - update_firmware: Update device firmware',
    '',
    '2. **sensor-mcp** - Sensor data access:',
    '   - list_sensors: List available sensors',
    '   - read_data: Read current sensor values',
    '   - stream_data: Start real-time sensor streaming',
    '   - analyze_data: Analyze historical sensor data',
    '',
    'When the user describes a hardware project or automation need,',
    'use these tools to help them build and deploy solutions.',
    'Always check device status before performing operations.',
    'Destructive operations (firmware flash, script push) require user confirmation.',
  ].join('\n');
}

export default HwAgentManager;
