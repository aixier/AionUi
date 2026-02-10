/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @module HW Studio - NotifyCenter Service
 * @mda CIM: UC-05/UC-08 通知管理 → PIM: DS-08 NotificationDispatchService → PSM: NS-08 NotifyCenter → CODE: 本文件
 *
 * 多渠道通知中心服务，负责通知的配置、测试、发送和日志记录。
 *
 * 支持的通知渠道：
 * | 渠道       | 传输方式            | 库/API                   |
 * |-----------|--------------------|-----------------------|
 * | desktop   | Electron Notification API | electron Notification  |
 * | telegram  | HTTPS              | fetch (Telegram Bot API) |
 * | serverchan| HTTPS              | fetch (Server酱 API)     |
 * | bark      | HTTPS              | fetch (Bark API)        |
 * | email     | SMTP               | nodemailer (动态导入)    |
 * | webhook   | HTTPS              | fetch (自定义)           |
 *
 * 核心功能：
 * - 每个渠道独立 enable/disable、configure、test、send
 * - 发送冷却时间（per-channel，可配置，防止通知风暴）
 * - 失败自动重试（最多 3 次，指数退避）
 * - 所有发送记录写入 notification_logs 表
 *
 * 依赖：
 * - database（外部，由 AionUi 在服务注册前已初始化）
 * - credential-store: 凭证加密/解密
 */

import type { IService } from './types';
import { credentialStore } from './credential-store';
import { getDatabase } from '@process/database';
import type { ChannelType, NotifyListResponse, ConfigureRequest, ConfigureResponse, TestRequest, TestResponse, ToggleRequest } from '@/common/hwTypes';
import type { INotificationChannelRow, INotificationLogRow } from '@process/database/types';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const LOG_PREFIX = '[NotifyCenter]';

/** 最大重试次数 */
const MAX_RETRIES = 3;

/** 基础退避时间 (ms)，实际退避 = BASE * 2^attempt */
const RETRY_BASE_DELAY_MS = 1000;

/** 默认冷却时间 (ms)：同一渠道两次通知之间的最小间隔 */
const DEFAULT_COOLDOWN_MS = 30000;

/** 渠道类型到数据库 type 值的映射 */
const CHANNEL_TYPE_MAP: Record<ChannelType, INotificationChannelRow['type']> = {
  DESKTOP: 'desktop',
  TELEGRAM: 'telegram',
  SERVERCHAN: 'serverchan',
  BARK: 'bark',
  EMAIL: 'email',
  WEBHOOK: 'webhook',
};

/** 数据库 type 值到渠道类型的反向映射 */
const DB_TYPE_TO_CHANNEL: Record<INotificationChannelRow['type'], ChannelType> = {
  desktop: 'DESKTOP',
  telegram: 'TELEGRAM',
  serverchan: 'SERVERCHAN',
  bark: 'BARK',
  email: 'EMAIL',
  webhook: 'WEBHOOK',
};

// ---------------------------------------------------------------------------
// Internal Types
// ---------------------------------------------------------------------------

/** 通知消息 */
interface NotifyMessage {
  title: string;
  body: string;
  level: 'info' | 'warning' | 'critical';
  source?: string;
}

/** 单次发送结果 */
interface SendResult {
  success: boolean;
  latency: number;
  error?: string;
}

/** 已解密的渠道凭证（内部使用） */
interface ChannelCredentials {
  // Telegram
  botToken?: string;
  chatId?: string;
  // Server酱
  sendKey?: string;
  // Bark
  deviceKey?: string;
  serverUrl?: string;
  // Email
  smtpHost?: string;
  smtpPort?: number;
  smtpUser?: string;
  smtpPass?: string;
  recipient?: string;
  // Webhook
  url?: string;
  headers?: Record<string, string>;
}

// ---------------------------------------------------------------------------
// NotifyCenter Service
// ---------------------------------------------------------------------------

/**
 * 多渠道通知中心服务
 *
 * 实现 IService 接口，由 ServiceRegistry 统一管理生命周期。
 * 通知渠道配置持久化在 notification_channels 表，
 * 发送日志记录在 notification_logs 表。
 */
