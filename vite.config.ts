import path from "path"
import tailwindcss from "@tailwindcss/vite"
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import { defineConfig } from 'vite'
import { filesApi } from './server/files-api.ts'
import { serviceWorker } from './server/pwa.ts'

// The list of projects is saved per address, and an installed app keeps the one it
// was installed from. So it's always the same port, and never just the next free one.
const address = { port: Number(process.env.PORT ?? 5173), strictPort: true }

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    tailwindcss(),
    filesApi(),
    serviceWorker()
  ],
  server: address,
  preview: address,
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
})
