import { isTauri, logWrite, type LogLevel } from "@/services/tauriBridge";

function serializeArg(arg: unknown): string {
  if (arg instanceof Error) {
    return `${arg.name}: ${arg.message}${arg.stack ? `\n${arg.stack}` : ""}`;
  }
  if (typeof arg === "string") return arg;
  if (typeof arg === "number" || typeof arg === "boolean" || arg == null) {
    return String(arg);
  }
  try {
    return JSON.stringify(arg);
  } catch {
    return String(arg);
  }
}

function formatDetails(details?: unknown): string | undefined {
  if (details === undefined || details === null) return undefined;
  const text = serializeArg(details);
  return text.length > 4000 ? `${text.slice(0, 4000)}…[tronqué]` : text;
}

export const logger = {
  debug(target: string, message: string, details?: unknown) {
    void logWrite("DEBUG", `ui::${target}`, message, formatDetails(details));
  },
  info(target: string, message: string, details?: unknown) {
    void logWrite("INFO", `ui::${target}`, message, formatDetails(details));
  },
  warn(target: string, message: string, details?: unknown) {
    void logWrite("WARN", `ui::${target}`, message, formatDetails(details));
  },
  error(target: string, message: string, details?: unknown) {
    void logWrite("ERROR", `ui::${target}`, message, formatDetails(details));
  },
  fatal(target: string, message: string, details?: unknown) {
    void logWrite("FATAL", `ui::${target}`, message, formatDetails(details));
  },
};

let globalInstalled = false;

export function installGlobalErrorLogging(): void {
  if (globalInstalled || typeof window === "undefined") return;
  globalInstalled = true;

  if (!isTauri()) return;

  // 1. Erreurs JS synchrones non capturées
  window.addEventListener("error", (event) => {
    const loc = event.filename
      ? `${event.filename}:${event.lineno}:${event.colno}`
      : "unknown";
    const detail =
      event.error instanceof Error
        ? serializeArg(event.error)
        : `location=${loc}`;
    void logWrite(
      "ERROR",
      "ui::window.error",
      event.message || "Erreur non gérée",
      detail
    );
  });

  // 2. Promesses rejetées non capturées
  window.addEventListener("unhandledrejection", (event) => {
    const reason = serializeArg(event.reason);
    void logWrite(
      "ERROR",
      "ui::unhandledrejection",
      "Promesse rejetée non gérée",
      reason
    );
  });

  // 3. Redirection de console.error et console.warn vers le fichier log
  const origError = console.error.bind(console);
  const origWarn = console.warn.bind(console);

  const forwardConsole = (level: LogLevel, args: unknown[]) => {
    const text = args.map(serializeArg).join(" ");
    if (!text.trim()) return;
    void logWrite(
      level,
      "ui::console",
      text.length > 4000 ? `${text.slice(0, 4000)}…` : text
    );
  };

  console.error = (...args: unknown[]) => {
    origError(...args);
    forwardConsole("ERROR", args);
  };

  console.warn = (...args: unknown[]) => {
    origWarn(...args);
    forwardConsole("WARN", args);
  };

  logger.info("boot", "Interface React initialisée", {
    href: window.location.href,
    ua: navigator.userAgent,
  });
}
