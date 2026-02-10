/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - McpEmbedded Service
 * @mda CIM: UC-03 -> PIM: DS-04/DS-05 -> PSM: NS-05 McpEmbedded -> CODE: mcp-embedded.ts
 *
 * Embedded MCP Server manager for HW Studio.
 *
 * Manages the lifecycle of device-mcp and sensor-mcp servers, which run as
 * separate Node.js processes via child_process.fork(). Each server implements
 * the MCP protocol over stdio transport and exposes tools for hardware
 * device management and sensor data access.
 *
 * Key responsibilities:
 * - Start/stop/restart individual MCP servers
 * - Auto-restart on crash (max 3 retries per server)
 * - Track server status, PID, and uptime
 * - Register server configurations before startup
 *
 * Implements IService for ServiceRegistry lifecycle management.
 * Follows the pattern established by AionUi's process/services/mcpServices/.
 */

import type { ChildProcess } from 'child_process';
import { fork } from 'child_process';
import { existsSync } from 'fs';
import path from 'path';
import type { IService } from './types';

// ---------------------------------------------------------------------------
// Exported Interfaces
// ---------------------------------------------------------------------------

/**
 * Configuration for registering an MCP server.
 *
 * Each server is a Node.js script that communicates via stdio transport.
 */
export interface McpServerConfig {
  /** Unique server name (e.g. 'device-mcp', 'sensor-mcp') */
  name: string;
  /** Command to run (typically 'node' or the script path for fork) */
  command: string;
  /** Command arguments (typically the script path) */
  args: string[];
  /** Additional environment variables for the server process */
  env?: Record<string, string>;
  /** Transport type (currently only 'stdio' is supported) */
  transport: 'stdio';
}

/** Status of an MCP server */
export type McpServerStatus = 'running' | 'stopped' | 'error';

/**
 * Runtime information about an MCP server.
 */
export interface McpServerInfo {
  /** Server name */
  name: string;
  /** Current status */
  status: McpServerStatus;
  /** OS process ID (when running) */
  pid?: number;
  /** Uptime in milliseconds (when running) */
  uptime?: number;
  /** List of MCP tool names this server provides */
  tools: string[];
}

// ---------------------------------------------------------------------------
// Internal Types
// ---------------------------------------------------------------------------

/** Internal state for a managed MCP server process */
interface ServerState {
  /** Server configuration */
  config: McpServerConfig;
  /** The child process handle (null when stopped) */
  process: ChildProcess | null;
  /** Current status */
  status: McpServerStatus;
  /** Process start time (for uptime calculation) */
  startedAt: number | null;
  /** Number of consecutive crash restarts */
  restartCount: number;
  /** Known tool names for this server */
  tools: string[];
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const LOG_PREFIX = '[McpEmbedded]';

/** Maximum number of auto-restart attempts before giving up */
const MAX_RESTART_RETRIES = 3;

/** Delay between crash and restart attempt (ms) */
const RESTART_DELAY_MS = 2000;

/**
 * Known tool lists for built-in MCP servers.
 * Used to populate McpServerInfo.tools without needing to query the server.
 */
const KNOWN_SERVER_TOOLS: Record<string, string[]> = {
  'device-mcp': ['init_device', 'scan_modules', 'push_config', 'push_script', 'get_status', 'repl_exec', 'update_firmware'],
  'sensor-mcp': ['list_sensors', 'read_data', 'stream_data', 'analyze_data'],
};

// ---------------------------------------------------------------------------
// McpEmbedded Service
// ---------------------------------------------------------------------------

/**
 * Manages embedded MCP servers for HW Studio.
 *
 * Each MCP server runs as a forked Node.js child process communicating
 * over stdio. The service handles registration, lifecycle management,
 * and auto-restart on crash.
 *
 * Implements IService so that ServiceRegistry can manage its lifecycle.
 * Depends on 'database' (external, already initialized by AionUi).
 */
export class McpEmbedded implements IService {
  readonly name = 'mcp-embedded';
  readonly dependencies: readonly string[] = ['database'];

  /** Managed server states, keyed by server name */
  private servers = new Map<string, ServerState>();

  /** Whether the service has been initialized */
  private initialized = false;

  // -------------------------------------------------------------------------
  // IService Lifecycle
  // -------------------------------------------------------------------------

  /**
   * Initialize the MCP embedded service.
   *
   * Registers the default built-in MCP server configurations
   * (device-mcp and sensor-mcp) and starts all registered servers.
   */
  async initialize(): Promise<void> {
    if (this.initialized) {
      console.warn(`${LOG_PREFIX} Already initialized, skipping`);
      return;
    }

    console.log(`${LOG_PREFIX} Initializing embedded MCP server manager...`);

    // Register built-in MCP servers with default configurations
    this.registerDefaults();

    // Start all registered servers
    await this.startAll();

    this.initialized = true;
    console.log(`${LOG_PREFIX} Initialized successfully`);
  }

