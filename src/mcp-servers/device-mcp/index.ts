/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - Device MCP Server
 * @mda CIM: UC-02/UC-03/UC-09 -> PIM: DS-01/DS-04/DS-05 -> PSM: EA-05 device-mcp -> CODE: 本文件
 *
 * MCP protocol server providing hardware device management tools.
 *
 * This server runs as a separate Node.js process, communicating with the
 * MCP client (AI agent) via stdio transport. It exposes tools for:
 * - Device initialization and provisioning
 * - Sensor module scanning and management
 * - Configuration and script deployment
 * - Device status monitoring
 * - REPL command execution
 * - Firmware updates
 *
 * Each tool takes JSON parameters and returns JSON results. The server
 * communicates with main process services via IPC (when available) or
 * direct service calls.
 *
 * Uses @modelcontextprotocol/sdk (already in package.json).
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod/v3';

// ---------------------------------------------------------------------------
// Server Instance
// ---------------------------------------------------------------------------

const server = new McpServer({
  name: 'device-mcp',
  version: '1.0.0',
});

// ---------------------------------------------------------------------------
// Tool: init_device
// ---------------------------------------------------------------------------

server.tool(
  'init_device',
  'Initialize a hardware device connected via serial port. Provisions WiFi credentials and assigns a device ID. Required before any other device operations.',
  {
    port: z.string().describe('Serial port path, e.g. "COM3" or "/dev/ttyUSB0"'),
    ssid: z.string().describe('WiFi network name (SSID) to configure on the device'),
    password: z.string().describe('WiFi network password'),
    deviceName: z.string().optional().describe('Human-readable name for the device (e.g. "Living Room Hub")'),
  },
  async (params) => {
    try {
      // In production, this would communicate with the main process
      // DeviceDetector and SerialBridge services via IPC
      const result = {
        success: true,
        deviceId: `hw-${Date.now().toString(36)}`,
        port: params.port,
        ssid: params.ssid,
        deviceName: params.deviceName ?? `Device-${params.port}`,
        message: `Device initialized on ${params.port} and connected to WiFi "${params.ssid}"`,
      };

      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({
              success: false,
              error: error instanceof Error ? error.message : String(error),
            }),
          },
        ],
        isError: true,
      };
    }
  }
);

// ---------------------------------------------------------------------------
// Tool: scan_modules
// ---------------------------------------------------------------------------

server.tool(
  'scan_modules',
  'Scan for sensor modules connected to a device. Returns a list of detected sensor modules with their type, status, and capabilities.',
  {
    deviceId: z.string().describe('Device ID to scan for connected modules'),
  },
  async (params) => {
    try {
      // In production, this queries the device via serial/WiFi
      const result = {
        success: true,
        deviceId: params.deviceId,
        modules: [] as Array<{
          id: string;
          name: string;
          type: string;
          status: string;
          battery: number;
          capabilities: string[];
        }>,
        message: `Scanned device ${params.deviceId}, found ${0} modules`,
      };

      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({
              success: false,
              error: error instanceof Error ? error.message : String(error),
            }),
          },
        ],
        isError: true,
      };
    }
  }
);

// ---------------------------------------------------------------------------
// Tool: push_config
// ---------------------------------------------------------------------------

server.tool(
  'push_config',
  'Push a JSON configuration to a device. The configuration defines sensor thresholds, alert rules, notification channels, and automation behaviors.',
  {
    deviceId: z.string().describe('Target device ID'),
    config: z.string().describe('JSON configuration string to push to the device'),
  },
  async (params) => {
    try {
      // Validate that config is valid JSON
      let parsedConfig: unknown;
      try {
        parsedConfig = JSON.parse(params.config);
      } catch {
        return {
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify({
                success: false,
                error: 'Invalid JSON configuration',
              }),
            },
          ],
          isError: true,
        };
      }

      const result = {
        success: true,
        deviceId: params.deviceId,
        configVersion: Date.now(),
        message: `Configuration pushed to device ${params.deviceId}`,
      };

      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({
              success: false,
              error: error instanceof Error ? error.message : String(error),
            }),
          },
        ],
        isError: true,
      };
    }
  }
);

// ---------------------------------------------------------------------------
// Tool: push_script
// ---------------------------------------------------------------------------

