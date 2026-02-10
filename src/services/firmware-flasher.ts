/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - Firmware Flasher Service
 * @mda CIM: UC-02 设备初始化 / UC-09 固件更新 → PIM: DS-01 → PSM: NS-04 FirmwareFlasher → CODE: 本文件
 *
 * ESP32 固件烧录与 OTA 更新服务。
 *
 * 烧录方式：
 * - USB 烧录：调用捆绑的 esptool 可执行文件（PyInstaller 打包，免装 Python），
 *   通过 child_process.spawn 运行，实时解析 stdout 输出以报告烧录进度。
 * - OTA 更新：通过 HTTP POST 将固件发送到设备的 /api/ota 端点。
 *
 * esptool 路径：
 * - 打包环境：{app}/resources/esptool/esptool.exe
 * - 开发环境：{project}/resources/esptool/esptool.exe
 */

import type { ChildProcess } from 'child_process';
import { spawn } from 'child_process';
import { existsSync, readdirSync, statSync } from 'fs';
import { readFile } from 'fs/promises';
import path from 'path';
import http from 'http';
import { app } from 'electron';

import type { IService } from './types';

// ---------------------------------------------------------------------------
// Exported Interfaces
// ---------------------------------------------------------------------------

/** 固件烧录选项 */
export interface FlashOptions {
  /** 串口路径，如 "COM3" 或 "/dev/ttyUSB0" */
  port: string;
  /** 固件文件绝对路径 */
  firmwarePath: string;
  /** 目标芯片类型（当前仅支持 esp32s3） */
  chipType: 'esp32s3';
  /** 烧录波特率（默认 921600） */
  baudRate?: number;
  /** 烧录前是否擦除整片 Flash（默认 false） */
  eraseFlash?: boolean;
}

/** 固件烧录结果 */
export interface FlashResult {
  /** 烧录是否成功 */
  success: boolean;
  /** 烧录的固件版本号 */
  version: string;
  /** 烧录耗时（毫秒） */
  duration: number;
}

/** 烧录进度信息 */
export interface FlashProgress {
  /** 当前阶段 */
  stage: 'connecting' | 'erasing' | 'writing' | 'verifying' | 'done';
  /** 总体进度百分比 (0-100) */
  percent: number;
  /** 已写入字节数 */
  bytesWritten: number;
  /** 固件总字节数 */
  totalBytes: number;
}

/** 固件文件信息 */
export interface FirmwareInfo {
  /** 固件版本号（从文件名解析，如 "1.2.0"） */
  version: string;
  /** 目标芯片类型 */
  chipType: string;
  /** 固件文件绝对路径 */
  path: string;
  /** 文件大小（字节） */
  size: number;
  /** 发布日期（ISO 8601 格式） */
  releaseDate: string;
}

/** OTA 更新结果 */
export interface OtaResult {
  /** 更新是否成功 */
  success: boolean;
  /** 失败时的错误信息 */
  error?: string;
}

/** 可释放句柄，调用 dispose() 取消订阅 */
export interface Disposable {
  dispose(): void;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const LOG_PREFIX = '[FirmwareFlasher]';

/** 默认烧录波特率 */
const DEFAULT_BAUD_RATE = 921600;

/** 固件写入起始地址 */
const FLASH_OFFSET = '0x0';

/** esptool 连接超时（毫秒） */
const ESPTOOL_TIMEOUT_MS = 120_000;

/** OTA HTTP 请求超时（毫秒） */
const OTA_TIMEOUT_MS = 120_000;

/** 固件文件名匹配正则：hw-os-{version}-{chipType}.bin */
const FIRMWARE_FILENAME_REGEX = /^hw-os-(\d+\.\d+\.\d+)-(\w+)\.bin$/;

// ---------------------------------------------------------------------------
// FirmwareFlasher Service
// ---------------------------------------------------------------------------

/**
 * ESP32 固件烧录与 OTA 更新服务
 *
 * 通过捆绑的 esptool 进行 USB 烧录，或通过 HTTP 进行 OTA 无线更新。
 * 烧录过程中实时解析 esptool 输出以报告进度，支持多订阅者监听。
 *
 * 实现 IService 接口，由 ServiceRegistry 统一管理生命周期。
 * 依赖 serial-bridge 服务（烧录时需要串口空闲）。
 */
export class FirmwareFlasher implements IService {
  readonly name = 'firmware-flasher';
  readonly dependencies: readonly string[] = ['serial-bridge'];

