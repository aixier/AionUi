/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - hwos API Completions
 * @mda CIM: UC-07 编辑脚本 -> PIM: AS-07 ScriptEditAppService -> PSM: RC-06 Monaco 补全 -> CODE: 本文件
 *
 * Monaco Editor completion provider for the hwos Python API.
 * Registers a CompletionItemProvider for the Python language that provides
 * auto-complete suggestions for all hwos module functions.
 *
 * Supported namespaces: hwos.sensor, hwos.gpio, hwos.wifi, hwos.display,
 * hwos.notify, hwos.sleep, hwos.timer
 */

import type { Monaco } from '@monaco-editor/react';
import type { languages, IRange } from 'monaco-editor';

// ==================== Types ====================

/** Completion entry definition */
interface HwosCompletion {
  /** Label shown in the completion list */
  label: string;
  /** Text to insert when the completion is accepted */
  insertText: string;
  /** Detail description shown beside the label */
  detail: string;
  /** Documentation shown in the detail pane */
  documentation: string;
  /** Completion item kind */
  kind: 'Function' | 'Module';
}

// ==================== Completion Definitions ====================

/** All hwos module completions */
const HWOS_COMPLETIONS: HwosCompletion[] = [
  // hwos.sensor namespace
  {
    label: 'hwos.sensor.read',
    insertText: 'hwos.sensor.read(${1:type})',
    detail: '(type: str) -> dict',
    documentation: 'Read sensor data by type. Returns a dictionary of sensor readings.\nExample: hwos.sensor.read("temperature")',
    kind: 'Function',
  },
  {
    label: 'hwos.sensor.list',
    insertText: 'hwos.sensor.list()',
    detail: '() -> list[str]',
    documentation: 'List all available sensor types connected to the device.\nReturns a list of sensor type identifiers.',
    kind: 'Function',
  },

  // hwos.gpio namespace
  {
    label: 'hwos.gpio.set',
    insertText: 'hwos.gpio.set(${1:pin}, ${2:value})',
    detail: '(pin: int, value: int) -> None',
    documentation: 'Set a GPIO pin to HIGH (1) or LOW (0).\nExample: hwos.gpio.set(2, 1)  # Set GPIO 2 to HIGH',
    kind: 'Function',
  },
  {
    label: 'hwos.gpio.get',
    insertText: 'hwos.gpio.get(${1:pin})',
    detail: '(pin: int) -> int',
    documentation: 'Read the current value of a GPIO pin.\nReturns 0 (LOW) or 1 (HIGH).\nExample: value = hwos.gpio.get(4)',
    kind: 'Function',
  },

  // hwos.wifi namespace
  {
    label: 'hwos.wifi.status',
    insertText: 'hwos.wifi.status()',
    detail: '() -> dict',
    documentation: 'Get current WiFi connection status.\nReturns dict with keys: connected, ssid, ip, rssi.',
    kind: 'Function',
  },
  {
    label: 'hwos.wifi.scan',
    insertText: 'hwos.wifi.scan()',
    detail: '() -> list[dict]',
    documentation: 'Scan for available WiFi networks.\nReturns a list of dicts with keys: ssid, rssi, channel, security.',
    kind: 'Function',
  },

  // hwos.display namespace
  {
    label: 'hwos.display.show',
    insertText: 'hwos.display.show(${1:text})',
    detail: '(text: str) -> None',
    documentation: 'Display text on the OLED screen.\nSupports multi-line text with \\n.\nExample: hwos.display.show("Hello\\nWorld")',
    kind: 'Function',
  },

  // hwos top-level functions
  {
    label: 'hwos.notify',
    insertText: 'hwos.notify(${1:channel}, ${2:message})',
    detail: '(channel: str, message: str) -> bool',
    documentation: 'Send a notification through the specified channel.\nChannels: "telegram", "bark", "serverchan", "email", "webhook".\nReturns True on success.\nExample: hwos.notify("telegram", "Alert: temp > 35C")',
    kind: 'Function',
  },
  {
    label: 'hwos.sleep',
    insertText: 'hwos.sleep(${1:ms})',
    detail: '(ms: int) -> None',
    documentation: 'Delay execution for the specified number of milliseconds.\nExample: hwos.sleep(1000)  # Wait 1 second',
    kind: 'Function',
  },

  // hwos.timer namespace
  {
    label: 'hwos.timer.set',
    insertText: 'hwos.timer.set(${1:interval}, ${2:callback})',
    detail: '(interval: int, callback: callable) -> str',
    documentation: 'Set a periodic timer that calls the callback at the given interval (ms).\nReturns a timer ID that can be used to cancel.\nExample: hwos.timer.set(5000, read_sensors)',
    kind: 'Function',
  },
];

