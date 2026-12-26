import type { Metadata } from 'next';
import { Atkinson_Hyperlegible_Mono, Atkinson_Hyperlegible_Next } from 'next/font/google';
import type { ReactNode } from 'react';
import './globals.css';

// Drawn by the Braille Institute so that similar characters stay apart: 1 l I, 0 O, 6 8. A person
// who reads marks for hours needs exactly that.
const sans = Atkinson_Hyperlegible_Next({ subsets: ['latin'], variable: '--font-atkinson', adjustFontFallback: false });
const mono = Atkinson_Hyperlegible_Mono({ subsets: ['latin'], variable: '--font-atkinson-mono', adjustFontFallback: false });

export const metadata: Metadata = {
  title: { default: 'Second Marker', template: '%s | Second Marker' },
  description: 'Compare two marks for the same work before results go out.',
  // The application has no icon. Without this line, every browser asks for one and reports a missing file.
  icons: { icon: 'data:,' },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
