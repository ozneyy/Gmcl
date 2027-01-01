import React from "react";
import { logger } from "@/services/logger";
import { logOpenFolder } from "@/services/tauriBridge";

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: "" };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error?.message || "Erreur inattendue de l'interface",
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    logger.fatal("react", `Crash composant React: ${error.message}`, {
      stack: error.stack,
      componentStack: info.componentStack,
    });
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-6">
        <div className="max-w-lg w-full rounded-2xl border border-danger/30 bg-content1 p-6 space-y-4">
          <div className="space-y-1">
            <h1 className="text-base font-semibold text-danger">
              Une erreur critique est survenue
            </h1>
            <p className="text-xs text-default-500">
              Les détails complets ont été enregistrés dans le fichier de logs de Gmcl.
            </p>
          </div>
          <pre className="rounded-xl bg-content2 p-3 text-[11px] font-mono text-danger overflow-x-auto whitespace-pre-wrap break-words">
            {this.state.errorMessage}
          </pre>
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-3.5 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:opacity-90"
            >
              Recharger l'application
            </button>
            <button
              type="button"
              onClick={() => void logOpenFolder()}
              className="px-3.5 py-2 rounded-lg bg-content2 text-foreground text-xs font-medium hover:bg-content3"
            >
              Ouvrir le fichier de logs
            </button>
          </div>
        </div>
      </div>
    );
  }
}