/** Top-level module completions (shown when typing "hwos.") */
const HWOS_MODULE_COMPLETIONS: HwosCompletion[] = [
  {
    label: 'sensor',
    insertText: 'sensor',
    detail: 'hwos.sensor module',
    documentation: 'Sensor reading and listing.\nMethods: read(type), list()',
    kind: 'Module',
  },
  {
    label: 'gpio',
    insertText: 'gpio',
    detail: 'hwos.gpio module',
    documentation: 'GPIO pin control.\nMethods: set(pin, value), get(pin)',
    kind: 'Module',
  },
  {
    label: 'wifi',
    insertText: 'wifi',
    detail: 'hwos.wifi module',
    documentation: 'WiFi connection management.\nMethods: status(), scan()',
    kind: 'Module',
  },
  {
    label: 'display',
    insertText: 'display',
    detail: 'hwos.display module',
    documentation: 'OLED display control.\nMethods: show(text)',
    kind: 'Module',
  },
  {
    label: 'timer',
    insertText: 'timer',
    detail: 'hwos.timer module',
    documentation: 'Periodic timer management.\nMethods: set(interval, callback)',
    kind: 'Module',
  },
  {
    label: 'notify',
    insertText: 'notify(${1:channel}, ${2:message})',
    detail: '(channel, message) -> bool',
    documentation: 'Send notification through a configured channel.',
    kind: 'Function',
  },
  {
    label: 'sleep',
    insertText: 'sleep(${1:ms})',
    detail: '(ms) -> None',
    documentation: 'Delay execution in milliseconds.',
    kind: 'Function',
  },
];

// ==================== Registration ====================

/** Track whether completions have already been registered to avoid duplicates */
let registered = false;

/**
 * Build a CompletionItem from an HwosCompletion definition.
 */
function buildSuggestion(item: HwosCompletion, displayLabel: string, displayInsert: string, range: IRange, monaco: Monaco): languages.CompletionItem {
  return {
    label: displayLabel,
    kind: item.kind === 'Module' ? monaco.languages.CompletionItemKind.Module : monaco.languages.CompletionItemKind.Function,
    insertText: displayInsert,
    insertTextRules: displayInsert.includes('$') ? monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet : undefined,
    detail: item.detail,
    documentation: item.documentation,
    range,
  };
}

/**
 * Register hwos API completion provider for the Python language in Monaco Editor.
 *
 * This function is idempotent: calling it multiple times will only register once.
 * Should be called in the Editor's onMount callback.
 *
 * @param monaco - The Monaco namespace instance from @monaco-editor/react
 */
export function registerHwosCompletions(monaco: Monaco): void {
  if (registered) return;
  registered = true;

  monaco.languages.registerCompletionItemProvider('python', {
    triggerCharacters: ['.'],

    provideCompletionItems(model, position) {
      const textUntilPosition = model.getValueInRange({
        startLineNumber: position.lineNumber,
        startColumn: 1,
        endLineNumber: position.lineNumber,
        endColumn: position.column,
      });

      const word = model.getWordUntilPosition(position);
      const range: IRange = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };

      const suggestions: languages.CompletionItem[] = [];

      // Context 1: typing after "hwos." -- provide module-level completions
      if (/hwos\.\s*$/.test(textUntilPosition)) {
        for (const item of HWOS_MODULE_COMPLETIONS) {
          suggestions.push(buildSuggestion(item, item.label, item.insertText, range, monaco));
        }
        return { suggestions };
      }

      // Context 2: typing after "hwos.sensor.", "hwos.gpio." etc. -- provide method completions
      const subModuleMatch = /hwos\.(\w+)\.\s*$/.exec(textUntilPosition);
      if (subModuleMatch) {
        const subModule = subModuleMatch[1];
        const prefix = `hwos.${subModule}.`;
        for (const item of HWOS_COMPLETIONS) {
          if (item.label.startsWith(prefix)) {
            const shortLabel = item.label.slice(prefix.length);
            const shortInsert = item.insertText.slice(prefix.length);
            suggestions.push(buildSuggestion(item, shortLabel, shortInsert, range, monaco));
          }
        }
        return { suggestions };
      }

      // Context 3: general typing -- provide full hwos.* completions when partially typing "hwos"
      if (/\bhwo?s?\.?$/.test(textUntilPosition) || word.word.startsWith('hwo')) {
        for (const item of HWOS_COMPLETIONS) {
          suggestions.push(buildSuggestion(item, item.label, item.insertText, range, monaco));
        }
      }

      return { suggestions };
    },
  });
}
