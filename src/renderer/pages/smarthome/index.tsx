/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - SmartHome Page Entry
 * @mda CIM: UC-06 智能家居 -> PIM: AS-06 SmartHomeService -> PSM: RC-04 SmartHomePage -> CODE: 本文件
 *
 * 智能家居页面入口组件。
 * 包裹 SmartHome 主组件，提供页面级路由入口。
 */

import React from 'react';
import SmartHome from './SmartHome';

/**
 * SmartHome page entry component
 * 智能家居页面入口 - 由 router.tsx 的 /smarthome 路由加载
 */
const SmartHomePage: React.FC = () => {
  return <SmartHome />;
};

export default SmartHomePage;
