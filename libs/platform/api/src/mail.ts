/** The Nest token for the mail service; the app provides the implementation. */
export const MAIL = Symbol("mail");

export interface Message {
  to: string;
  subject: string;
  text: string;
}

export interface MailService {
  send(message: Message): Promise<void>;
  close(): void;
}
