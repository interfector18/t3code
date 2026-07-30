import { mSource, msg } from "gt-react";
import type { MessageResolver } from "~/i18n/messages";

export function formatSessionExpiration(
  expiresAt: string | null,
  formatAbsolute: (value: string) => string,
  resolve: MessageResolver = mSource,
): string {
  return expiresAt === null
    ? resolve(msg({ context: "session expiration" })`Never`)
    : formatAbsolute(expiresAt);
}
