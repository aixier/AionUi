/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - Driver Installer Service
 * @mda CIM: UC-01 安装启动 → PIM: AS-01 SetupAppService → PSM: NS-03 DriverInstaller → CODE: 本文件
 *
 * USB-UART 桥接芯片驱动检测与安装服务。
 * 支持 CP210x (Silicon Labs) 和 CH340/CH9102 (WCH) 两类驱动。
 *
 * 平台差异：
 * - Windows: 使用 child_process.execFile 运行捆绑的安装程序（需 UAC 提权）
 * - macOS: 系统内置 CDC-ACM 驱动，无需安装
 * - Linux: 内核内置 cp210x / ch341 模块，无需安装
 */

import { execFile } from 'child_process';
import { existsSync } from 'fs';
import path from 'path';
import { app } from 'electron';

import type { IService } from './types';

// ---------------------------------------------------------------------------
// Type Definitions
// ---------------------------------------------------------------------------

/** 驱动安装状态 */
export interface DriverStatus {
  /** CP210x (Silicon Labs) 驱动是否已安装 */
  cp210x: boolean;
  /** CH340/CH9102 (WCH) 驱动是否已安装 */
  ch340: boolean;
  /** 是否需要安装驱动（任一驱动缺失时为 true） */
  needsInstall: boolean;
}

/** 驱动安装结果 */
export interface InstallResult {
  /** 安装是否成功 */
  success: boolean;
  /** 成功安装的驱动名称列表 */
  driversInstalled: string[];
  /** 安装过程中的错误信息 */
  errors?: string[];
  /** 是否需要重启系统 */
  rebootRequired: boolean;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** CP210x v11+ 使用 INF 安装（pnputil），不再提供 .exe 安装程序 */
const CP210X_INF_DIR = 'cp210x';
const CP210X_INF_FILE = 'silabser.inf';
/** CH340 仍使用传统 .exe 安装程序 */
const CH340_INSTALLER = 'CH341SER.EXE';

/** Windows 注册表中驱动的标识关键字 */
const CP210X_REGISTRY_KEY = 'silabser';
const CH340_REGISTRY_KEY = 'ch341ser';

/** 安装超时时间（毫秒） */
const INSTALL_TIMEOUT_MS = 120_000;

// ---------------------------------------------------------------------------
// DriverInstaller Service
// ---------------------------------------------------------------------------

/**
 * USB-UART 桥接芯片驱动安装服务
 *
 * 负责检测和安装 ESP32 开发板常用的 USB-UART 桥接芯片驱动：
 * - CP210x: Silicon Labs 出品，常见于 NodeMCU、ESP32-DevKitC 等
 * - CH340/CH9102: WCH 出品，常见于廉价开发板、Arduino Nano 克隆版等
 *
 * 实现 IService 接口，由 ServiceRegistry 统一管理生命周期。
 */
export class DriverInstaller implements IService {
  readonly name = 'driver-installer';
  readonly dependencies: readonly string[] = [];

  private initialized = false;

  /**
   * 服务初始化
   *
   * 记录当前平台信息，Windows 下验证驱动安装程序是否存在于 resources/drivers/。
   */
  async initialize(): Promise<void> {
    console.log(`[DriverInstaller] Initializing on platform: ${process.platform}`);

    if (process.platform === 'win32') {
      const driverDir = this.getDriverPath();
      if (!existsSync(driverDir)) {
        console.warn(`[DriverInstaller] Driver directory not found: ${driverDir}. ` + 'Driver installation will fail until drivers are bundled.');
      }
    }

    this.initialized = true;
    console.log('[DriverInstaller] Initialized');
  }

  /**
   * 服务关闭（无资源需要释放）
   */
  async shutdown(): Promise<void> {
    this.initialized = false;
    console.log('[DriverInstaller] Shut down');
  }