  /**
   * Shut down all managed MCP servers.
   *
   * Stops every running server process. Errors during individual
   * server shutdown are logged but do not prevent other servers
   * from being stopped.
   */
  async shutdown(): Promise<void> {
    console.log(`${LOG_PREFIX} Shutting down all MCP servers...`);

    await this.stopAll();

    this.servers.clear();
    this.initialized = false;

    console.log(`${LOG_PREFIX} Shut down successfully`);
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  /**
   * Register an MCP server configuration.
   *
   * Must be called before startAll() or startServer(). If a server with
   * the same name is already registered, the configuration is updated.
   *
   * @param config - Server configuration
   */
  register(config: McpServerConfig): void {
    const existing = this.servers.get(config.name);
    if (existing) {
      console.log(`${LOG_PREFIX} Updating config for server '${config.name}'`);
      existing.config = config;
      return;
    }

    const state: ServerState = {
      config,
      process: null,
      status: 'stopped',
      startedAt: null,
      restartCount: 0,
      tools: KNOWN_SERVER_TOOLS[config.name] ?? [],
    };

    this.servers.set(config.name, state);
    console.log(`${LOG_PREFIX} Registered server '${config.name}'`);
  }

  /**
   * Start all registered MCP servers.
   *
   * Servers that are already running are skipped. Failures are logged
   * but do not prevent other servers from starting.
   */
  async startAll(): Promise<void> {
    const startPromises = Array.from(this.servers.keys()).map(async (name) => {
      try {
        await this.startServer(name);
      } catch (error) {
        console.error(`${LOG_PREFIX} Failed to start server '${name}':`, error);
      }
    });

    await Promise.allSettled(startPromises);
  }

  /**
   * Stop all running MCP servers.
   *
   * Failures during individual server shutdown are logged
   * but do not prevent other servers from being stopped.
   */
  async stopAll(): Promise<void> {
    const stopPromises = Array.from(this.servers.keys()).map(async (name) => {
      try {
        await this.stopServer(name);
      } catch (error) {
        console.error(`${LOG_PREFIX} Failed to stop server '${name}':`, error);
      }
    });

    await Promise.allSettled(stopPromises);
  }

  /**
   * Start a specific MCP server by name.
   *
   * Uses child_process.fork() to run the server script as a separate
   * Node.js process. Sets up exit/error handlers for auto-restart.
   *
   * @param name - Server name
   * @throws Error if the server is not registered
   */
  async startServer(name: string): Promise<void> {
    const state = this.servers.get(name);
    if (!state) {
      throw new Error(`${LOG_PREFIX} Server '${name}' is not registered`);
    }

    if (state.status === 'running' && state.process) {
      console.log(`${LOG_PREFIX} Server '${name}' is already running (PID: ${state.process.pid})`);
      return;
    }

    console.log(`${LOG_PREFIX} Starting server '${name}'...`);

    try {
      const scriptPath = this.resolveScriptPath(state.config);

      // Check if the script file exists before attempting to fork
      if (!existsSync(scriptPath)) {
        console.warn(`${LOG_PREFIX} Server '${name}' script not found at: ${scriptPath}. ` + 'MCP servers are not yet bundled as separate webpack entry points. Skipping.');
        state.status = 'stopped';
        return;
      }

      const child = fork(scriptPath, state.config.args.slice(1), {
        stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
        env: {
          ...process.env,
          ...state.config.env,
        },
        // Run silently; capture stdout/stderr
        silent: true,
      });

      // Wire up stdout/stderr logging
      child.stdout?.on('data', (data: Buffer) => {
        console.log(`${LOG_PREFIX} [${name}:stdout] ${data.toString().trim()}`);
      });

      child.stderr?.on('data', (data: Buffer) => {
        console.error(`${LOG_PREFIX} [${name}:stderr] ${data.toString().trim()}`);
      });

      // Handle process exit for auto-restart
      child.on('exit', (code, signal) => {
        console.warn(`${LOG_PREFIX} Server '${name}' exited (code=${code}, signal=${signal})`);
        state.process = null;
        state.startedAt = null;

        if (code !== 0 && code !== null) {
          state.status = 'error';
          this.scheduleRestart(name, state);
        } else {
          state.status = 'stopped';
        }
      });

      child.on('error', (error) => {
        console.error(`${LOG_PREFIX} Server '${name}' process error:`, error);
        state.status = 'error';
      });

      state.process = child;
      state.status = 'running';
      state.startedAt = Date.now();
      state.restartCount = 0;

      console.log(`${LOG_PREFIX} Server '${name}' started (PID: ${child.pid})`);
    } catch (error) {
      state.status = 'error';
      console.error(`${LOG_PREFIX} Failed to fork server '${name}':`, error);
      throw error;
    }
  }

  /**
   * Stop a specific MCP server by name.
   *
   * Sends SIGTERM to the child process and waits for it to exit.
   * If the process does not exit within 5 seconds, SIGKILL is sent.
   *
   * @param name - Server name
   * @throws Error if the server is not registered
   */
  async stopServer(name: string): Promise<void> {
    const state = this.servers.get(name);
    if (!state) {
      throw new Error(`${LOG_PREFIX} Server '${name}' is not registered`);
    }

    if (!state.process) {
      state.status = 'stopped';
      return;
    }

    console.log(`${LOG_PREFIX} Stopping server '${name}' (PID: ${state.process.pid})...`);

    const child = state.process;

    await new Promise<void>((resolve) => {
      const killTimer = setTimeout(() => {
        // Force kill if graceful shutdown fails
        console.warn(`${LOG_PREFIX} Server '${name}' did not exit gracefully, sending SIGKILL`);
        try {
          child.kill('SIGKILL');
        } catch {
          // Process may already be dead
        }
        resolve();
      }, 5000);

      child.once('exit', () => {
        clearTimeout(killTimer);
        resolve();
      });

      // Remove the auto-restart exit handler before stopping
      child.removeAllListeners('exit');
      child.once('exit', () => {
        clearTimeout(killTimer);
        resolve();
      });

      try {
        child.kill('SIGTERM');
      } catch {
        // Process may already be dead
        clearTimeout(killTimer);
        resolve();
      }
    });

    state.process = null;
    state.status = 'stopped';
    state.startedAt = null;
    state.restartCount = 0;

    console.log(`${LOG_PREFIX} Server '${name}' stopped`);
  }

  /**
   * Restart a specific MCP server by name.
   *
   * Stops the server (if running), then starts it again.
   *
   * @param name - Server name
   * @throws Error if the server is not registered
   */
  async restart(name: string): Promise<void> {
    console.log(`${LOG_PREFIX} Restarting server '${name}'...`);
    await this.stopServer(name);
    await this.startServer(name);
  }

  /**
   * Get status information for all registered MCP servers.
   *
   * @returns Array of McpServerInfo objects
   */
  getStatus(): McpServerInfo[] {
    const result: McpServerInfo[] = [];

    for (const [, state] of this.servers) {
      const info: McpServerInfo = {
        name: state.config.name,
        status: state.status,
        pid: state.process?.pid ?? undefined,
        uptime: state.startedAt != null ? Date.now() - state.startedAt : undefined,
        tools: state.tools,
      };
      result.push(info);
    }

    return result;
  }

  // -------------------------------------------------------------------------
  // Internal: Auto-Restart
  // -------------------------------------------------------------------------

  /**
   * Schedule an auto-restart for a crashed server.
   *
   * Increments the restart counter and, if under the retry limit,
   * waits RESTART_DELAY_MS before restarting.
   */
  private scheduleRestart(name: string, state: ServerState): void {
    state.restartCount++;

    if (state.restartCount > MAX_RESTART_RETRIES) {
      console.error(`${LOG_PREFIX} Server '${name}' exceeded max restart retries (${MAX_RESTART_RETRIES}), giving up`);
      return;
    }

    console.log(`${LOG_PREFIX} Auto-restarting server '${name}' in ${RESTART_DELAY_MS}ms ` + `(attempt ${state.restartCount}/${MAX_RESTART_RETRIES})`);

    setTimeout(() => {
      // Check if the server hasn't been manually started or removed
      const currentState = this.servers.get(name);
      if (currentState && currentState.status !== 'running') {
        this.startServer(name).catch((error) => {
          console.error(`${LOG_PREFIX} Auto-restart failed for server '${name}':`, error);
        });
      }
    }, RESTART_DELAY_MS);
  }

  // -------------------------------------------------------------------------
  // Internal: Configuration
  // -------------------------------------------------------------------------

  /**
   * Register default built-in MCP server configurations.
   *
   * These are the device-mcp and sensor-mcp servers that ship with HW Studio.
   */
  private registerDefaults(): void {
    // device-mcp: Hardware device management tools
    this.register({
      name: 'device-mcp',
      command: 'node',
      args: [this.getMcpServerPath('device-mcp')],
      transport: 'stdio',
    });

    // sensor-mcp: Sensor data access tools
    this.register({
      name: 'sensor-mcp',
      command: 'node',
      args: [this.getMcpServerPath('sensor-mcp')],
      transport: 'stdio',
    });
  }

  /**
   * Get the file path for a built-in MCP server script.
   *
   * In development, resolves to the source directory.
   * In production, resolves to the compiled output directory.
   *
   * @param serverName - Server name (e.g. 'device-mcp')
   * @returns Absolute path to the server entry script
   */
  private getMcpServerPath(serverName: string): string {
    // __dirname is src/services/ in dev, or dist/services/ in production
    return path.resolve(__dirname, '..', 'mcp-servers', serverName, 'index.js');
  }

  /**
   * Resolve the script path from a server configuration.
   *
   * If the config uses 'node' as the command, the first arg is the script path.
   * Otherwise, the command itself is the script path (for fork).
   *
   * @param config - Server configuration
   * @returns Absolute script path for child_process.fork()
   */
  private resolveScriptPath(config: McpServerConfig): string {
    // For fork(), we need the script path, not the 'node' command
    if (config.command === 'node' && config.args.length > 0) {
      return config.args[0];
    }
    return config.command;
  }
}
