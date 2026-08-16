import type { Metadata } from "next";
import "./codered-advanced.css";

export const metadata: Metadata = {
  title: "CodeRed — NYC Heat Operations",
  description:
    "A base-scoped NYC EMS heat operations platform connecting maps, forecasts, demand, facilities, and an operational ontology.",
  other: {
    "codex-preview": "development",
  },
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
