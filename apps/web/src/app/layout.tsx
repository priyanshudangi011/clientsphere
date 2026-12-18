import type { Metadata } from 'next';
import './globals.css';
import { AppProviders } from '@/lib/auth-context';

export const metadata: Metadata = {
  title: 'ClientSphere — Enterprise CRM, Sales Pipeline & AI Automation',
  description:
    'Multi-tenant enterprise CRM with role-based workspaces, optimistic-concurrency Kanban, FastAPI sales intelligence, workflow automation, and bounded AI agents.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="antialiased min-h-screen">
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