  /**
   * 检测当前系统的驱动安装状态
   *
   * - Windows: 通过 pnputil 枚举已安装驱动，匹配 CP210x / CH340 关键字
   * - macOS / Linux: 系统内置驱动，始终返回 { needsInstall: false }
   *
   * @returns 驱动安装状态
   */
  async checkInstalled(): Promise<DriverStatus> {
    // macOS 和 Linux 内置 USB-UART 驱动支持
    if (process.platform !== 'win32') {
      return { cp210x: true, ch340: true, needsInstall: false };
    }

    // Windows: 通过 pnputil 查询已安装驱动
    const driverList = await this.execPnputil();
    const cp210x = driverList.toLowerCase().includes(CP210X_REGISTRY_KEY);
    const ch340 = driverList.toLowerCase().includes(CH340_REGISTRY_KEY);

    const status: DriverStatus = {
      cp210x,
      ch340,
      needsInstall: !cp210x || !ch340,
    };

    console.log(`[DriverInstaller] Driver status: CP210x=${status.cp210x}, CH340=${status.ch340}, needsInstall=${status.needsInstall}`);

    return status;
  }

  /**
   * 安装缺失的驱动程序
   *
   * - 非 Windows 平台直接返回成功（无需安装）
   * - Windows 平台依次检测并安装缺失的 CP210x / CH340 驱动
   * - 安装程序通过 UAC 提权运行（execFile 触发 Windows UAC 弹窗）
   *
   * @returns 安装结果
   */
  async install(): Promise<InstallResult> {
    // macOS / Linux 无需安装
    if (process.platform !== 'win32') {
      return {
        success: true,
        driversInstalled: [],
        rebootRequired: false,
      };
    }

    const status = await this.checkInstalled();

    // 所有驱动已安装
    if (!status.needsInstall) {
      console.log('[DriverInstaller] All drivers already installed');
      return {
        success: true,
        driversInstalled: [],
        rebootRequired: false,
      };
    }

    const driversInstalled: string[] = [];
    const errors: string[] = [];
    let rebootRequired = false;

    // 安装缺失的 CP210x 驱动（INF 方式，使用 pnputil）
    if (!status.cp210x) {
      const result = await this.installInfDriver(CP210X_INF_DIR, CP210X_INF_FILE, 'CP210x');
      if (result.success) {
        driversInstalled.push('CP210x');
        rebootRequired = rebootRequired || result.rebootRequired;
      } else {
        errors.push(result.error);
      }
    }

    // 安装缺失的 CH340 驱动
    if (!status.ch340) {
      const result = await this.installSingleDriver(CH340_INSTALLER, 'CH340');
      if (result.success) {
        driversInstalled.push('CH340');
        rebootRequired = rebootRequired || result.rebootRequired;
      } else {
        errors.push(result.error);
      }
    }

    const success = errors.length === 0;

    console.log(`[DriverInstaller] Install result: success=${success}, installed=[${driversInstalled.join(', ')}], reboot=${rebootRequired}`);

    return {
      success,
      driversInstalled,
      errors: errors.length > 0 ? errors : undefined,
      rebootRequired,
    };
  }

  /**
   * 获取捆绑驱动安装程序的目录路径
   *
   * 在打包环境中，驱动文件位于 resources/drivers/（通过 extraResources 配置）。
   * 在开发环境中，驱动文件位于项目根目录的 resources/drivers/。
   *
   * @returns 驱动目录绝对路径
   */
  getDriverPath(): string {
    if (app.isPackaged) {
      // 打包后：{app}/resources/drivers/
      return path.join(process.resourcesPath, 'drivers');
    }
    // 开发环境：{project}/resources/drivers/
    return path.join(app.getAppPath(), 'resources', 'drivers');
  }

  // ---------------------------------------------------------------------------
  // Private Methods
  // ---------------------------------------------------------------------------

  /**
   * 通过 pnputil 获取已安装驱动列表（Windows only）
   *
   * 执行 `pnputil /enum-drivers` 并返回标准输出文本。
   * 后续通过关键字匹配判断特定驱动是否已安装。
   *
   * @returns pnputil 输出文本
   */
  private execPnputil(): Promise<string> {
    return new Promise<string>((resolve) => {
      execFile('pnputil', ['/enum-drivers'], { timeout: 15_000 }, (error, stdout) => {
        if (error) {
          console.warn('[DriverInstaller] pnputil failed, assuming drivers not installed:', error.message);
          resolve('');
          return;
        }
        resolve(stdout);
      });
    });
  }

