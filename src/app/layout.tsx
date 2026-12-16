import type { Metadata, Viewport } from "next";
import { Notices } from "@/components/confirm-delete";
import { Inter } from "next/font/google";
import { ServiceWorker } from "@/components/service-worker";
import { UploadStatus } from "@/components/upload-status";
import { AppRefresh } from "@/components/app-refresh";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
});

export const metadata: Metadata = {
  title: "Konbase",
  description: "Mark up progress on your drawings and keep the photos and files in one place.",
  applicationName: "Konbase",
  appleWebApp: {
    capable: true,
    title: "Konbase",
    statusBarStyle: "default",
  },
  icons: {
    icon: "/logo.svg",
    apple: "/icons/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#F4F1EA",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-GB" className={`${inter.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        {children}
        <ServiceWorker />
        <UploadStatus />
        <AppRefresh />
        <Notices />
      </body>
    </html>
  );
}
