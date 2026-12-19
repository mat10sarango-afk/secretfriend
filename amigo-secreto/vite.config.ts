import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// VITE_BASE="/amigo-secreto/" si quieres servir la app bajo esa ruta (p. ej. tudominio.com/amigo-secreto/sala/ABC123)
export default defineConfig({ plugins: [react()], base: process.env.VITE_BASE || "/" });
