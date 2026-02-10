declare module '@xterm/headless/lib-headless/xterm-headless.js';
declare module 'diff';
declare module 'usb-detection' {
  interface Device {
    deviceName: string;
    manufacturer: string;
    serialNumber: string;
    deviceAddress: number;
    vendorId: number;
    productId: number;
  }
  function startMonitoring(): void;
  function stopMonitoring(): void;
  function on(event: 'add' | 'remove' | 'change', callback: (device: Device) => void): void;
}

/**
 * miio - Xiaomi Mi Smart Home device library
 * Optional dependency for LanDiscovery and SmartHomeBridge services.
 */
declare module 'miio' {
  interface MiioDevice {
    id?: string;
    address?: string;
    port?: number;
    model?: string;
    token?: string;
    properties: Record<string, unknown>;
    call(method: string, params: unknown[]): Promise<unknown>;
    destroy(): void;
    [key: string]: unknown;
  }

  interface MiioBrowser {
    on(event: 'available', callback: (device: MiioDevice) => void): void;
    on(event: 'unavailable', callback: (device: MiioDevice) => void): void;
    on(event: 'error', callback: (err: Error) => void): void;
    destroy(): void;
  }

  function browse(options?: { cacheTime?: number }): MiioBrowser;
  function device(options: { address: string; token?: string }): Promise<MiioDevice>;
}

/**
 * mqtt - MQTT client library
 * Optional dependency for LanDiscovery and SmartHomeBridge services.
 */
declare module 'mqtt' {
  interface MqttClient {
    on(event: 'connect', callback: () => void): void;
    on(event: 'message', callback: (topic: string, payload: Buffer) => void): void;
    on(event: 'error', callback: (err: Error) => void): void;
    on(event: string, callback: (...args: unknown[]) => void): void;
    subscribe(topic: string, callback?: (err?: Error) => void): void;
    publish(topic: string, payload: string, callback?: (err?: Error) => void): void;
    end(force?: boolean): void;
    connected: boolean;
  }

  interface ConnectOptions {
    connectTimeout?: number;
    reconnectPeriod?: number;
  }

  function connect(url: string, options?: ConnectOptions): MqttClient;
}

/**
 * node-ssdp - SSDP (Simple Service Discovery Protocol) library
 * Optional dependency for LanDiscovery service.
 */
declare module 'node-ssdp' {
  class Client {
    constructor();
    on(event: 'response', callback: (headers: Record<string, unknown>, statusCode: number, rinfo: { address: string; port: number }) => void): void;
    on(event: string, callback: (...args: unknown[]) => void): void;
    search(serviceType: string): void;
    stop(): void;
  }
}

/**
 * nodemailer - Email sending library
 * Optional dependency for NotifyCenter service.
 */
declare module 'nodemailer' {
  interface TransportOptions {
    host?: string;
    port?: number;
    secure?: boolean;
    auth?: { user: string; pass: string };
    [key: string]: unknown;
  }

  interface MailOptions {
    from?: string;
    to?: string;
    subject?: string;
    text?: string;
    html?: string;
    [key: string]: unknown;
  }

  interface SentMessageInfo {
    messageId: string;
    [key: string]: unknown;
  }

  interface Transporter {
    sendMail(mailOptions: MailOptions): Promise<SentMessageInfo>;
    close(): void;
  }

  function createTransport(options: TransportOptions): Transporter;
}