  /** 进度回调订阅者 */
  private progressListeners = new Set<(progress: FlashProgress) => void>();

  /** 当前正在运行的 esptool 子进程（同一时间只允许一个烧录任务） */
  private activeProcess: ChildProcess | null = null;

  /** 服务是否已初始化 */
  private initialized = false;

  // -------------------------------------------------------------------------
  // IService Lifecycle
  // -------------------------------------------------------------------------

  /**
   * 服务初始化
   *
   * 验证 esptool 可执行文件和固件目录是否存在。
   * 如果缺失，记录警告但不阻止初始化（烧录时再报错）。
   */
  async initialize(): Promise<void> {
    console.log(`${LOG_PREFIX} Initializing firmware flasher...`);

    const esptoolPath = this.getEsptoolPath();
    if (!existsSync(esptoolPath)) {
      console.warn(`${LOG_PREFIX} esptool not found at: ${esptoolPath}. ` + 'Firmware flashing will fail until esptool is bundled.');
    } else {
      console.log(`${LOG_PREFIX} esptool found at: ${esptoolPath}`);
    }

    const firmwareDir = this.getFirmwareDir();
    if (!existsSync(firmwareDir)) {
      console.warn(`${LOG_PREFIX} Firmware directory not found: ${firmwareDir}. ` + 'No firmware will be listed until firmware files are added.');
    }

    this.initialized = true;
    console.log(`${LOG_PREFIX} Initialized`);
  }

