/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - NotifySettings Page Entry
 * @mda CIM: UC-05 通知配置 -> PIM: AS-05 NotifyConfigAppService -> PSM: RC-05 NotifySettingsPage -> CODE: 本文件
 *
 * Notification settings page entry component.
 * Wraps the NotifySettings main component, serving as the route entry point.
 * Loaded by router.tsx via React.lazy for the /notify-settings route.
 */

import React from 'react';
import NotifySettings from './NotifySettings';

/**
 * Notification settings page entry
 * Loaded by router.tsx for the /notify-settings route.
 */
const NotifySettingsPage: React.FC = () => {
  return <NotifySettings />;
};

export default NotifySettingsPage;
