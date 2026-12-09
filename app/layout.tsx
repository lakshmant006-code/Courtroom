import type { Metadata } from "next";

export const metadata: Metadata = { title: "Case room", description: "Argue a fictional case in the 3D courtroom." };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        {/* Satoshi, the typeface used in the Figma design. */}
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link rel="stylesheet" href="https://api.fontshare.com/v2/css?f[]=satoshi@400,500,700&display=swap" />
      </head>
      <body style={{ margin: 0, minHeight: "100dvh", background: "#efefee", color: "#000", overflowX: "hidden", fontFamily: "'Satoshi', system-ui, -apple-system, 'Segoe UI', sans-serif" }}>
        {children}
      </body>
    </html>
  );
}
