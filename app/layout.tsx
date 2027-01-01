import type { Metadata, Viewport } from "next";
import { ThemeProvider } from "@/components/ThemeProvider";
import { bodoni, jost } from "./fontes";
import "./globals.css";
import { SCRIPT_DENTRO } from "@/lib/dentro-script";
import ToqueFirme from "@/components/ToqueFirme";

export const metadata: Metadata = {
  title: "IARA — Painel da Clínica",
  description: "Gerencie sua assistente virtual IARA: conversas, agendamentos, habilidades e créditos.",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "IARA",
  },
  other: {
    "mobile-web-app-capable": "yes",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: "#D99773",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" className={`${bodoni.variable} ${jost.variable}`} suppressHydrationWarning>
      <head>
        {/* antes de tudo: dentro do quadro de um painel, carimba a clínica em cada pedido (fora dele, não faz nada) */}
        <script dangerouslySetInnerHTML={{ __html: SCRIPT_DENTRO }} />
        <link rel="apple-touch-icon" href="/icons/icon-192.png" />
        <link rel="apple-touch-icon" sizes="152x152" href="/icons/icon-152.png" />
        <link rel="apple-touch-icon" sizes="144x144" href="/icons/icon-144.png" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
      </head>
      <body>
        <ToqueFirme />
        <ThemeProvider>
          {children}
        </ThemeProvider>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              if ('serviceWorker' in navigator) {
                window.addEventListener('load', () => {
                  navigator.serviceWorker.register('/sw.js').catch(() => {});
                });
              }
            `,
          }}
        />
      </body>
    </html>
  );
}
