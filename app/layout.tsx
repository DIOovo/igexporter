import { ClarityAnalytics } from "@/components/clarity-analytics";
import { PvuvAnalytics } from "@/components/pvuv-analytics";
import type { Metadata } from "next";
import Script from "next/script";
import localFont from "next/font/local";
import { connection } from "next/server";
import { getFreeExportEnabled } from "@/lib/free-export";
import { FreeExportProvider } from "@/components/free-export-provider";

import { siteDescription, siteName, siteTitle, siteUrl } from "@/lib/site";

import "./globals.css";

const bodyFont = localFont({
  src: "./fonts/dm-sans.woff2",
  weight: "100 1000",
  display: "swap",
  variable: "--export-body-font",
});

const displayFont = localFont({
  src: "./fonts/bricolage-grotesque.woff2",
  weight: "200 800",
  display: "swap",
  variable: "--export-display-font",
});

const baseMetadata: Metadata = {
  metadataBase: siteUrl,
  title: siteTitle,
  description: siteDescription,
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    url: "/",
    siteName,
    title: siteTitle,
    description: siteDescription,
    images: [
      {
        url: "/audience-export-visual.png",
        width: 1456,
        height: 1088,
        alt: "Public Instagram audience data organized for CSV export",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: siteTitle,
    description: siteDescription,
    images: ["/audience-export-visual.png"],
  },
  robots: {
    index: true,
    follow: true,
  },
  icons: {
    icon: [{ url: "/logo-mark.svg", type: "image/svg+xml" }],
    shortcut: "/logo-mark.svg",
  },
};

export async function generateMetadata(): Promise<Metadata> {
  await connection();
  const enabled = await getFreeExportEnabled();
  const title = enabled ? siteTitle : siteTitle.replace(" (Free)", "");
  return { ...baseMetadata, title,
    openGraph: { ...baseMetadata.openGraph, title },
    twitter: { ...baseMetadata.twitter, title } };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  await connection();
  const enabled = await getFreeExportEnabled();
  return (
    <html lang="en" className={`${bodyFont.variable} ${displayFont.variable}`}>
      <body data-clarity-mask="true">
        <FreeExportProvider enabled={enabled}>{children}</FreeExportProvider>

        <PvuvAnalytics release={process.env.IGEXPORTER_BUILD_REVISION || process.env.IGEXPORTER_RELEASE} />
        <ClarityAnalytics />

        {/* Self-hosted Plausible Analytics */}
        <Script
          src="https://analytics.blurb.cam/js/script.js"
          data-domain="igfollowerexporter.com"
          strategy="afterInteractive"
        />

        {/* Google Analytics */}
        <Script
          src="https://www.googletagmanager.com/gtag/js?id=G-KWSLFQWFPC"
          strategy="afterInteractive"
        />

        <Script id="google-analytics" strategy="afterInteractive">
          {`
            window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            gtag('js', new Date());
            gtag('config', 'G-KWSLFQWFPC');
          `}
        </Script>
      </body>
    </html>
  );
}
