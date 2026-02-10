/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import type Database from 'better-sqlite3';

/**
 * Migration script definition
 */
export interface IMigration {
  version: number; // Target version after this migration
  name: string; // Migration name for logging
  up: (db: Database.Database) => void; // Upgrade script
  down: (db: Database.Database) => void; // Downgrade script (for rollback)
}

/**
 * Migration v0 -> v1: Initial schema
 * This is handled by initSchema() in schema.ts
 */
const migration_v1: IMigration = {
  version: 1,
  name: 'Initial schema',
  up: (_db) => {
    // Already handled by initSchema()
    console.log('[Migration v1] Initial schema created by initSchema()');
  },
  down: (db) => {
    // Drop all tables (only core tables now)
    db.exec(`
      DROP TABLE IF EXISTS messages;
      DROP TABLE IF EXISTS conversations;
      DROP TABLE IF EXISTS users;
    `);
    console.log('[Migration v1] Rolled back: All tables dropped');
  },
};

/**
 * Migration v1 -> v2: Add indexes for better performance
 * Example of a schema change migration
 */
const migration_v2: IMigration = {
  version: 2,
  name: 'Add performance indexes',
  up: (db) => {
    db.exec(`
      -- Add composite index for conversation messages lookup
      CREATE INDEX IF NOT EXISTS idx_messages_conv_created_desc
        ON messages(conversation_id, created_at DESC);

      -- Add index for message search by type
      CREATE INDEX IF NOT EXISTS idx_messages_type_created
        ON messages(type, created_at DESC);

      -- Add index for user conversations lookup
      CREATE INDEX IF NOT EXISTS idx_conversations_user_type
        ON conversations(user_id, type);
    `);
    console.log('[Migration v2] Added performance indexes');
  },
  down: (db) => {
    db.exec(`
      DROP INDEX IF EXISTS idx_messages_conv_created_desc;
      DROP INDEX IF EXISTS idx_messages_type_created;
      DROP INDEX IF EXISTS idx_conversations_user_type;
    `);
    console.log('[Migration v2] Rolled back: Removed performance indexes');
  },
};

/**
 * Migration v2 -> v3: Add full-text search support [REMOVED]
 *
 * Note: FTS functionality has been removed as it's not currently needed.
 * Will be re-implemented when search functionality is added to the UI.
 */
const migration_v3: IMigration = {
  version: 3,
  name: 'Add full-text search (skipped)',
  up: (_db) => {
    // FTS removed - will be re-added when search functionality is implemented
    console.log('[Migration v3] FTS support skipped (removed, will be added back later)');
  },
  down: (db) => {
    // Clean up FTS table if it exists from older versions
    db.exec(`
      DROP TABLE IF EXISTS messages_fts;
    `);
    console.log('[Migration v3] Rolled back: Removed full-text search');
  },
};

/**
 * Migration v3 -> v4: Removed (user_preferences table no longer needed)
 */
const migration_v4: IMigration = {
  version: 4,
  name: 'Removed user_preferences table',
  up: (_db) => {
    // user_preferences table removed from schema
    console.log('[Migration v4] Skipped (user_preferences table removed)');
  },
  down: (_db) => {
    console.log('[Migration v4] Rolled back: No-op (user_preferences table removed)');
  },
};

/**
 * Migration v4 -> v5: Remove FTS table
 * Cleanup for FTS removal - ensures all databases have consistent schema
 */
const migration_v5: IMigration = {
  version: 5,
  name: 'Remove FTS table',
  up: (db) => {
    // Remove FTS table created by old v3 migration
    db.exec(`
      DROP TABLE IF EXISTS messages_fts;
    `);
    console.log('[Migration v5] Removed FTS table (cleanup for FTS removal)');
  },
  down: (_db) => {
    // If rolling back, we don't recreate FTS table (it's deprecated)
    console.log('[Migration v5] Rolled back: FTS table remains removed (deprecated feature)');
  },
};

/**
 * Migration v5 -> v6: Add jwt_secret column to users table
 * Store JWT secret per user for better security and management
 */