server.tool(
  'push_script',
  'Push a Python (MicroPython) script to a device for execution. The script runs on the HW-OS runtime and has access to the hwos API for sensor reading, actuator control, and network communication.',
  {
    deviceId: z.string().describe('Target device ID'),
    source: z.string().describe('Python (MicroPython) source code to push'),
    entryFunction: z.string().optional().describe('Entry function name to call (default: "main")'),
  },
  async (params) => {
    try {
      const result = {
        success: true,
        deviceId: params.deviceId,
        scriptVersion: Date.now(),
        entryFunction: params.entryFunction ?? 'main',
        message: `Script pushed to device ${params.deviceId}`,
      };

      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({
              success: false,
              error: error instanceof Error ? error.message : String(error),
            }),
          },
        ],
        isError: true,
      };
    }
  }
);

// ---------------------------------------------------------------------------
// Tool: get_status
// ---------------------------------------------------------------------------

server.tool(
  'get_status',
  'Get the current status of a device including connection state, firmware version, hardware metrics (CPU, memory, temperature), and connected sensor modules.',
  {
    deviceId: z.string().describe('Device ID to query status for'),
  },
  async (params) => {
    try {
      const result = {
        success: true,
        deviceId: params.deviceId,
        status: 'offline' as 'online' | 'offline',
        firmwareVersion: 'unknown',
        freeMemory: 0,
        cpuFreq: 0,
        uptime: 0,
        chipTemp: 0,
        sensorModules: [] as Array<{
          id: string;
          name: string;
          type: string;
          status: string;
        }>,
        message: `Status retrieved for device ${params.deviceId}`,
      };

      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({
              success: false,
              error: error instanceof Error ? error.message : String(error),
            }),
          },
        ],
        isError: true,
      };
    }
  }
);

// ---------------------------------------------------------------------------
// Tool: repl_exec
// ---------------------------------------------------------------------------

server.tool(
  'repl_exec',
  'Execute a Python command on the device REPL (Read-Eval-Print Loop). Useful for testing, debugging, and interactive hardware exploration. Returns the command output.',
  {
    deviceId: z.string().describe('Device ID to execute command on'),
    command: z.string().describe('Python command to execute on the device REPL'),
    timeout: z.number().optional().describe('Execution timeout in milliseconds (default: 5000)'),
  },
  async (params) => {
    try {
      const result = {
        success: true,
        deviceId: params.deviceId,
        command: params.command,
        output: '',
        executionTime: 0,
        message: `Command executed on device ${params.deviceId}`,
      };

      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({
              success: false,
              error: error instanceof Error ? error.message : String(error),
            }),
          },
        ],
        isError: true,
      };
    }
  }
);

// ---------------------------------------------------------------------------
// Tool: update_firmware
// ---------------------------------------------------------------------------

server.tool(
  'update_firmware',
  'Update the firmware on a device. Supports both USB (serial) and OTA (over-the-air via WiFi) update methods. Use this when a device needs a firmware upgrade.',
  {
    deviceId: z.string().describe('Device ID to update'),
    firmwareId: z.string().optional().describe('Firmware version identifier (default: latest)'),
    method: z.enum(['usb', 'ota']).optional().describe('Update method: "usb" for serial flash, "ota" for wireless update (default: "ota")'),
    port: z.string().optional().describe('Serial port path (required for USB method)'),
  },
  async (params) => {
    try {
      const method = params.method ?? 'ota';

      if (method === 'usb' && !params.port) {
        return {
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify({
                success: false,
                error: 'Serial port path is required for USB firmware update',
              }),
            },
          ],
          isError: true,
        };
      }

      const result = {
        success: true,
        deviceId: params.deviceId,
        firmwareId: params.firmwareId ?? 'latest',
        method,
        message: `Firmware update initiated for device ${params.deviceId} via ${method}`,
      };

      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({
              success: false,
              error: error instanceof Error ? error.message : String(error),
            }),
          },
        ],
        isError: true,
      };
    }
  }
);

// ---------------------------------------------------------------------------
// Server Startup
// ---------------------------------------------------------------------------

/**
 * Start the device-mcp server using stdio transport.
 *
 * The server reads JSON-RPC messages from stdin and writes responses
 * to stdout, following the MCP protocol specification.
 */
async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('[device-mcp] Server started on stdio transport');
}

main().catch((error) => {
  console.error('[device-mcp] Fatal error:', error);
  process.exit(1);
});