export class NotifyCenter implements IService {
  readonly name = 'notify-center';
  readonly dependencies: readonly string[] = [];

  /** 每个渠道的上次发送时间（用于冷却时间控制） */
  private lastSendTime = new Map<string, number>();

  /** 每个渠道的冷却时间配置 (ms) */
  private cooldowns = new Map<string, number>();

  /** 服务是否已初始化 */
  private initialized = false;

  // -------------------------------------------------------------------------
  // IService Lifecycle
  // -------------------------------------------------------------------------

  /**
   * 初始化通知中心服务
   *
   * 从数据库加载渠道配置，初始化冷却时间。
   */
  async initialize(): Promise<void> {
    if (this.initialized) {
      console.warn(`${LOG_PREFIX} Already initialized, skipping`);
      return;
    }

    console.log(`${LOG_PREFIX} Initializing notify center...`);

    // 为所有渠道设置默认冷却时间
    for (const dbType of Object.keys(DB_TYPE_TO_CHANNEL)) {
      this.cooldowns.set(dbType, DEFAULT_COOLDOWN_MS);
    }

    this.initialized = true;
    console.log(`${LOG_PREFIX} Initialized successfully`);
  }

  /**
   * 关闭通知中心服务
   *
   * 清理内部状态。
   */
  async shutdown(): Promise<void> {
    console.log(`${LOG_PREFIX} Shutting down...`);

    this.lastSendTime.clear();
    this.cooldowns.clear();
    this.initialized = false;

    console.log(`${LOG_PREFIX} Shut down successfully`);
  }

  // -------------------------------------------------------------------------
  // Public API: Channel Management
  // -------------------------------------------------------------------------

  /**
   * 获取所有通知渠道列表
   *
   * 从 notification_channels 表读取所有渠道状态，
   * 返回 IPC-11 hw.notify.list 响应格式。
   *
   * @returns 渠道列表响应
   */
  getChannels(): NotifyListResponse {
    try {
      const rows = this.getAllChannelRows();
      return {
        channels: rows.map((row) => ({
          type: DB_TYPE_TO_CHANNEL[row.type] ?? ('DESKTOP' as ChannelType),
          name: row.name,
          status: row.status,
          enabled: row.enabled === 1,
          lastTestAt: row.last_test_at ?? undefined,
        })),
      };
    } catch (error) {
      console.error(`${LOG_PREFIX} Failed to get channels:`, error);
      return { channels: [] };
    }
  }

  /**
   * 配置通知渠道
   *
   * 加密凭证后存入 notification_channels 表。
   * 配置成功后渠道状态变为 'configured'。
   *
   * @param request - 配置请求（渠道类型 + 凭证）
   * @returns 配置响应
   */
  configure(request: ConfigureRequest): ConfigureResponse {
    try {
      const dbType = CHANNEL_TYPE_MAP[request.channelType];
      if (!dbType) {
        return { success: false, error: `Unknown channel type: ${request.channelType}` };
      }

      const row = this.getChannelRowByType(dbType);
      if (!row) {
        return { success: false, error: `Channel not found: ${request.channelType}` };
      }

      // 加密凭证
      const credentials: ChannelCredentials = { ...request.config };
      const encryptedJson = credentialStore.encrypt(JSON.stringify(credentials));

      // 更新数据库
      const now = Date.now();
      const rawDb = this.getRawDb();
      rawDb
        .prepare(
          `UPDATE notification_channels
         SET credentials = ?, status = 'configured', updated_at = ?
         WHERE id = ?`
        )
        .run(encryptedJson, now, row.id);

      console.log(`${LOG_PREFIX} Channel ${request.channelType} configured successfully`);
      return { success: true };
    } catch (error: any) {
      console.error(`${LOG_PREFIX} Failed to configure channel:`, error);
      return { success: false, error: error.message ?? 'Configuration failed' };
    }
  }