  /**
   * 服务关闭
   *
   * 终止正在运行的 esptool 子进程（如有），清除所有进度订阅者。
   */
  async shutdown(): Promise<void> {
    console.log(`${LOG_PREFIX} Shutting down...`);

    // 终止正在运行的烧录进程
    if (this.activeProcess) {
      console.log(`${LOG_PREFIX} Killing active esptool process (pid=${this.activeProcess.pid})`);
      this.activeProcess.kill('SIGTERM');
      this.activeProcess = null;
    }

    this.progressListeners.clear();
    this.initialized = false;

    console.log(`${LOG_PREFIX} Shut down`);
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  /**
   * 通过 USB 烧录固件到 ESP32 设备
   *
   * 调用捆绑的 esptool 执行烧录，实时解析输出以报告进度。
   * 同一时间只允许一个烧录任务运行。
   *
   * 命令格式：
   *   esptool.exe --chip esp32s3 --port COM3 --baud 921600 write_flash 0x0 firmware.bin
   *
   * @param options - 烧录选项
   * @returns 烧录结果
   * @throws 如果 esptool 不存在、固件文件不存在、或已有烧录任务在运行
   */
  async flash(options: FlashOptions): Promise<FlashResult> {
    // 前置检查
    const esptoolPath = this.getEsptoolPath();
    if (!existsSync(esptoolPath)) {
      throw new Error(`${LOG_PREFIX} esptool not found at: ${esptoolPath}`);
    }

    if (!existsSync(options.firmwarePath)) {
      throw new Error(`${LOG_PREFIX} Firmware file not found: ${options.firmwarePath}`);
    }

    if (this.activeProcess) {
      throw new Error(`${LOG_PREFIX} A flash operation is already in progress`);
    }

    const baudRate = options.baudRate ?? DEFAULT_BAUD_RATE;
    const startTime = Date.now();

    // 获取固件文件大小用于进度计算
    const firmwareStat = statSync(options.firmwarePath);
    const totalBytes = firmwareStat.size;

    // 从固件文件名解析版本号
    const version = this.parseVersionFromPath(options.firmwarePath);

    console.log(`${LOG_PREFIX} Starting flash: port=${options.port}, firmware=${options.firmwarePath}, ` + `chip=${options.chipType}, baud=${baudRate}, erase=${options.eraseFlash ?? false}`);

    // 构建 esptool 命令参数
    const args = this.buildEsptoolArgs(options, baudRate);

    // 通知进入 connecting 阶段
    this.emitProgress({
      stage: 'connecting',
      percent: 0,
      bytesWritten: 0,
      totalBytes,
    });

    return new Promise<FlashResult>((resolve, reject) => {
      const proc = spawn(esptoolPath, args, {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });

      this.activeProcess = proc;

      let stdout = '';
      let stderr = '';

      // 实时解析 esptool 输出以报告进度
      proc.stdout?.on('data', (data: Buffer) => {
        const chunk = data.toString();
        stdout += chunk;
        this.parseEsptoolOutput(chunk, totalBytes);
      });

      proc.stderr?.on('data', (data: Buffer) => {
        const chunk = data.toString();
        stderr += chunk;
        // esptool 也会在 stderr 输出进度信息
        this.parseEsptoolOutput(chunk, totalBytes);
      });

      // 超时处理
      const timer = setTimeout(() => {
        console.error(`${LOG_PREFIX} Flash timed out after ${ESPTOOL_TIMEOUT_MS}ms`);
        proc.kill('SIGTERM');
        this.activeProcess = null;
        reject(new Error(`Flash operation timed out after ${ESPTOOL_TIMEOUT_MS}ms`));
      }, ESPTOOL_TIMEOUT_MS);

      proc.on('close', (code) => {
        clearTimeout(timer);
        this.activeProcess = null;

        const duration = Date.now() - startTime;

        if (code === 0) {
          // 烧录成功
          this.emitProgress({
            stage: 'done',
            percent: 100,
            bytesWritten: totalBytes,
            totalBytes,
          });

          console.log(`${LOG_PREFIX} Flash completed successfully in ${duration}ms`);

          resolve({
            success: true,
            version,
            duration,
          });
        } else {
          // 烧录失败
          const errorMsg = stderr.trim() || stdout.trim() || `esptool exited with code ${code}`;
          console.error(`${LOG_PREFIX} Flash failed (exit code ${code}): ${errorMsg}`);

          resolve({
            success: false,
            version,
            duration,
          });
        }
      });

      proc.on('error', (error) => {
        clearTimeout(timer);
        this.activeProcess = null;

        const duration = Date.now() - startTime;
        console.error(`${LOG_PREFIX} Failed to spawn esptool:`, error);

        reject(new Error(`Failed to start esptool: ${error.message}`));
      });
    });
  }

  /**
   * 通过 OTA (Over-The-Air) 更新设备固件
   *
   * 向设备的 HTTP 端点 POST 固件二进制数据：
   *   POST http://{ip}/api/ota --data-binary @firmware.bin
   *
   * @param deviceIp - 设备 IP 地址
   * @param firmware - 固件二进制数据
   * @returns OTA 更新结果
   */
  async otaUpdate(deviceIp: string, firmware: Buffer): Promise<OtaResult> {
    console.log(`${LOG_PREFIX} Starting OTA update: device=${deviceIp}, size=${firmware.length} bytes`);

    return new Promise<OtaResult>((resolve) => {
      const url = `http://${deviceIp}/api/ota`;

      const req = http.request(
        url,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/octet-stream',
            'Content-Length': firmware.length,
          },
          timeout: OTA_TIMEOUT_MS,
        },
        (res) => {
          let body = '';

          res.on('data', (chunk: Buffer) => {
            body += chunk.toString();
          });

          res.on('end', () => {
            if (res.statusCode === 200) {
              console.log(`${LOG_PREFIX} OTA update successful for ${deviceIp}`);
              resolve({ success: true });
            } else {
              const error = `OTA failed: HTTP ${res.statusCode} - ${body.trim()}`;
              console.error(`${LOG_PREFIX} ${error}`);
              resolve({ success: false, error });
            }
          });
        }
      );

      req.on('timeout', () => {
        req.destroy();
        const error = `OTA request timed out after ${OTA_TIMEOUT_MS}ms`;
        console.error(`${LOG_PREFIX} ${error}`);
        resolve({ success: false, error });
      });

      req.on('error', (err) => {
        const error = `OTA request failed: ${err.message}`;
        console.error(`${LOG_PREFIX} ${error}`);
        resolve({ success: false, error });
      });

      // 发送固件数据
      req.write(firmware);
      req.end();
    });
  }

