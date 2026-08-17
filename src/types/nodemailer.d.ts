declare module "nodemailer" {
  export interface TransportOptions {
    host?: string;
    port?: number;
    secure?: boolean;
    auth?: {
      user?: string;
      pass?: string;
    };
    pool?: boolean;
    maxConnections?: number;
  }

  export interface Transporter {
    sendMail(message: {
      to: string;
      from: string | { name: string; address: string };
      subject: string;
      text: string;
      html: string;
      messageId: string;
      headers: Record<string, string>;
    }): Promise<unknown>;
  }

  export function createTransport(options: TransportOptions): Transporter;

  const nodemailer: {
    createTransport: typeof createTransport;
  };

  export default nodemailer;
}
