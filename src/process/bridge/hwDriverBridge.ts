/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - Driver Bridge
 * @mda CIM: UC-01 安装启动 → PIM: AS-01 → PSM: IPC-23~24 → CODE: 本文件
 *
 * USB-UART 桥接芯片驱动管理 IPC 桥接，连接渲染进程与 DriverInstaller 服务：
 * - IPC-23 hw.driver.check (Provider): 检查 CP210x / CH340 驱动安装状态
 * - IPC-24 hw.driver.install (Provider): 安装缺失的 USB-UART 驱动程序
 *
 * 驱动检测与安装逻辑委托给 DriverInstaller 服务（NS-03），
 * 该服务处理跨平台差异（Windows 需要安装，macOS/Linux 内置驱动）。
 */

import { ipcBridge } from '../../common';
import { serviceRegistry } from '../../services/types';
import type { DriverInstaller } from '../../services/driver-installer';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const LOG_PREFIX = '[HwDriverBridge]';

// ---------------------------------------------------------------------------
// Bridge Initialization
// ---------------------------------------------------------------------------

/**
 * Initialize the HW Driver IPC bridge.
 *
 * Registers providers for driver check and install channels.
 * Both providers delegate to the DriverInstaller service obtained
 * from the ServiceRegistry.
 */
export function initHwDriverBridge(): void {
  // ---------- IPC-23: hw.driver.check ----------
  ipcBridge.hwDriver.check.provider(async () => {
    console.log(`${LOG_PREFIX} Checking driver installation status...`);

    try {
      const driverInstaller = serviceRegistry.get<DriverInstaller>('driver-installer');
      const status = await driverInstaller.checkInstalled();

      console.log(`${LOG_PREFIX} Driver status: CP210x=${status.cp210x}, CH340=${status.ch340}, needsInstall=${status.needsInstall}`);

      return {
        cp210x: status.cp210x,
        ch340: status.ch340,
        needsInstall: status.needsInstall,
      };
    } catch (error) {
      console.error(`${LOG_PREFIX} Driver check failed:`, error);
      // Return a safe default indicating drivers need to be checked again
      return {
        cp210x: false,
        ch340: false,
        needsInstall: true,
      };
    }
  });

  // ---------- IPC-24: hw.driver.install ----------
  ipcBridge.hwDriver.install.provider(async () => {
    console.log(`${LOG_PREFIX} Starting driver installation...`);

    try {
      const driverInstaller = serviceRegistry.get<DriverInstaller>('driver-installer');
      const result = await driverInstaller.install();

      console.log(`${LOG_PREFIX} Install result: success=${result.success}, ` + `installed=[${result.driversInstalled.join(', ')}], ` + `reboot=${result.rebootRequired}`);

      return {
        success: result.success,
        driversInstalled: result.driversInstalled,
        errors: result.errors,
        rebootRequired: result.rebootRequired,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error(`${LOG_PREFIX} Driver installation failed:`, error);

      return {
        success: false,
        driversInstalled: [],
        errors: [errorMessage],
        rebootRequired: false,
      };
    }
  });

  console.log(`${LOG_PREFIX} Initialized (check + install)`);
}
