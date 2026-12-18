import type { Metadata, Viewport } from 'next';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/700.css';
import '@fontsource/chakra-petch/500.css';
import '@fontsource/chakra-petch/600.css';
import '@fontsource/chakra-petch/700.css';
import './globals.css';
import './mission.css';

export const metadata: Metadata = {
  title: 'SHADOW // AI OS',
  description: 'Local-first MAPS workspace: Memory, Agent, Pulse, Screen.',
};
export const viewport: Viewport = { themeColor: '#07090b', colorScheme: 'dark' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
