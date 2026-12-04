import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const demoDir = dirname(fileURLToPath(import.meta.url))
const rootDir = resolve(demoDir, '..')

// GitHub Pages serves the demo under /react-file-browser/. Local dev stays at /.
const base = process.env.DEMO_BASE ?? '/'

export default defineConfig({
	root: demoDir,
	envDir: rootDir,
	base,
	plugins: [react(), tailwindcss()],
	resolve: {
		tsconfigPaths: true
	},
	server: {
		host: '127.0.0.1',
		allowedHosts: ['msi.taildfa2d9.ts.net']
	},
	build: {
		outDir: 'dist',
		emptyOutDir: true
	},
	preview: {
		host: true,
		port: 5173,
		allowedHosts: ['msi.taildfa2d9.ts.net'],
 	 },
})
