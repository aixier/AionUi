/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - Firmware Bridge
 * @mda CIM: UC-02 设备初始化 / UC-09 OTA升级 → PIM: DS-01 → PSM: IPC-06~07 → CODE: 本文件
 *
 * 固件管理 IPC 桥接：flash (Provider) + progress (Emitter)
 *
 * 职责：
 * - 接收渲染进程的 FlashRequest（包含 port、firmwareId、eraseFlash）
 * - 通过 FirmwareFlasher.listFirmware() 将 firmwareId 解析为固件文件路径
 * - 调用 FirmwareFlasher.flash() 执行烧录
 * - 将 FirmwareFlasher 内部的 FlashProgress（bytesWritten/totalBytes）
 *   转换为 IPC 层的 FlashProgress（message 描述文本）并推送到渲染进程
 */

import { ipcBridge } from '../../common';
import { serviceRegistry } from '../../services/types';
import type { FirmwareFlasher, FlashProgress as ServiceFlashProgress } from '../../services/firmware-flasher';
import type { FlashProgress as IpcFlashProgress } from '../../common/hwTypes';

const LOG_PREFIX = '[HwFirmwareBridge]';

/**
 * 将 FirmwareFlasher 服务的进度事件转换为 IPC 层的进度格式
 *
 * 服务层 FlashProgress: { stage, percent, bytesWritten, totalBytes }
 * IPC 层 FlashProgress:  { stage, percent, message }
 *
 * @param sp - 服务层进度事件
 * @returns IPC 层进度事件
 */
function toIpcProgress(sp: ServiceFlashProgress): IpcFlashProgress {
  const stageLabels: Record<ServiceFlashProgress['stage'], string> = {
    connecting: '正在连接设备...',
    erasing: '正在擦除 Flash...',
    writing: `正在写入固件... (${sp.bytesWritten}/${sp.totalBytes} bytes)`,
    verifying: '正在校验固件...',
    done: '烧录完成',
  };

  return {
    stage: sp.stage,
    percent: sp.percent,
    message: stageLabels[sp.stage] ?? `${sp.stage} (${sp.percent}%)`,
  };
}

/**
 * 初始化固件管理 IPC 桥接
 *
 * 注册 IPC-06 flash provider 和 IPC-07 progress emitter，
 * 将渲染进程请求转发到 FirmwareFlasher 服务并回传进度事件。
 */
export function initHwFirmwareBridge(): void {
  // 延迟获取服务 — bridge 初始化早于 HW services 注册，
  // 因此使用 getter 函数在实际调用时才从 registry 取服务
  let _flasher: FirmwareFlasher | null = null;
  const getFlasher = (): FirmwareFlasher => {
    if (!_flasher) {
      _flasher = serviceRegistry.get<FirmwareFlasher>('firmware-flasher');
    }
    return _flasher;
  };

  // IPC-07: 转发 FirmwareFlasher 的进度事件到渲染进程
  // 延迟订阅：在第一次 flash 请求时自动挂载进度监听
  let progressSubscribed = false;
  const ensureProgressSubscription = (): void => {
    if (progressSubscribed) return;
    progressSubscribed = true;
    try {
      getFlasher().onProgress((progress: ServiceFlashProgress) => {
        const ipcProgress = toIpcProgress(progress);
        ipcBridge.hwFirmware.progress.emit(ipcProgress);
      });
    } catch {
      progressSubscribed = false;
    }
  };

  // IPC-06: hw.firmware.flash — 固件烧录请求处理
  ipcBridge.hwFirmware.flash.provider(async (req) => {
    ensureProgressSubscription();
    console.log(`${LOG_PREFIX} flash requested: port=${req.port}, firmwareId=${req.firmwareId}, erase=${req.eraseFlash ?? false}`);

    try {
      // 通过 firmwareId 查找固件文件路径
      const firmwareList = getFlasher().listFirmware();
      const firmware = firmwareList.find((fw) => fw.version === req.firmwareId);

      if (!firmware) {
        const available = firmwareList.map((fw) => fw.version).join(', ') || 'none';
        const error = `Firmware version '${req.firmwareId}' not found. Available: ${available}`;
        console.error(`${LOG_PREFIX} ${error}`);

        // 推送 error 阶段进度到渲染进程
        ipcBridge.hwFirmware.progress.emit({
          stage: 'error',
          percent: 0,
          message: error,
        });

        return { success: false, version: req.firmwareId, error };
      }

      // 调用 FirmwareFlasher 执行烧录
      const result = await getFlasher().flash({
        port: req.port,
        firmwarePath: firmware.path,
        chipType: 'esp32s3',
        eraseFlash: req.eraseFlash ?? false,
      });

      if (!result.success) {
        const error = `Flash failed after ${result.duration}ms`;
        console.error(`${LOG_PREFIX} ${error}`);

        // 推送 error 阶段进度到渲染进程
        ipcBridge.hwFirmware.progress.emit({
          stage: 'error',
          percent: 0,
          message: error,
        });

        return { success: false, version: result.version, error };
      }

      console.log(`${LOG_PREFIX} flash completed: version=${result.version}, duration=${result.duration}ms`);
      return { success: true, version: result.version };
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      console.error(`${LOG_PREFIX} flash error:`, error);

      // 推送 error 阶段进度到渲染进程
      ipcBridge.hwFirmware.progress.emit({
        stage: 'error',
        percent: 0,
        message: error,
      });

      return { success: false, version: req.firmwareId, error };
    }
  });
}