  /**
   * 订阅烧录进度通知
   *
   * 烧录过程中会实时推送 FlashProgress 事件（connecting → erasing → writing → verifying → done）。
   *
   * @param callback - 进度回调
   * @returns Disposable 句柄，调用 dispose() 取消订阅
   */
  onProgress(callback: (progress: FlashProgress) => void): Disposable {
    this.progressListeners.add(callback);

    return {
      dispose: () => {
        this.progressListeners.delete(callback);
      },
    };
  }

  /**
   * 列出捆绑的固件文件
   *
   * 扫描固件目录下的 .bin 文件，从文件名解析版本号和芯片类型。
   * 文件名格式：hw-os-{version}-{chipType}.bin（如 hw-os-1.2.0-esp32s3.bin）
   *
   * @returns 固件文件信息列表，按版本号降序排列
   */
  listFirmware(): FirmwareInfo[] {
    const firmwareDir = this.getFirmwareDir();

    if (!existsSync(firmwareDir)) {
      console.warn(`${LOG_PREFIX} Firmware directory not found: ${firmwareDir}`);
      return [];
    }

    const files = readdirSync(firmwareDir);
    const firmwareList: FirmwareInfo[] = [];

    for (const file of files) {
      const match = FIRMWARE_FILENAME_REGEX.exec(file);
      if (!match) continue;

      const filePath = path.join(firmwareDir, file);
      const stat = statSync(filePath);

      firmwareList.push({
        version: match[1],
        chipType: match[2],
        path: filePath,
        size: stat.size,
        releaseDate: stat.mtime.toISOString(),
      });
    }

    // 按版本号降序排列（最新版本在前）
    firmwareList.sort((a, b) => this.compareVersions(b.version, a.version));

    return firmwareList;
  }

  /**
   * 获取 esptool 可执行文件路径
   *
   * - 打包环境：{app}/resources/esptool/esptool.exe
   * - 开发环境：{project}/resources/esptool/esptool.exe
   *
   * @returns esptool 绝对路径
   */
  getEsptoolPath(): string {
    if (app.isPackaged) {
      return path.join(process.resourcesPath, 'esptool', 'esptool.exe');
    }
    // 开发环境
    return path.join(app.getAppPath(), 'resources', 'esptool', 'esptool.exe');
  }

  // -------------------------------------------------------------------------
  // Private: esptool 命令构建与输出解析
  // -------------------------------------------------------------------------

  /**
   * 构建 esptool 命令行参数
   *
   * @param options - 烧录选项
   * @param baudRate - 波特率
   * @returns 参数数组
   */
  private buildEsptoolArgs(options: FlashOptions, baudRate: number): string[] {
    const args: string[] = ['--chip', options.chipType, '--port', options.port, '--baud', String(baudRate)];

    // 擦除 Flash 选项
    if (options.eraseFlash) {
      args.push('--before', 'default_reset');
      args.push('--after', 'hard_reset');
      args.push('erase_flash');
    }

    // write_flash 命令
    args.push('write_flash', FLASH_OFFSET, options.firmwarePath);

    return args;
  }