  /**
   * 测试通知渠道
   *
   * 发送一条测试通知，验证渠道配置是否正确。
   * 测试成功后渠道状态变为 'test_passed'。
   *
   * @param request - 测试请求（渠道类型）
   * @returns 测试响应（含延迟时间）
   */
  async test(request: TestRequest): Promise<TestResponse> {
    try {
      const dbType = CHANNEL_TYPE_MAP[request.channelType];
      if (!dbType) {
        return { success: false, error: `Unknown channel type: ${request.channelType}` };
      }

      const row = this.getChannelRowByType(dbType);
      if (!row) {
        return { success: false, error: `Channel not found: ${request.channelType}` };
      }

      if (row.status === 'not_configured' && dbType !== 'desktop') {
        return { success: false, error: 'Channel is not configured yet' };
      }

      // 发送测试消息
      const testMessage: NotifyMessage = {
        title: 'HW Studio Test',
        body: `This is a test notification from HW Studio. Channel: ${row.name}`,
        level: 'info',
        source: 'test',
      };

      const startTime = Date.now();
      const result = await this.sendToChannel(dbType, testMessage, row);
      const latency = Date.now() - startTime;

      if (result.success) {
        // 更新渠道状态为 test_passed
        const now = Date.now();
        const rawDb = this.getRawDb();
        rawDb
          .prepare(
            `UPDATE notification_channels
           SET status = 'test_passed', last_test_at = ?, updated_at = ?
           WHERE id = ?`
          )
          .run(now, now, row.id);
      }

      return {
        success: result.success,
        latency,
        error: result.error,
      };
    } catch (error: any) {
      console.error(`${LOG_PREFIX} Test failed:`, error);
      return { success: false, error: error.message ?? 'Test failed' };
    }
  }

  /**
   * 启用/禁用通知渠道
   *
   * @param request - 切换请求（渠道类型 + 启用状态）
   */
  toggle(request: ToggleRequest): void {
    try {
      const dbType = CHANNEL_TYPE_MAP[request.channelType];
      if (!dbType) {
        console.error(`${LOG_PREFIX} Unknown channel type: ${request.channelType}`);
        return;
      }

      const now = Date.now();
      const rawDb = this.getRawDb();
      rawDb
        .prepare(
          `UPDATE notification_channels
         SET enabled = ?, updated_at = ?
         WHERE type = ?`
        )
        .run(request.enabled ? 1 : 0, now, dbType);

      console.log(`${LOG_PREFIX} Channel ${request.channelType} ${request.enabled ? 'enabled' : 'disabled'}`);
    } catch (error) {
      console.error(`${LOG_PREFIX} Failed to toggle channel:`, error);
    }
  }

  // -------------------------------------------------------------------------
  // Public API: Sending Notifications
  // -------------------------------------------------------------------------

  /**
   * 向指定渠道发送通知（带冷却时间和重试）
   *
   * 发送前检查冷却时间，发送后记录日志到 notification_logs 表。
   * 失败时自动重试（最多 MAX_RETRIES 次，指数退避）。
   *
   * @param channelType - 目标渠道类型
   * @param message - 通知消息
   * @returns 发送结果
   */
  async sendTo(channelType: ChannelType, message: NotifyMessage): Promise<SendResult> {
    const dbType = CHANNEL_TYPE_MAP[channelType];
    if (!dbType) {
      return { success: false, latency: 0, error: `Unknown channel type: ${channelType}` };
    }

    const row = this.getChannelRowByType(dbType);
    if (!row) {
      return { success: false, latency: 0, error: `Channel not found: ${channelType}` };
    }

    if (row.enabled !== 1) {
      return { success: false, latency: 0, error: `Channel ${channelType} is disabled` };
    }

    // 检查冷却时间
    const lastSend = this.lastSendTime.get(dbType) ?? 0;
    const cooldown = this.cooldowns.get(dbType) ?? DEFAULT_COOLDOWN_MS;
    const elapsed = Date.now() - lastSend;
    if (elapsed < cooldown) {
      const remaining = Math.ceil((cooldown - elapsed) / 1000);
      return {
        success: false,
        latency: 0,
        error: `Channel ${channelType} is in cooldown (${remaining}s remaining)`,
      };
    }

    // 带重试的发送
    const startTime = Date.now();
    let lastError = '';

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      if (attempt > 0) {
        // 指数退避等待
        const delay = RETRY_BASE_DELAY_MS * Math.pow(2, attempt - 1);
        console.log(`${LOG_PREFIX} Retry ${attempt}/${MAX_RETRIES} for ${channelType} in ${delay}ms`);
        await this.sleep(delay);
      }

      const result = await this.sendToChannel(dbType, message, row);

      if (result.success) {
        const latency = Date.now() - startTime;
        this.lastSendTime.set(dbType, Date.now());
        this.logNotification(row, message, 'sent', latency);
        return { success: true, latency };
      }

      lastError = result.error ?? 'Unknown error';
      console.warn(`${LOG_PREFIX} Send attempt ${attempt + 1} failed for ${channelType}: ${lastError}`);
    }

