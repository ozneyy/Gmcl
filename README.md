# Gmcl

Game Library, Sources Indexer & Download Manager — application desktop construite avec React, TypeScript, Vite et Tauri v2.

## Stack

- **Frontend** : React 18, TypeScript, Vite, Tailwind CSS, HeroUI, Zustand, Framer Motion
- **Backend** : Tauri v2 (Rust), Tokio, Reqwest, Rusqlite, RQuickJS, Windows Keyring
- **Binaires embarqués** : `aria2c.exe`, `PresentMon.exe` (`src-tauri/binaries/`)

## Prérequis

- Node.js (LTS) & npm
- Rust (toolchain stable) & Cargo
- Prérequis système Tauri v2 pour Windows (WebView2, Build Tools MSVC)

## Installation & Développement

```bash
npm install
npm run tauri:dev
```

Frontend seul :

```bash
npm run dev
```

## Build

```bash
npm run build
npm run tauri:build
```

Le bundle Windows (installateur NSIS) est généré dans `src-tauri/target/release/bundle/`.

## Version

`1.1.2`