  /**
   * 解析 esptool stdout/stderr 输出以提取进度信息
   *
   * esptool 输出的关键模式：
   * - "Connecting..."                           → connecting 阶段
   * - "Erasing flash..."                        → erasing 阶段
   * - "Writing at 0x000XXXXX... (XX %)"         → writing 阶段 + 百分比
   * - "Wrote XXXXX bytes..."                    → writing 完成
   * - "Leaving..."                              → verifying/done 阶段
   * - "Hash of data verified."                  → verifying 完成
   *
   * @param output - esptool 输出文本片段
   * @param totalBytes - 固件总字节数
   */
  private parseEsptoolOutput(output: string, totalBytes: number): void {
    const lines = output.split('\n');

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;

      // Connecting 阶段
      if (trimmed.includes('Connecting')) {
        this.emitProgress({
          stage: 'connecting',
          percent: 5,
          bytesWritten: 0,
          totalBytes,
        });
        continue;
      }

      // Erasing 阶段
      if (trimmed.includes('Erasing flash') || trimmed.includes('Erasing region')) {
        this.emitProgress({
          stage: 'erasing',
          percent: 10,
          bytesWritten: 0,
          totalBytes,
        });
        continue;
      }

      // Writing 阶段：解析百分比
      // 匹配模式："Writing at 0x00010000... (3 %)" 或 "Writing at 0x00010000 (3%)"
      const writeMatch = /Writing at 0x[\da-fA-F]+.*?\((\d+)\s*%\)/.exec(trimmed);
      if (writeMatch) {
        const writePercent = parseInt(writeMatch[1], 10);
        // 将 writing 阶段映射到总进度的 15%-90% 区间
        const overallPercent = 15 + Math.floor(writePercent * 0.75);
        const bytesWritten = Math.floor((writePercent / 100) * totalBytes);

        this.emitProgress({
          stage: 'writing',
          percent: overallPercent,
          bytesWritten,
          totalBytes,
        });
        continue;
      }

      // Verifying 阶段
      if (trimmed.includes('Hash of data verified') || trimmed.includes('Verifying')) {
        this.emitProgress({
          stage: 'verifying',
          percent: 95,
          bytesWritten: totalBytes,
          totalBytes,
        });
        continue;
      }

      // Done 阶段（Leaving 表示 esptool 即将退出）
      if (trimmed.includes('Leaving')) {
        this.emitProgress({
          stage: 'done',
          percent: 100,
          bytesWritten: totalBytes,
          totalBytes,
        });
        continue;
      }
    }
  }

  // -------------------------------------------------------------------------
  // Private: Progress 通知
  // -------------------------------------------------------------------------

  /**
   * 向所有订阅者推送进度事件
   *
   * @param progress - 进度信息
   */
  private emitProgress(progress: FlashProgress): void {
    for (const listener of this.progressListeners) {
      try {
        listener(progress);
      } catch (err) {
        console.error(`${LOG_PREFIX} Progress listener error:`, err);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Private: 固件目录与版本解析
  // -------------------------------------------------------------------------

  /**
   * 获取固件文件存放目录
   *
   * - 打包环境：{app}/resources/firmware/
   * - 开发环境：{project}/resources/firmware/
   *
   * @returns 固件目录绝对路径
   */
  private getFirmwareDir(): string {
    if (app.isPackaged) {
      return path.join(process.resourcesPath, 'firmware');
    }
    return path.join(app.getAppPath(), 'resources', 'firmware');
  }

  /**
   * 从固件文件路径解析版本号
   *
   * 尝试匹配文件名格式 hw-os-{version}-{chipType}.bin。
   * 如果无法解析，返回 "unknown"。
   *
   * @param firmwarePath - 固件文件路径
   * @returns 版本号字符串
   */
  private parseVersionFromPath(firmwarePath: string): string {
    const filename = path.basename(firmwarePath);
    const match = FIRMWARE_FILENAME_REGEX.exec(filename);
    if (match) {
      return match[1];
    }
    return 'unknown';
  }

  /**
   * 比较两个语义版本号
   *
   * @param a - 版本号 A（如 "1.2.0"）
   * @param b - 版本号 B（如 "1.1.3"）
   * @returns 正数表示 A > B，负数表示 A < B，零表示相等
   */
  private compareVersions(a: string, b: string): number {
    const partsA = a.split('.').map(Number);
    const partsB = b.split('.').map(Number);
    const len = Math.max(partsA.length, partsB.length);

    for (let i = 0; i < len; i++) {
      const numA = partsA[i] ?? 0;
      const numB = partsB[i] ?? 0;
      if (numA !== numB) {
        return numA - numB;
      }
    }

    return 0;
  }
}
