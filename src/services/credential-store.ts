/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - Credential Store
 * @mda CIM: UC-05 通知管理 → PIM: DS-08 → PSM: DB-05 凭证加密 → CODE: 本文件
 *
 * 通知渠道凭证的加密/解密存储服务。
 *
 * 加密策略（分层）：
 * 1. 首选 Electron safeStorage API（使用操作系统级密钥链/凭据管理器）
 * 2. 降级方案：AES-256-GCM + 机器派生密钥（基于 hostname + username + homedir）
 *
 * 存储格式：
 * - safeStorage:  "safe:<base64-encoded-encrypted-buffer>"
 * - AES fallback: "aes:<iv-hex>:<authTag-hex>:<ciphertext-hex>"
 *
 * 导出为单例，供 NotifyCenter 服务使用。
 */

import crypto from 'crypto';
import os from 'os';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const LOG_PREFIX = '[CredentialStore]';

/** AES-256-GCM 配置 */
const AES_ALGORITHM = 'aes-256-gcm';
const AES_IV_LENGTH = 12;
const AES_AUTH_TAG_LENGTH = 16;

// ---------------------------------------------------------------------------
// CredentialStore
// ---------------------------------------------------------------------------

/**
 * 凭证加密存储服务
 *
 * 为通知渠道（Telegram Bot Token, SMTP Password 等）提供加密/解密能力。
 * 优先使用 Electron safeStorage（OS 级密钥链），不可用时降级到 AES-256-GCM。
 */
class CredentialStore {
  /** 缓存的 AES 密钥（懒加载） */
  private aesKey: Buffer | null = null;

  /**
   * 检查加密功能是否可用
   *
   * @returns 始终返回 true（至少有 AES 降级方案可用）
   */
  isAvailable(): boolean {
    return true;
  }

  /**
   * 加密明文字符串
   *
   * @param plaintext - 待加密的明文（如 Bot Token、SMTP 密码）
   * @returns 加密后的字符串（带前缀标识加密方式）
   */
  encrypt(plaintext: string): string {
    if (!plaintext) return '';

    // 尝试 Electron safeStorage
    if (this.isSafeStorageAvailable()) {
      try {
        const safeStorage = this.getSafeStorage();
        const encrypted = safeStorage.encryptString(plaintext);
        return `safe:${encrypted.toString('base64')}`;
      } catch (error) {
        console.warn(`${LOG_PREFIX} safeStorage.encryptString failed, falling back to AES:`, error);
      }
    }

    // 降级到 AES-256-GCM
    return this.encryptAes(plaintext);
  }

  /**
   * 解密密文字符串
   *
   * @param ciphertext - 加密后的字符串（由 encrypt() 生成）
   * @returns 解密后的明文
   */
  decrypt(ciphertext: string): string {
    if (!ciphertext) return '';

    // safeStorage 加密格式
    if (ciphertext.startsWith('safe:')) {
      return this.decryptSafe(ciphertext.slice(5));
    }

    // AES-256-GCM 加密格式
    if (ciphertext.startsWith('aes:')) {
      return this.decryptAes(ciphertext.slice(4));
    }

    // 兼容旧格式（b64: / plain: / enc:）— 来自 AionUi 的 credentialCrypto
    if (ciphertext.startsWith('b64:')) {
      try {
        return Buffer.from(ciphertext.slice(4), 'base64').toString('utf-8');
      } catch {
        console.error(`${LOG_PREFIX} Failed to decode b64: format`);
        return '';
      }
    }

    if (ciphertext.startsWith('plain:')) {
      return ciphertext.slice(6);
    }

    // 无前缀：视为未加密明文（向后兼容）
    console.warn(`${LOG_PREFIX} Unrecognized format, returning as-is`);
    return ciphertext;
  }

  // -------------------------------------------------------------------------
  // Internal: Electron safeStorage
  // -------------------------------------------------------------------------

