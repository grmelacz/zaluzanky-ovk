import type { Metadata } from "next";
import { Montserrat } from "next/font/google";
import "./globals.css";

const siteFont = Montserrat({
  subsets: ["latin", "latin-ext"],
  variable: "--font-site",
  weight: ["400", "500", "600", "700", "800"],
});

export const metadata: Metadata = {
  title: "OVK 2026 | Za Lužánky",
  description:
    "Přihlášení do okrskové volební komise pro komunální volby v Brně 2026.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="cs">
      <body className={siteFont.variable}>{children}</body>
    </html>
  );
}
