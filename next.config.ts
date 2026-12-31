import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // A checagem de tipos voltou a valer no build. Com ignoreBuildErrors um
  // campo inexistente passava e só quebrava quando a cliente clicava (foi o
  // caso da foto de perfil, do Apple Calendar e do simulador).
  experimental: {
    // O middleware lê o corpo do pedido e, por padrão, corta em 10 MB: o vídeo
    // anexado ao procedimento (até 15 MB) chegava pela metade na rota.
    proxyClientMaxBodySize: '20mb',
  },
  compiler: {
    // Remove console.log apenas em produção, para aliviar a carga no servidor Node.js
    removeConsole: process.env.NODE_ENV === "production" ? { exclude: ["error", "warn"] } : false,
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          // Ninguém põe a IARA num quadro. As telas da clínica trocam esta linha pela lista de IARA_PODE_ABRIR_EM no
          // middleware.ts: aqui o valor ficaria preso na montagem.
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-XSS-Protection', value: '1; mode=block' },
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=()' },
        ],
      },
      // O detector de rosto pesa uns 13 MB: baixa uma vez e fica no aparelho.
      { source: '/rosto/v1/:arquivo*', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
    ];
  },
};

export default nextConfig;
