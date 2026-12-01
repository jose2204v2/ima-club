import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: {
    default: "Boating Ibiza · Plataforma náutica",
    template: "%s · Boating Ibiza",
  },
  description:
    "Plataforma SaaS de reservas de charter en Ibiza: agencias, armadores, proveedores de servicios y tripulación.",
  applicationName: "Boating Ibiza",
  keywords: ["charter", "Ibiza", "barcos", "reservas", "náutica", "SaaS"],
};

export const viewport: Viewport = {
  themeColor: "#F8FAFC",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es">
      <body className={`${inter.className} min-h-screen bg-lux-mist text-lux-ink antialiased`}>
        {children}
      </body>
    </html>
  );
}
