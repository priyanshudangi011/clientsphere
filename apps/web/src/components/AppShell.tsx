'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  LayoutDashboard,
  Users,
  Building2,
  Target,
  Kanban,
  CheckSquare,
  GitMerge,
  Workflow,
  BarChart3,
  Plug,
  Sparkles,
  ShieldCheck,
  Search,
  Bell,
  Sun,
  Moon,
  Menu,
  X,
  ChevronLeft,
  ChevronRight,
  LogOut,
  Upload,
} from 'lucide-react';
import { UserRole, hasPermission, Permission } from '@clientsphere/shared';
import { useApp } from '@/lib/auth-context';
import { apiFetch } from '@/lib/api';
import { BrandLogo } from './BrandLogo';

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  permission?: Permission;
}

const NAV_ITEMS: NavItem[] = [
  { href: '/dashboard', label: 'Workspace', icon: LayoutDashboard },
  { href: '/leads', label: 'Leads', icon: Target, permission: 'leads:read' },
  { href: '/leads/import', label: 'Lead Import', icon: Upload, permission: 'leads:import' },
  { href: '/contacts', label: 'Contacts', icon: Users, permission: 'contacts:read' },
  { href: '/companies', label: 'Companies', icon: Building2, permission: 'companies:read' },
  { href: '/opportunities/pipeline', label: 'Sales Pipeline', icon: Kanban, permission: 'opportunities:read' },
  { href: '/tasks', label: 'Tasks & Activities', icon: CheckSquare, permission: 'tasks:read' },
  { href: '/duplicates', label: 'Duplicate Review', icon: GitMerge, permission: 'duplicates:read' },
  { href: '/automations', label: 'Automations', icon: Workflow, permission: 'automations:read' },
  { href: '/analytics', label: 'Sales Intelligence', icon: BarChart3, permission: 'analytics:read' },
  { href: '/integrations', label: 'Integrations & Consent', icon: Plug, permission: 'integrations:read' },
  { href: '/assistant', label: 'AI & Agent Studio', icon: Sparkles, permission: 'ai:use' },
  { href: '/admin', label: 'Admin & Observability', icon: ShieldCheck, permission: 'admin:audit' },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, loading, logout, theme, toggleTheme, activeTeamId, setActiveTeamId } = useApp();
  const pathname = usePathname();
  const router = useRouter();
  const qc = useQueryClient();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/login');
    }
  }, [loading, user, router]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
      if (e.key === 'Escape') {
        setCmdOpen(false);
        setNotifOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const { data: notifications = [] } = useQuery({
    queryKey: ['notifications'],
    queryFn: () =>
      apiFetch<Array<{ id: string; title: string; body: string; isRead: boolean; linkUrl?: string; createdAt: string }>>(
        '/notifications'
      ),
    enabled: Boolean(user),
  });

  const { data: searchResults } = useQuery({
    queryKey: ['global-search', searchTerm],
    queryFn: () =>
      apiFetch<{
        leads: Array<{ id: string; firstName: string; lastName: string; email: string }>;
        contacts: Array<{ id: string; firstName: string; lastName: string; email: string }>;
        companies: Array<{ id: string; name: string; industry?: string }>;
        opportunities: Array<{ id: string; title: string }>;
      }>(`/search?q=${encodeURIComponent(searchTerm)}`),
    enabled: cmdOpen && searchTerm.trim().length >= 2,
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/notifications/${id}/read`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });

  if (loading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="animate-pulse flex flex-col items-center gap-3">
          <BrandLogo />
          <p className="text-sm text-slate-500">Loading ClientSphere workspace...</p>
        </div>
      </div>
    );
  }

  const visibleNav = NAV_ITEMS.filter(
    (item) => !item.permission || hasPermission(user.role as UserRole, item.permission)
  );
  const unreadCount = notifications.filter((n) => !n.isRead).length;

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-[#090d16] text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside
        aria-label="Primary Navigation"
        className={`hidden lg:flex flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] transition-all duration-200 ${
          collapsed ? 'w-20' : 'w-64'
        }`}
      >
        <div className="h-16 flex items-center justify-between px-4 border-b border-slate-200 dark:border-slate-800">
          <Link href="/dashboard">
            <BrandLogo compact={collapsed} />
          </Link>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto py-4 px-3 space-y-1">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href || pathname.startsWith(item.href + '/');
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                  active
                    ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </Link>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-slate-800">
          {!collapsed && (
            <div className="mb-2 px-2 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800/80 text-xs">
              <div className="font-semibold truncate">{user.organization.name}</div>
              <div className="text-slate-500 dark:text-slate-400">{user.role.replace('_', ' ')}</div>
            </div>
          )}
          <button
            type="button"
            onClick={async () => {
              await logout();
              router.push('/login');
            }}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!collapsed && <span>Sign Out</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/60" onClick={() => setMobileOpen(false)} />
          <div className="relative w-72 max-w-[85vw] bg-white dark:bg-[#0f1623] h-full flex flex-col p-4 shadow-2xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800">
              <BrandLogo />
              <button
                type="button"
                aria-label="Close menu"
                onClick={() => setMobileOpen(false)}
                className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto py-4 space-y-1">
              {visibleNav.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium ${
                      active
                        ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                        : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
            <button
              type="button"
              onClick={async () => {
                await logout();
                router.push('/login');
              }}
              className="flex items-center gap-2 px-3 py-2.5 text-sm font-medium text-red-600"
            >
              <LogOut className="w-4 h-4" /> Sign Out
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-[#0f1623]/90 backdrop-blur px-4 sm:px-6 flex items-center justify-between gap-3 sticky top-0 z-30">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Open menu"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700"
            >
              <Menu className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm text-slate-500 dark:text-slate-400 hover:border-indigo-400 w-44 sm:w-72 justify-between"
            >
              <span className="flex items-center gap-2 truncate">
                <Search className="w-4 h-4 shrink-0" />
                <span className="truncate">Search CRM...</span>
              </span>
              <kbd className="hidden sm:inline-block rounded bg-slate-200 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-mono">
                Ctrl+K
              </kbd>
            </button>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {user.teams.length > 0 && (
              <select
                aria-label="Team Switcher"
                value={activeTeamId || ''}
                onChange={(e) => setActiveTeamId(e.target.value || null)}
                className="hidden md:block text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5"
              >
                {user.teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>

            <div className="relative">
              <button
                type="button"
                aria-label="Notifications"
                onClick={() => setNotifOpen((v) => !v)}
                className="relative p-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 h-4 min-w-[16px] px-1 rounded-full bg-indigo-600 text-white text-[10px] font-bold flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl p-3 z-50">
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-200 dark:border-slate-800">
                    <span className="text-sm font-semibold">Notifications</span>
                    <span className="text-xs text-slate-500">{unreadCount} unread</span>
                  </div>
                  <div className="max-h-72 overflow-y-auto space-y-2">
                    {notifications.length === 0 ? (
                      <p className="text-xs text-slate-500 py-4 text-center">No notifications yet.</p>
                    ) : (
                      notifications.map((n) => (
                        <div
                          key={n.id}
                          className={`p-2.5 rounded-xl border text-xs ${
                            n.isRead
                              ? 'border-slate-100 dark:border-slate-800 opacity-70'
                              : 'border-indigo-200 dark:border-indigo-800 bg-indigo-50/50 dark:bg-indigo-950/30'
                          }`}
                        >
                          <div className="font-semibold">{n.title}</div>
                          <div className="text-slate-600 dark:text-slate-300 mt-0.5">{n.body}</div>
                          {!n.isRead && (
                            <button
                              type="button"
                              onClick={() => markReadMutation.mutate(n.id)}
                              className="mt-1.5 text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                            >
                              Mark read
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="hidden sm:flex items-center gap-2 pl-2 border-l border-slate-200 dark:border-slate-800">
              <div className="h-8 w-8 rounded-full bg-indigo-600 text-white text-xs font-bold flex items-center justify-center">
                {user.firstName[0]}
                {user.lastName[0]}
              </div>
              <div className="text-xs leading-tight">
                <div className="font-semibold">
                  {user.firstName} {user.lastName}
                </div>
                <div className="text-slate-500 dark:text-slate-400">{user.role}</div>
              </div>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto">{children}</main>
      </div>

      {/* Global Search / Command Palette */}
      {cmdOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-20 px-4 bg-slate-950/60 backdrop-blur-sm">
          <div className="w-full max-w-xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
            <div className="flex items-center gap-2 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <Search className="w-4 h-4 text-slate-400" />
              <input
                autoFocus
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search leads, contacts, companies, opportunities..."
                className="flex-1 bg-transparent text-sm outline-none"
              />
              <button
                type="button"
                onClick={() => setCmdOpen(false)}
                className="text-xs text-slate-400 hover:text-slate-600"
              >
                ESC
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto p-3 space-y-3 text-sm">
              {searchTerm.trim().length < 2 ? (
                <div className="space-y-1">
                  <div className="text-xs font-semibold uppercase text-slate-400 px-2">Quick Navigation</div>
                  {visibleNav.slice(0, 6).map((nav) => (
                    <button
                      key={nav.href}
                      type="button"
                      onClick={() => {
                        setCmdOpen(false);
                        router.push(nav.href);
                      }}
                      className="w-full text-left px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2"
                    >
                      <nav.icon className="w-4 h-4 text-indigo-500" />
                      <span>{nav.label}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <>
                  {searchResults?.contacts?.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setCmdOpen(false);
                        router.push(`/contacts/${c.id}`);
                      }}
                      className="w-full text-left px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <span className="text-xs font-semibold text-indigo-500 mr-2">Contact</span>
                      {c.firstName} {c.lastName} ({c.email})
                    </button>
                  ))}
                  {searchResults?.companies?.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setCmdOpen(false);
                        router.push(`/companies/${c.id}`);
                      }}
                      className="w-full text-left px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <span className="text-xs font-semibold text-emerald-500 mr-2">Company</span>
                      {c.name}
                    </button>
                  ))}
                  {searchResults?.opportunities?.map((o) => (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() => {
                        setCmdOpen(false);
                        router.push(`/opportunities/${o.id}`);
                      }}
                      className="w-full text-left px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <span className="text-xs font-semibold text-amber-500 mr-2">Deal</span>
                      {o.title}
                    </button>
                  ))}
                  {searchResults &&
                    searchResults.contacts.length === 0 &&
                    searchResults.companies.length === 0 &&
                    searchResults.opportunities.length === 0 && (
                      <p className="text-xs text-slate-500 px-3 py-4 text-center">No matching CRM records found.</p>
                    )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
