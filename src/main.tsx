import React from "react";
import ReactDOM from "react-dom/client";
import { HeroUIProvider } from "@heroui/react";
import App from "./App";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";
import { installGlobalErrorLogging } from "@/services/logger";
import "./index.css";

installGlobalErrorLogging();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <HeroUIProvider>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </HeroUIProvider>
  </React.StrictMode>
);
