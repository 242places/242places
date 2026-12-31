import type { Metadata } from "next";
import { headers } from "next/headers";
import "@fontsource-variable/inter";
import "@fontsource/chakra-petch/latin-500.css";
import "@fontsource/chakra-petch/latin-600.css";
import "leaflet/dist/leaflet.css";
import "./globals.css";
import { Providers } from "@/components/providers";
import { siteOrigin } from "@/lib/seo";
export const metadata: Metadata = {
  metadataBase: new URL(siteOrigin),
  icons: { icon: "/favicon.svg", apple: "/brand/apple-touch-icon.png" },
  title: { default: "242Places · Congo", template: "%s · 242Places" },
  description:
    "Explore localities and points of interest in the Republic of the Congo.",
};
const themeScript = `try{let t=localStorage.getItem('242places-theme');if(!['light','dark'].includes(t)){t=typeof matchMedia==='function'?(matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'):'dark'}document.documentElement.dataset.theme=t}catch{document.documentElement.dataset.theme='dark'}`;
export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const h = await headers();
  const nonce = h.get("x-242places-csp-nonce") ?? undefined;
  return (
    <html data-scroll-behavior="smooth" lang={h.get("x-242places-locale") ?? "en"} suppressHydrationWarning>
      <head>
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{ __html: themeScript }}
        />
      </head>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
