import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { Inter } from "next/font/google";
import { ToastProvider } from "@/components/ui/toast-provider";
import {LANG_COOKIE} from "@/lib/i18n/dictionaries";
import { cookies } from "next/headers";
import { ServiceWorkerRegister } from "@/features/notifications/sw-register";
import "./globals.css";

const inter = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "tasks · gestor de tareas",
  description: "Organiza tu día: listas, prioridades, matriz de Eisenhower y racha diaria.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/icons/icon-192.png",
    apple: "/icons/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fafafa" },
    { media: "(prefers-color-scheme: dark)", color: "#09090b" },
  ],
};

const themeScript = `(function(){try{var t=null;var m=document.cookie.match(/(?:^|; )tasks-theme=(dark|light)/);if(m){t=m[1];}else{t=localStorage.getItem("tasks-theme");}if(!t){t=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";}if(t==="dark"){document.documentElement.classList.add("dark");}}catch(e){}})();`;

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const store = await cookies();
  const theme = store.get("tasks-theme")?.value === "dark" ? "dark" : null;
  const lang = store.get(LANG_COOKIE)?.value === "en" ? "en" : "es";
  return (
    <html lang={lang} suppressHydrationWarning className={theme ?? undefined}>
      <head>
        <Script strategy="beforeInteractive" id="theme-init" dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className={inter.className}>
        {children}
        <ToastProvider />
        <ServiceWorkerRegister lang={lang} />
      </body>
    </html>
  );
}
