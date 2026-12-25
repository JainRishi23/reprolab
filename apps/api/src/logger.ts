/**
 * Small JSON logger.
 *
 * Rule: log event names, ids and status codes only. Never log request
 * headers, request bodies, tokens or connection strings. The call sites keep
 * that rule; this file only does the formatting.
 */
type Fields = Record<string, string | number | boolean | null | undefined>;

function write(level: 'info' | 'warn' | 'error', event: string, fields: Fields): void {
  const line = JSON.stringify({ level, event, time: new Date().toISOString(), ...fields });
  if (level === 'error') console.error(line);
  else console.log(line);
}

export interface Logger {
  info(event: string, fields?: Fields): void;
  warn(event: string, fields?: Fields): void;
  error(event: string, fields?: Fields): void;
}

export const consoleLogger: Logger = {
  info: (event, fields = {}) => {
    write('info', event, fields);
  },
  warn: (event, fields = {}) => {
    write('warn', event, fields);
  },
  error: (event, fields = {}) => {
    write('error', event, fields);
  },
};

export const silentLogger: Logger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};
