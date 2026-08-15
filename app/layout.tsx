import type { Metadata } from "next";
import "./codered-advanced.css";

export const metadata: Metadata = {
  title: "CodeRed — NYC Heat Operations",
  description:
    "A street-level NYC heat vulnerability, hourly weather, facility, and EMS planning dashboard.",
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