    // 所有重试都失败
    const totalLatency = Date.now() - startTime;
    this.logNotification(row, message, 'failed', totalLatency, lastError);
    return { success: false, latency: totalLatency, error: lastError };
  }

  /**
   * 向所有已启用渠道广播通知
   *
   * 用于告警事件触发时同时通知所有渠道。
   *
   * @param message - 通知消息
   * @returns 各渠道的发送结果
   */
  async dispatch(message: NotifyMessage): Promise<SendResult[]> {
    const rows = this.getAllChannelRows();
    const enabledRows = rows.filter((r) => r.enabled === 1);

    if (enabledRows.length === 0) {
      console.warn(`${LOG_PREFIX} No enabled channels for dispatch`);
      return [];
    }

    const results = await Promise.allSettled(
      enabledRows.map((row) => {
        const channelType = DB_TYPE_TO_CHANNEL[row.type];
        return channelType ? this.sendTo(channelType, message) : Promise.resolve({ success: false, latency: 0, error: 'Unknown type' } as SendResult);
      })
    );

    return results.map((r) => (r.status === 'fulfilled' ? r.value : { success: false, latency: 0, error: 'Dispatch failed' }));
  }

  /**
   * 设置渠道的冷却时间
   *
   * @param channelType - 渠道类型
   * @param cooldownMs - 冷却时间 (ms)
   */
  setCooldown(channelType: ChannelType, cooldownMs: number): void {
    const dbType = CHANNEL_TYPE_MAP[channelType];
    if (dbType) {
      this.cooldowns.set(dbType, cooldownMs);
    }
  }

  // -------------------------------------------------------------------------
  // Internal: Channel Send Dispatching
  // -------------------------------------------------------------------------

  /**
   * 向指定渠道发送单条通知（不含重试逻辑）
   */
  private async sendToChannel(dbType: INotificationChannelRow['type'], message: NotifyMessage, row: INotificationChannelRow): Promise<SendResult> {
    const startTime = Date.now();

    try {
      // 解密凭证
      const credentials = this.decryptCredentials(row.credentials);

      switch (dbType) {
        case 'desktop':
          return await this.sendDesktop(message);
        case 'telegram':
          return await this.sendTelegram(message, credentials);
        case 'serverchan':
          return await this.sendServerChan(message, credentials);
        case 'bark':
          return await this.sendBark(message, credentials);
        case 'email':
          return await this.sendEmail(message, credentials);
        case 'webhook':
          return await this.sendWebhook(message, credentials);
        default:
          return { success: false, latency: 0, error: `Unsupported channel: ${dbType}` };
      }
    } catch (error: any) {
      const latency = Date.now() - startTime;
      return { success: false, latency, error: error.message ?? 'Send failed' };
    }
  }

  // -------------------------------------------------------------------------
  // Internal: Channel Adapters
  // -------------------------------------------------------------------------

  /**
   * 桌面通知（Electron Notification API）
   */
  private async sendDesktop(message: NotifyMessage): Promise<SendResult> {
    const startTime = Date.now();

    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { Notification } = require('electron');

      if (!Notification.isSupported()) {
        return { success: false, latency: 0, error: 'Desktop notifications not supported' };
      }

      const notification = new Notification({
        title: message.title,
        body: message.body,
        urgency: message.level === 'critical' ? 'critical' : 'normal',
      });

      notification.show();
      return { success: true, latency: Date.now() - startTime };
    } catch (error: any) {
      return { success: false, latency: Date.now() - startTime, error: error.message };
    }
  }

  /**
   * Telegram Bot 通知
   *
   * 使用 Telegram Bot API (sendMessage) 直接发送。
   * https://core.telegram.org/bots/api#sendmessage
   */
  private async sendTelegram(message: NotifyMessage, credentials: ChannelCredentials): Promise<SendResult> {
    const startTime = Date.now();

    if (!credentials.botToken || !credentials.chatId) {
      return { success: false, latency: 0, error: 'Telegram: missing botToken or chatId' };
    }

    try {
      const text = `*${this.escapeMarkdown(message.title)}*\n${this.escapeMarkdown(message.body)}`;
      const url = `https://api.telegram.org/bot${credentials.botToken}/sendMessage`;

      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: credentials.chatId,
          text,
          parse_mode: 'MarkdownV2',
        }),
      });

      if (!response.ok) {
        const body = await response.text();
        return { success: false, latency: Date.now() - startTime, error: `Telegram API error: ${response.status} ${body}` };
      }

      return { success: true, latency: Date.now() - startTime };
    } catch (error: any) {
      return { success: false, latency: Date.now() - startTime, error: error.message };
    }
  }

  /**
   * Server酱通知
   *
   * https://sctapi.ftqq.com/{sendKey}.send
   */
  private async sendServerChan(message: NotifyMessage, credentials: ChannelCredentials): Promise<SendResult> {
    const startTime = Date.now();

    if (!credentials.sendKey) {
      return { success: false, latency: 0, error: 'ServerChan: missing sendKey' };
    }

    try {
      const url = `https://sctapi.ftqq.com/${credentials.sendKey}.send`;

      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: message.title,
          desp: message.body,
        }),
      });

      if (!response.ok) {
        const body = await response.text();
        return { success: false, latency: Date.now() - startTime, error: `ServerChan API error: ${response.status} ${body}` };
      }

      return { success: true, latency: Date.now() - startTime };
    } catch (error: any) {
      return { success: false, latency: Date.now() - startTime, error: error.message };
    }
  }

  /**
   * Bark 通知 (iOS)
   *
   * POST {serverUrl}/{deviceKey}/{title}/{body}
   * 默认服务器: https://api.day.app
   */
  private async sendBark(message: NotifyMessage, credentials: ChannelCredentials): Promise<SendResult> {
    const startTime = Date.now();

    if (!credentials.deviceKey) {
      return { success: false, latency: 0, error: 'Bark: missing deviceKey' };
    }

    try {
      const serverUrl = credentials.serverUrl || 'https://api.day.app';
      const url = `${serverUrl}/${credentials.deviceKey}`;

      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: message.title,
          body: message.body,
          level: message.level === 'critical' ? 'timeSensitive' : 'active',
        }),
      });

      if (!response.ok) {
        const body = await response.text();
        return { success: false, latency: Date.now() - startTime, error: `Bark API error: ${response.status} ${body}` };
      }

      return { success: true, latency: Date.now() - startTime };
    } catch (error: any) {
      return { success: false, latency: Date.now() - startTime, error: error.message };
    }
  }

  /**
   * 邮件通知 (SMTP via nodemailer)
   *
   * nodemailer 是可选依赖，使用动态导入。
   * 如果未安装 nodemailer，返回友好的错误信息。
   */
  private async sendEmail(message: NotifyMessage, credentials: ChannelCredentials): Promise<SendResult> {
    const startTime = Date.now();

    if (!credentials.smtpHost || !credentials.smtpUser || !credentials.recipient) {
      return { success: false, latency: 0, error: 'Email: missing SMTP configuration' };
    }

    try {
      // 动态导入 nodemailer（可能未安装）
      let nodemailer: any;
      try {
        nodemailer = await import('nodemailer');
      } catch {
        return {
          success: false,
          latency: 0,
          error: 'Email: nodemailer is not installed. Run `npm install nodemailer` to enable email notifications.',
        };
      }

      const transporter = nodemailer.createTransport({
        host: credentials.smtpHost,
        port: credentials.smtpPort ?? 587,
        secure: (credentials.smtpPort ?? 587) === 465,
        auth: {
          user: credentials.smtpUser,
          pass: credentials.smtpPass,
        },
      });

      await transporter.sendMail({
        from: credentials.smtpUser,
        to: credentials.recipient,
        subject: `[HW Studio] ${message.title}`,
        text: message.body,
        html: `<h3>${this.escapeHtml(message.title)}</h3><p>${this.escapeHtml(message.body)}</p>`,
      });

      return { success: true, latency: Date.now() - startTime };
    } catch (error: any) {
      return { success: false, latency: Date.now() - startTime, error: error.message };
    }
  }

  /**
   * Webhook 通知
   *
   * HTTP POST 到自定义 URL，支持自定义 Headers。
   */
  private async sendWebhook(message: NotifyMessage, credentials: ChannelCredentials): Promise<SendResult> {
    const startTime = Date.now();

    if (!credentials.url) {
      return { success: false, latency: 0, error: 'Webhook: missing URL' };
    }

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(credentials.headers ?? {}),
      };

      const response = await fetch(credentials.url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          title: message.title,
          body: message.body,
          level: message.level,
          source: message.source,
          timestamp: Date.now(),
        }),
      });

      if (!response.ok) {
        const body = await response.text();
        return { success: false, latency: Date.now() - startTime, error: `Webhook error: ${response.status} ${body}` };
      }

      return { success: true, latency: Date.now() - startTime };
    } catch (error: any) {
      return { success: false, latency: Date.now() - startTime, error: error.message };
    }
  }

  // -------------------------------------------------------------------------
  // Internal: Database Access
  // -------------------------------------------------------------------------

  /**
   * 获取底层 better-sqlite3 Database 实例
   *
   * AionUIDatabase 的 db 属性是 private 的，通过类型断言访问。
   * 这是 HW Studio 服务层的标准模式（与 DataCleaner 一致）。
   */
  private getRawDb(): any {
    const db = getDatabase();
    const rawDb = (db as any).db;
    if (!rawDb || typeof rawDb.prepare !== 'function') {
      throw new Error('Cannot access raw database');
    }
    return rawDb;
  }

  /**
   * 获取所有通知渠道行
   */
  private getAllChannelRows(): INotificationChannelRow[] {
    const rawDb = this.getRawDb();
    return rawDb.prepare('SELECT * FROM notification_channels ORDER BY created_at ASC').all() as INotificationChannelRow[];
  }

  /**
   * 按渠道类型获取通知渠道行
   */
  private getChannelRowByType(dbType: INotificationChannelRow['type']): INotificationChannelRow | null {
    const rawDb = this.getRawDb();
    const row = rawDb.prepare('SELECT * FROM notification_channels WHERE type = ?').get(dbType) as INotificationChannelRow | undefined;
    return row ?? null;
  }

  /**
   * 解密渠道凭证
   */
  private decryptCredentials(encrypted: string | null | undefined): ChannelCredentials {
    if (!encrypted) return {};

    try {
      const json = credentialStore.decrypt(encrypted);
      return JSON.parse(json) as ChannelCredentials;
    } catch (error) {
      console.error(`${LOG_PREFIX} Failed to decrypt credentials:`, error);
      return {};
    }
  }

  /**
   * 记录通知发送日志到 notification_logs 表
   */
  private logNotification(channel: INotificationChannelRow, message: NotifyMessage, status: 'sent' | 'failed', latency: number, errorMessage?: string): void {
    try {
      const rawDb = this.getRawDb();
      rawDb
        .prepare(
          `INSERT INTO notification_logs
         (channel_id, channel_type, title, body, level, source, status, error_message, latency, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(channel.id, channel.type, message.title, message.body, message.level, message.source ?? null, status, errorMessage ?? null, latency, Date.now());
    } catch (error) {
      console.error(`${LOG_PREFIX} Failed to log notification:`, error);
    }
  }

  // -------------------------------------------------------------------------
  // Internal: Utility
  // -------------------------------------------------------------------------

  /**
   * 异步等待指定时间
   */
  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * 转义 Telegram MarkdownV2 特殊字符
   */
  private escapeMarkdown(text: string): string {
    // eslint-disable-next-line no-useless-escape
    return text.replace(/([_*\[\]()~`>#+\-=|{}.!\\])/g, '\\$1');
  }

  /**
   * 转义 HTML 特殊字符（用于邮件内容）
   */
  private escapeHtml(text: string): string {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
}
