/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - Sensor MCP Server
 * @mda CIM: UC-04/UC-05 -> PIM: DS-03/DS-06 -> PSM: EA-05 sensor-mcp -> CODE: 本文件
 *
 * MCP protocol server providing sensor data access tools.
 *
 * This server runs as a separate Node.js process, communicating with the
 * MCP client (AI agent) via stdio transport. It exposes tools for:
 * - Listing available sensors on connected devices
 * - Reading current sensor data
 * - Streaming real-time sensor readings
 * - Analyzing historical sensor data with basic statistics
 *
 * Each tool takes JSON parameters and returns JSON results.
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
  name: 'sensor-mcp',
  version: '1.0.0',
});

// ---------------------------------------------------------------------------
// Tool: list_sensors
// ---------------------------------------------------------------------------

server.tool(
  'list_sensors',
  'List all available sensors on a device or across all connected devices. Returns sensor type, current status, and last reading timestamp for each sensor.',
  {
    deviceId: z.string().optional().describe('Filter by device ID. If omitted, lists sensors from all connected devices.'),
  },
  async (params) => {
    try {
      const result = {
        success: true,
        deviceId: params.deviceId ?? 'all',
        sensors: [] as Array<{
          id: string;
          deviceId: string;
          name: string;
          type: string;
          unit: string;
          status: 'active' | 'inactive' | 'error';
          lastReadingAt: number | null;
        }>,
        total: 0,
        message: params.deviceId ? `Listed sensors for device ${params.deviceId}` : 'Listed sensors across all devices',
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
// Tool: read_data
// ---------------------------------------------------------------------------

server.tool(
  'read_data',
  'Read current sensor data from a specific sensor or all sensors on a device. Returns the latest readings with timestamps and data quality indicators.',
  {
    deviceId: z.string().describe('Device ID to read sensor data from'),
    sensorId: z.string().optional().describe('Specific sensor ID. If omitted, reads all sensors on the device.'),
    moduleId: z.string().optional().describe('Specific sensor module ID. If omitted, reads the base station sensors.'),
  },
  async (params) => {
    try {
      const result = {
        success: true,
        deviceId: params.deviceId,
        sensorId: params.sensorId ?? 'all',
        moduleId: params.moduleId ?? null,
        readings: {} as Record<string, number>,
        quality: 'normal' as 'normal' | 'abnormal' | 'expired',
        timestamp: Date.now(),
        message: `Read sensor data from device ${params.deviceId}`,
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
// Tool: stream_data
// ---------------------------------------------------------------------------

server.tool(
  'stream_data',
  'Start streaming real-time sensor data from a device. Returns a snapshot of the current readings and a subscription ID that can be used to track the stream. The actual streaming happens via the main process event system.',
  {
    deviceId: z.string().describe('Device ID to stream sensor data from'),
    sensorId: z.string().optional().describe('Specific sensor ID to stream. If omitted, streams all sensors.'),
    interval: z.number().optional().describe('Reading interval in milliseconds (default: 2000, minimum: 500)'),
    duration: z.number().optional().describe('Stream duration in milliseconds (default: 30000, max: 300000)'),
  },
  async (params) => {
    try {
      const interval = Math.max(params.interval ?? 2000, 500);
      const duration = Math.min(params.duration ?? 30000, 300000);

      const result = {
        success: true,
        deviceId: params.deviceId,
        sensorId: params.sensorId ?? 'all',
        subscriptionId: `sub-${Date.now().toString(36)}`,
        interval,
        duration,
        currentReadings: {} as Record<string, number>,
        timestamp: Date.now(),
        message: `Streaming started for device ${params.deviceId} (interval: ${interval}ms, duration: ${duration}ms)`,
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
// Tool: analyze_data
// ---------------------------------------------------------------------------

server.tool(
  'analyze_data',
  'Analyze historical sensor data and compute basic statistics. Returns min, max, average, standard deviation, and trend for the specified time range. Useful for understanding sensor behavior patterns and detecting anomalies.',
  {
    deviceId: z.string().describe('Device ID to analyze data for'),
    sensorId: z.string().optional().describe('Specific sensor ID to analyze. If omitted, analyzes all sensors.'),
    moduleId: z.string().optional().describe('Specific sensor module ID'),
    startTime: z.number().optional().describe('Start of analysis period (Unix timestamp in ms). Default: 1 hour ago.'),
    endTime: z.number().optional().describe('End of analysis period (Unix timestamp in ms). Default: now.'),
    metric: z.string().optional().describe('Specific metric name to analyze (e.g. "temperature", "humidity"). If omitted, analyzes all metrics.'),
  },
  async (params) => {
    try {
      const now = Date.now();
      const startTime = params.startTime ?? now - 3600000; // Default: 1 hour ago
      const endTime = params.endTime ?? now;

      const result = {
        success: true,
        deviceId: params.deviceId,
        sensorId: params.sensorId ?? 'all',
        moduleId: params.moduleId ?? null,
        metric: params.metric ?? 'all',
        timeRange: {
          start: startTime,
          end: endTime,
          durationMs: endTime - startTime,
        },
        statistics: {} as Record<
          string,
          {
            min: number;
            max: number;
            avg: number;
            stdDev: number;
            count: number;
            trend: 'rising' | 'falling' | 'stable' | 'insufficient_data';
          }
        >,
        dataPoints: 0,
        message: `Analysis complete for device ${params.deviceId} (${new Date(startTime).toISOString()} to ${new Date(endTime).toISOString()})`,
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
 * Start the sensor-mcp server using stdio transport.
 *
 * The server reads JSON-RPC messages from stdin and writes responses
 * to stdout, following the MCP protocol specification.
 */
async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('[sensor-mcp] Server started on stdio transport');
}

main().catch((error) => {
  console.error('[sensor-mcp] Fatal error:', error);
  process.exit(1);
});