const migration_v6: IMigration = {
  version: 6,
  name: 'Add jwt_secret to users table',
  up: (db) => {
    // Check if jwt_secret column already exists
    const tableInfo = db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
    const hasJwtSecret = tableInfo.some((col) => col.name === 'jwt_secret');

    if (!hasJwtSecret) {
      // Add jwt_secret column to users table
      db.exec(`ALTER TABLE users ADD COLUMN jwt_secret TEXT;`);
      console.log('[Migration v6] Added jwt_secret column to users table');
    } else {
      console.log('[Migration v6] jwt_secret column already exists, skipping');
    }
  },
  down: (db) => {
    // SQLite doesn't support DROP COLUMN directly, need to recreate table
    db.exec(`
      CREATE TABLE users_backup AS SELECT id, username, email, password_hash, avatar_path, created_at, updated_at, last_login FROM users;
      DROP TABLE users;
      ALTER TABLE users_backup RENAME TO users;
      CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
      CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
    `);
    console.log('[Migration v6] Rolled back: Removed jwt_secret column from users table');
  },
};

/**
 * Migration v6 -> v7: Add Personal Assistant tables
 * Supports remote interaction through messaging platforms (Telegram, Slack, Discord)
 */
const migration_v7: IMigration = {
  version: 7,
  name: 'Add Personal Assistant tables',
  up: (db) => {
    // Assistant plugins configuration
    db.exec(`
      CREATE TABLE IF NOT EXISTS assistant_plugins (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL CHECK(type IN ('telegram', 'slack', 'discord')),
        name TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 0,
        config TEXT NOT NULL,
        status TEXT CHECK(status IN ('created', 'initializing', 'ready', 'starting', 'running', 'stopping', 'stopped', 'error')),
        last_connected INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_assistant_plugins_type ON assistant_plugins(type);
      CREATE INDEX IF NOT EXISTS idx_assistant_plugins_enabled ON assistant_plugins(enabled);
    `);

    // Authorized users whitelist
    db.exec(`
      CREATE TABLE IF NOT EXISTS assistant_users (
        id TEXT PRIMARY KEY,
        platform_user_id TEXT NOT NULL,
        platform_type TEXT NOT NULL,
        display_name TEXT,
        authorized_at INTEGER NOT NULL,
        last_active INTEGER,
        session_id TEXT,
        UNIQUE(platform_user_id, platform_type)
      );

      CREATE INDEX IF NOT EXISTS idx_assistant_users_platform ON assistant_users(platform_type, platform_user_id);
    `);

    // User sessions
    db.exec(`
      CREATE TABLE IF NOT EXISTS assistant_sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        agent_type TEXT NOT NULL CHECK(agent_type IN ('gemini', 'acp', 'codex')),
        conversation_id TEXT,
        workspace TEXT,
        created_at INTEGER NOT NULL,
        last_activity INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES assistant_users(id) ON DELETE CASCADE,
        FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE SET NULL
      );

      CREATE INDEX IF NOT EXISTS idx_assistant_sessions_user ON assistant_sessions(user_id);
      CREATE INDEX IF NOT EXISTS idx_assistant_sessions_conversation ON assistant_sessions(conversation_id);
    `);

    // Pending pairing requests
    db.exec(`
      CREATE TABLE IF NOT EXISTS assistant_pairing_codes (
        code TEXT PRIMARY KEY,
        platform_user_id TEXT NOT NULL,
        platform_type TEXT NOT NULL,
        display_name TEXT,
        requested_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected', 'expired'))
      );

      CREATE INDEX IF NOT EXISTS idx_assistant_pairing_expires ON assistant_pairing_codes(expires_at);
      CREATE INDEX IF NOT EXISTS idx_assistant_pairing_status ON assistant_pairing_codes(status);
    `);

    console.log('[Migration v7] Added Personal Assistant tables');
  },
  down: (db) => {
    db.exec(`
      DROP TABLE IF EXISTS assistant_pairing_codes;
      DROP TABLE IF EXISTS assistant_sessions;
      DROP TABLE IF EXISTS assistant_users;
      DROP TABLE IF EXISTS assistant_plugins;
    `);
    console.log('[Migration v7] Rolled back: Removed Personal Assistant tables');
  },
};

/**
 * Migration v7 -> v8: Add source column to conversations table
 * 为 conversations 表添加 source 列，标识会话来源
 */
