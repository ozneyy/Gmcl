import { heroui } from "@heroui/react";

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
    "./node_modules/@heroui/theme/dist/**/*.{js,ts,jsx,tsx,mjs}",
    "./node_modules/@heroui/react/node_modules/@heroui/theme/dist/**/*.{js,ts,jsx,tsx,mjs}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          "var(--gmcl-font-sans)",
          "Geist",
          "-apple-system",
          "BlinkMacSystemFont",
          "Segoe UI",
          "sans-serif",
        ],
        mono: [
          "JetBrains Mono",
          "ui-monospace",
          "SFMono-Regular",
          "Menlo",
          "monospace",
        ],
      },
    },
  },
  darkMode: "class",
  plugins: [
    heroui({
      defaultTheme: "dark",
      layout: {
        radius: {
          small: "8px",
          medium: "12px",
          large: "16px",
        },
        borderWidth: {
          small: "1px",
          medium: "1px",
          large: "2px",
        },
      },
      themes: {
        dark: {
          colors: {
            background: "#090b0f",
            foreground: "#e6ecf2",
            content1: "#11151d",
            content2: "#171d28",
            content3: "#1f2735",
            content4: "#283244",
            default: {
              50: "#11151d",
              100: "#171d28",
              200: "#1f2735",
              300: "#2a3547",
              400: "#475569",
              500: "#64748b",
              600: "#94a3b8",
              700: "#cbd5e1",
              800: "#e2e8f0",
              900: "#f8fafc",
              DEFAULT: "#1f2735",
              foreground: "#e2e8f0",
            },
            divider: "rgba(148, 163, 184, 0.12)",
            focus: "#6c8db0",
            primary: {
              50: "#16202b",
              100: "#1e2c3b",
              200: "#2b3f54",
              300: "#3b5570",
              400: "#517090",
              500: "#6c8db0",
              600: "#84a5c7",
              700: "#a3bdd8",
              800: "#c7d8ea",
              900: "#ebf1f7",
              DEFAULT: "#6c8db0",
              foreground: "#ffffff",
            },
            secondary: {
              DEFAULT: "#475569",
              foreground: "#f1f5f9",
            },
            success: {
              DEFAULT: "#34d399",
              foreground: "#052e16",
            },
            warning: {
              DEFAULT: "#f59e0b",
              foreground: "#1c1917",
            },
            danger: {
              DEFAULT: "#ef4444",
              foreground: "#ffffff",
            },
          },
        },
        light: {
          colors: {
            background: "#f3f6fa",
            foreground: "#0f172a",
            content1: "#ffffff",
            content2: "#edf2f7",
            content3: "#e2e8f0",
            content4: "#cbd5e1",
            default: {
              50: "#f8fafc",
              100: "#f1f5f9",
              200: "#e2e8f0",
              300: "#cbd5e1",
              400: "#94a3b8",
              500: "#64748b",
              600: "#475569",
              700: "#334155",
              800: "#1e293b",
              900: "#0f172a",
              DEFAULT: "#e2e8f0",
              foreground: "#0f172a",
            },
            divider: "rgba(15, 23, 42, 0.09)",
            focus: "#476787",
            primary: {
              50: "#eef3f8",
              100: "#dce6f0",
              200: "#bccfe2",
              300: "#94b2cf",
              400: "#6c8db0",
              500: "#476787",
              600: "#39546f",
              700: "#2d4258",
              800: "#213142",
              900: "#15202b",
              DEFAULT: "#476787",
              foreground: "#ffffff",
            },
            secondary: {
              DEFAULT: "#64748b",
              foreground: "#ffffff",
            },
            success: {
              DEFAULT: "#16a34a",
              foreground: "#ffffff",
            },
            warning: {
              DEFAULT: "#d97706",
              foreground: "#ffffff",
            },
            danger: {
              DEFAULT: "#dc2626",
              foreground: "#ffffff",
            },
          },
        },
      },
    }),
  ],
};