  /**
   * 检查 Electron safeStorage 是否可用
   *
   * safeStorage 仅在 Electron 主进程中可用，且需要 app ready 之后。
   */
  private isSafeStorageAvailable(): boolean {
    try {
      const safeStorage = this.getSafeStorage();
      return safeStorage.isEncryptionAvailable();
    } catch {
      return false;
    }
  }

  /**
   * 获取 Electron safeStorage 模块
   *
   * 使用动态 require 避免在非 Electron 环境中崩溃。
   */
  private getSafeStorage(): Electron.SafeStorage {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { safeStorage } = require('electron');
    return safeStorage;
  }

  /**
   * 解密 safeStorage 格式的密文
   */
  private decryptSafe(base64Cipher: string): string {
    try {
      const safeStorage = this.getSafeStorage();
      const buffer = Buffer.from(base64Cipher, 'base64');
      return safeStorage.decryptString(buffer);
    } catch (error) {
      console.error(`${LOG_PREFIX} safeStorage.decryptString failed:`, error);
      return '';
    }
  }

  // -------------------------------------------------------------------------
  // Internal: AES-256-GCM Fallback
  // -------------------------------------------------------------------------

  /**
   * 使用 AES-256-GCM 加密
   *
   * @returns "aes:<iv-hex>:<authTag-hex>:<ciphertext-hex>"
   */
  private encryptAes(plaintext: string): string {
    try {
      const key = this.deriveAesKey();
      const iv = crypto.randomBytes(AES_IV_LENGTH);
      const cipher = crypto.createCipheriv(AES_ALGORITHM, key, iv, {
        authTagLength: AES_AUTH_TAG_LENGTH,
      });

      let encrypted = cipher.update(plaintext, 'utf-8', 'hex');
      encrypted += cipher.final('hex');
      const authTag = cipher.getAuthTag();

      return `aes:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted}`;
    } catch (error) {
      console.error(`${LOG_PREFIX} AES encryption failed:`, error);
      // 最后的降级：Base64 编码（与 AionUi credentialCrypto 兼容）
      return `b64:${Buffer.from(plaintext, 'utf-8').toString('base64')}`;
    }
  }

  /**
   * 解密 AES-256-GCM 格式的密文
   *
   * @param payload - "iv-hex:authTag-hex:ciphertext-hex"
   */
  private decryptAes(payload: string): string {
    try {
      const parts = payload.split(':');
      if (parts.length !== 3) {
        console.error(`${LOG_PREFIX} Invalid AES payload format`);
        return '';
      }

      const [ivHex, authTagHex, ciphertextHex] = parts;
      const key = this.deriveAesKey();
      const iv = Buffer.from(ivHex, 'hex');
      const authTag = Buffer.from(authTagHex, 'hex');

      const decipher = crypto.createDecipheriv(AES_ALGORITHM, key, iv, {
        authTagLength: AES_AUTH_TAG_LENGTH,
      });
      decipher.setAuthTag(authTag);

      let decrypted = decipher.update(ciphertextHex, 'hex', 'utf-8');
      decrypted += decipher.final('utf-8');

      return decrypted;
    } catch (error) {
      console.error(`${LOG_PREFIX} AES decryption failed:`, error);
      return '';
    }
  }

  /**
   * 从机器特征派生 AES-256 密钥
   *
   * 使用 PBKDF2 从 hostname + username + homedir 组合派生，
   * 确保同一台机器上密钥一致，不同机器密钥不同。
   */
  private deriveAesKey(): Buffer {
    if (this.aesKey) {
      return this.aesKey;
    }

    const machineId = [os.hostname(), os.userInfo().username, os.homedir()].join('|');

    // 使用固定 salt（与机器绑定，不需要存储额外 salt）
    const salt = 'hw-studio-credential-store-v1';

    this.aesKey = crypto.pbkdf2Sync(machineId, salt, 100000, 32, 'sha256');
    return this.aesKey;
  }
}

// ---------------------------------------------------------------------------
// Singleton Export
// ---------------------------------------------------------------------------

/** 全局凭证存储单例 */
export const credentialStore = new CredentialStore();