  /**
   * 通过 pnputil 安装 INF 驱动（CP210x v11+ 使用此方式）
   *
   * 执行 `pnputil /add-driver <inf_path> /install` 以静默安装驱动。
   * 需要管理员权限（UAC 提权）。
   *
   * @param infDir - INF 文件所在子目录名（相对于 drivers 目录）
   * @param infFile - INF 文件名
   * @param driverName - 驱动名称（用于日志）
   * @returns 安装结果
   */
  private installInfDriver(infDir: string, infFile: string, driverName: string): Promise<{ success: boolean; error: string; rebootRequired: boolean }> {
    const infPath = path.join(this.getDriverPath(), infDir, infFile);

    if (!existsSync(infPath)) {
      const msg = `${driverName} INF file not found: ${infPath}`;
      console.error(`[DriverInstaller] ${msg}`);
      return Promise.resolve({ success: false, error: msg, rebootRequired: false });
    }

    console.log(`[DriverInstaller] Installing ${driverName} via pnputil from: ${infPath}`);

    return new Promise((resolve) => {
      execFile('pnputil', ['/add-driver', infPath, '/install'], { timeout: INSTALL_TIMEOUT_MS }, (error, stdout, stderr) => {
        if (error) {
          const msg = `${driverName} INF installation failed: ${error.message}`;
          console.error(`[DriverInstaller] ${msg}`);
          if (stderr) {
            console.error(`[DriverInstaller] stderr: ${stderr}`);
          }
          resolve({ success: false, error: msg, rebootRequired: false });
          return;
        }

        console.log(`[DriverInstaller] ${driverName} installed successfully via pnputil`);
        // pnputil 输出中包含 "restart" 关键字时表示需要重启
        const needsReboot = stdout.toLowerCase().includes('restart');
        resolve({ success: true, error: '', rebootRequired: needsReboot });
      });
    });
  }

  /**
   * 安装单个驱动程序（Windows only）
   *
   * 通过 execFile 以静默模式运行安装程序。
   * 安装程序位于 getDriverPath() 返回的目录下。
   *
   * @param installerName - 安装程序文件名
   * @param driverName - 驱动名称（用于日志）
   * @returns 安装结果
   */
  private installSingleDriver(installerName: string, driverName: string): Promise<{ success: boolean; error: string; rebootRequired: boolean }> {
    const installerPath = path.join(this.getDriverPath(), installerName);

    if (!existsSync(installerPath)) {
      const msg = `${driverName} installer not found: ${installerPath}`;
      console.error(`[DriverInstaller] ${msg}`);
      return Promise.resolve({ success: false, error: msg, rebootRequired: false });
    }

    console.log(`[DriverInstaller] Installing ${driverName} from: ${installerPath}`);

    return new Promise((resolve) => {
      // 以静默模式运行安装程序
      // CP210x 支持 /S 静默参数；CH340 安装程序使用 /S 或无参数（自带 GUI）
      execFile(installerPath, ['/S'], { timeout: INSTALL_TIMEOUT_MS }, (error, _stdout, stderr) => {
        if (error) {
          const msg = `${driverName} installation failed: ${error.message}`;
          console.error(`[DriverInstaller] ${msg}`);
          if (stderr) {
            console.error(`[DriverInstaller] stderr: ${stderr}`);
          }
          resolve({ success: false, error: msg, rebootRequired: false });
          return;
        }

        console.log(`[DriverInstaller] ${driverName} installed successfully`);
        // 部分驱动安装后需要重启才能生效
        // exit code 3010 (ERROR_SUCCESS_REBOOT_REQUIRED) 表示需要重启
        // 但 execFile 在非零退出码时会进入 error 分支，
        // 此处成功退出（code 0）一般不需要重启
        resolve({ success: true, error: '', rebootRequired: false });
      });
    });
  }
}
