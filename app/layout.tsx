import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "THE TRIBE",
    template: "%s · THE TRIBE",
  },
  description:
    "Plataforma SaaS de reservas de charter en Ibiza: agencias, armadores, proveedores de servicios y tripulación.",
  applicationName: "THE TRIBE",
  keywords: ["charter", "Ibiza", "barcos", "reservas", "náutica", "SaaS"],
  // Branding oficial 2026: icono de THE TRIBE normalizado en public/brand.
  icons: {
    icon: [{ url: "/brand/tribe-icon-black.png", type: "image/png" }],
    apple: [{ url: "/brand/tribe-icon-black.png" }],
  },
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
      <body className="min-h-screen bg-lux-mist text-lux-ink antialiased">
        {children}
      </body>
    </html>
  );
}