const migration_v8: IMigration = {
  version: 8,
  name: 'Add source column to conversations',
  up: (db) => {
    // Add source column to conversations table
    db.exec(`
      ALTER TABLE conversations ADD COLUMN source TEXT CHECK(source IN ('aionui', 'telegram'));
    `);

    // Create index for efficient source-based queries
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_conversations_source ON conversations(source);
      CREATE INDEX IF NOT EXISTS idx_conversations_source_updated ON conversations(source, updated_at DESC);
    `);

    console.log('[Migration v8] Added source column to conversations table');
  },
  down: (db) => {
    // SQLite doesn't support DROP COLUMN directly, need to recreate table
    // For simplicity, just drop the indexes (column will remain)
    db.exec(`
      DROP INDEX IF EXISTS idx_conversations_source;
      DROP INDEX IF EXISTS idx_conversations_source_updated;
    `);
    console.log('[Migration v8] Rolled back: Removed source indexes');
  },
};

/**
 * @module HW Studio - Database Migration v9
 * @mda CIM: UC-01~UC-08 → PIM: DM-01/DM-02/DM-03/DM-06/DM-13/DM-15 → PSM: DB-01~DB-08 → CODE: 本文件
 */

/**
 * Migration v8 -> v9: HW Studio tables
 * 创建硬件开发助手所有新增表（DB-01 ~ DB-08）
 */
const migration_v9: IMigration = {
  version: 9,
  name: 'Add HW Studio tables',
  up: (db) => {
    // DB-01: devices（基座设备 - DM-01 BaseDevice）
    db.exec(`
      CREATE TABLE IF NOT EXISTS devices (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        model TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'discovered'
          CHECK(status IN ('discovered','online','offline')),
        ip_address TEXT,
        serial_port TEXT,
        firmware_version TEXT,
        connection_type TEXT
          CHECK(connection_type IN ('usb_serial','wifi_http')),
        active_solution_id TEXT REFERENCES solutions(id),
        free_memory INTEGER,
        cpu_freq INTEGER,
        uptime INTEGER,
        last_seen_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_devices_status ON devices(status);
    `);

    // DB-02: sensor_modules（传感器模块 - DM-02 SensorModule）
    db.exec(`
      CREATE TABLE IF NOT EXISTS sensor_modules (
        id TEXT PRIMARY KEY,
        device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
        mac_address TEXT NOT NULL UNIQUE,
        type TEXT NOT NULL,
        name TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'discovered'
          CHECK(status IN ('discovered','registered','online','offline')),
        battery INTEGER,
        last_seen_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_modules_device ON sensor_modules(device_id);
      CREATE INDEX IF NOT EXISTS idx_modules_status ON sensor_modules(status);
    `);

    // DB-03: sensor_data（传感器数据 - DM-03 SensorData）
    db.exec(`
      CREATE TABLE IF NOT EXISTS sensor_data (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        device_id TEXT NOT NULL REFERENCES devices(id),
        module_id TEXT REFERENCES sensor_modules(id),
        readings TEXT NOT NULL,
        quality TEXT DEFAULT 'normal'
          CHECK(quality IN ('normal','abnormal','expired')),
        timestamp INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_sdata_device_time ON sensor_data(device_id, timestamp);
      CREATE INDEX IF NOT EXISTS idx_sdata_module ON sensor_data(module_id);
      CREATE INDEX IF NOT EXISTS idx_sdata_timestamp ON sensor_data(timestamp);
    `);

    // DB-04: solutions（方案 - DM-06 Solution）
    db.exec(`
      CREATE TABLE IF NOT EXISTS solutions (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT,
        device_id TEXT NOT NULL REFERENCES devices(id),
        config TEXT NOT NULL,
        script TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'draft'
          CHECK(status IN ('draft','pushed','running')),
        created_by TEXT DEFAULT 'ai'
          CHECK(created_by IN ('ai','manual')),
        version INTEGER DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_solutions_device ON solutions(device_id);
      CREATE INDEX IF NOT EXISTS idx_solutions_status ON solutions(status);
    `);

    // DB-05: notification_channels（通知渠道 - DM-13 NotificationChannel）
    db.exec(`
      CREATE TABLE IF NOT EXISTS notification_channels (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL UNIQUE
          CHECK(type IN ('desktop','telegram','serverchan','bark','email','webhook')),
        name TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'not_configured'
          CHECK(status IN ('not_configured','configured','test_passed')),
        credentials TEXT,
        enabled INTEGER NOT NULL DEFAULT 0,
        last_test_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);

    // DB-06: notification_logs（通知日志）
    db.exec(`
      CREATE TABLE IF NOT EXISTS notification_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        channel_id TEXT NOT NULL REFERENCES notification_channels(id),
        channel_type TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        level TEXT NOT NULL CHECK(level IN ('info','warning','critical')),
        source TEXT,
        status TEXT NOT NULL CHECK(status IN ('sent','failed')),
        error_message TEXT,
        latency INTEGER,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_nlog_channel ON notification_logs(channel_id);
      CREATE INDEX IF NOT EXISTS idx_nlog_created ON notification_logs(created_at);
      CREATE INDEX IF NOT EXISTS idx_nlog_level ON notification_logs(level);
    `);

    // DB-07: smart_devices（智能设备 - DM-15 SmartDevice）
    db.exec(`
      CREATE TABLE IF NOT EXISTS smart_devices (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        protocol TEXT NOT NULL
          CHECK(protocol IN ('miio','mqtt','homeassistant','ssdp')),
        status TEXT NOT NULL DEFAULT 'discovered'
          CHECK(status IN ('discovered','registered','online','offline')),
        address TEXT NOT NULL,
        port INTEGER,
        model TEXT,
        token TEXT,
        capabilities TEXT,
        raw_discovery TEXT,
        discovered_at INTEGER NOT NULL,
        last_seen_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_smart_status ON smart_devices(status);
      CREATE INDEX IF NOT EXISTS idx_smart_protocol ON smart_devices(protocol);
    `);

    // DB-08: alert_history（告警历史）
    db.exec(`
      CREATE TABLE IF NOT EXISTS alert_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        device_id TEXT NOT NULL REFERENCES devices(id),
        rule_id TEXT,
        condition TEXT NOT NULL,
        trigger_value REAL,
        actions TEXT NOT NULL,
        results TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_alert_device ON alert_history(device_id);
      CREATE INDEX IF NOT EXISTS idx_alert_created ON alert_history(created_at);
    `);

    // Insert default notification channels (desktop enabled, others disabled)
    const now = Date.now();
    const insertChannel = db.prepare(`
      INSERT INTO notification_channels (id, type, name, status, enabled, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    insertChannel.run(crypto.randomUUID(), 'desktop', '桌面通知', 'test_passed', 1, now, now);
    insertChannel.run(crypto.randomUUID(), 'telegram', 'Telegram', 'not_configured', 0, now, now);
    insertChannel.run(crypto.randomUUID(), 'serverchan', '微信(Server酱)', 'not_configured', 0, now, now);
    insertChannel.run(crypto.randomUUID(), 'bark', 'Bark(iOS)', 'not_configured', 0, now, now);
    insertChannel.run(crypto.randomUUID(), 'email', '邮件', 'not_configured', 0, now, now);
    insertChannel.run(crypto.randomUUID(), 'webhook', 'Webhook', 'not_configured', 0, now, now);

    console.log('[Migration v9] Added HW Studio tables (DB-01 ~ DB-08) with default notification channels');
  },
  down: (db) => {
    // Drop tables in reverse dependency order
    db.exec(`
      DROP TABLE IF EXISTS alert_history;
      DROP TABLE IF EXISTS smart_devices;
      DROP TABLE IF EXISTS notification_logs;
      DROP TABLE IF EXISTS notification_channels;
      DROP TABLE IF EXISTS solutions;
      DROP TABLE IF EXISTS sensor_data;
      DROP TABLE IF EXISTS sensor_modules;
      DROP TABLE IF EXISTS devices;
    `);
    console.log('[Migration v9] Rolled back: Removed all HW Studio tables');
  },
};

/**
 * Migration v9 -> v10: Add unique index on devices.serial_port
 * 为 serial_port 添加唯一索引，优化按串口路径查询和防止重复注册
 */
const migration_v10: IMigration = {
  version: 10,
  name: 'Add device serial_port index',
  up: (db) => {
    // 为 serial_port 添加唯一索引（仅对非 NULL 值生效），优化按串口路径查询和去重
    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_devices_serial_port
        ON devices(serial_port) WHERE serial_port IS NOT NULL;
    `);
    console.log('[Migration v10] Added unique index on devices.serial_port');
  },
  down: (db) => {
    db.exec(`DROP INDEX IF EXISTS idx_devices_serial_port;`);
    console.log('[Migration v10] Rolled back: Removed serial_port index');
  },
};

/**
 * All migrations in order
 */
export const ALL_MIGRATIONS: IMigration[] = [migration_v1, migration_v2, migration_v3, migration_v4, migration_v5, migration_v6, migration_v7, migration_v8, migration_v9, migration_v10];

/**
 * Get migrations needed to upgrade from one version to another
 */
export function getMigrationsToRun(fromVersion: number, toVersion: number): IMigration[] {
  return ALL_MIGRATIONS.filter((m) => m.version > fromVersion && m.version <= toVersion).sort((a, b) => a.version - b.version);
}

/**
 * Get migrations needed to downgrade from one version to another
 */
export function getMigrationsToRollback(fromVersion: number, toVersion: number): IMigration[] {
  return ALL_MIGRATIONS.filter((m) => m.version > toVersion && m.version <= fromVersion).sort((a, b) => b.version - a.version);
}

/**
 * Run migrations in a transaction
 */
export function runMigrations(db: Database.Database, fromVersion: number, toVersion: number): void {
  if (fromVersion === toVersion) {
    console.log('[Migrations] Already at target version');
    return;
  }

  if (fromVersion > toVersion) {
    throw new Error(`[Migrations] Downgrade not supported in production. Use rollbackMigration() for testing only.`);
  }

  const migrations = getMigrationsToRun(fromVersion, toVersion);

  if (migrations.length === 0) {
    console.log(`[Migrations] No migrations needed from v${fromVersion} to v${toVersion}`);
    return;
  }

  console.log(`[Migrations] Running ${migrations.length} migrations from v${fromVersion} to v${toVersion}`);

  // Run all migrations in a single transaction
  const runAll = db.transaction(() => {
    for (const migration of migrations) {
      try {
        console.log(`[Migrations] Running migration v${migration.version}: ${migration.name}`);
        migration.up(db);

        console.log(`[Migrations] ✓ Migration v${migration.version} completed`);
      } catch (error) {
        console.error(`[Migrations] ✗ Migration v${migration.version} failed:`, error);
        throw error; // Transaction will rollback
      }
    }
  });

  try {
    runAll();
    console.log(`[Migrations] All migrations completed successfully`);
  } catch (error) {
    console.error('[Migrations] Migration failed, all changes rolled back:', error);
    throw error;
  }
}

/**
 * Rollback migrations (for testing/emergency use)
 * WARNING: This can cause data loss!
 */
export function rollbackMigrations(db: Database.Database, fromVersion: number, toVersion: number): void {
  if (fromVersion <= toVersion) {
    throw new Error('[Migrations] Cannot rollback to a higher or equal version');
  }

  const migrations = getMigrationsToRollback(fromVersion, toVersion);

  if (migrations.length === 0) {
    console.log(`[Migrations] No rollback needed from v${fromVersion} to v${toVersion}`);
    return;
  }

  console.log(`[Migrations] Rolling back ${migrations.length} migrations from v${fromVersion} to v${toVersion}`);
  console.warn('[Migrations] WARNING: This may cause data loss!');

  // Run all rollbacks in a single transaction
  const rollbackAll = db.transaction(() => {
    for (const migration of migrations) {
      try {
        console.log(`[Migrations] Rolling back migration v${migration.version}: ${migration.name}`);
        migration.down(db);

        console.log(`[Migrations] ✓ Rollback v${migration.version} completed`);
      } catch (error) {
        console.error(`[Migrations] ✗ Rollback v${migration.version} failed:`, error);
        throw error; // Transaction will rollback
      }
    }
  });

  try {
    rollbackAll();
    console.log(`[Migrations] All rollbacks completed successfully`);
  } catch (error) {
    console.error('[Migrations] Rollback failed:', error);
    throw error;
  }
}

/**
 * Get migration history
 * Now simplified - just returns the current version
 */
export function getMigrationHistory(db: Database.Database): Array<{ version: number; name: string; timestamp: number }> {
  const currentVersion = db.pragma('user_version', { simple: true }) as number;

  // Return a simple array with just the current version
  return [
    {
      version: currentVersion,
      name: `Current schema version`,
      timestamp: Date.now(),
    },
  ];
}

/**
 * Check if a specific migration has been applied
 * Now simplified - checks if current version >= target version
 */
export function isMigrationApplied(db: Database.Database, version: number): boolean {
  const currentVersion = db.pragma('user_version', { simple: true }) as number;
  return currentVersion >= version;
}
