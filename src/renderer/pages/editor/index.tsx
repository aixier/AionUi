/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - ScriptEditor Page Entry
 * @mda CIM: UC-07 编辑脚本 -> PIM: AS-07 ScriptEditAppService -> PSM: RC-06 ScriptEditorPage -> CODE: 本文件
 *
 * Script editor page entry component.
 * Wraps ScriptEditor main component, providing the page-level route entry.
 */

import React from 'react';
import ScriptEditor from './ScriptEditor';

/**
 * Script editor page entry component
 * Loaded by router.tsx at /editor route via React.lazy
 */
const ScriptEditorPage: React.FC = () => {
  return <ScriptEditor />;
};

export default ScriptEditorPage;
