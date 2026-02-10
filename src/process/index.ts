/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { app } from 'electron';

// Force node-gyp-build to skip build/ directory and use prebuilds/ only in production
// This prevents loading wrong architecture binaries from development environment
// Only apply in packaged app to allow development builds to use build/Release/
if (app.isPackaged) {
  process.env.PREBUILDS_ONLY = '1';
}
import initStorage from './initStorage';
import './initBridge';
import './i18n'; // Initialize i18n for main process
import { getChannelManager } from '@/channels';
import { initHwServices } from '@/services';

export const initializeProcess = async () => {
  await initStorage();

  // Initialize Channel subsystem
  try {
    await getChannelManager().initialize();
  } catch (error) {
    console.error('[Process] Failed to initialize ChannelManager:', error);
    // Don't fail app startup if channel fails to initialize
  }

  // HW Studio: Initialize hardware services (serial, device detection, firmware, etc.)
  try {
    await initHwServices();
  } catch (error) {
    console.error('[Process] Failed to initialize HW services:', error);
    // Don't fail app startup if HW services fail to initialize
  }
};
