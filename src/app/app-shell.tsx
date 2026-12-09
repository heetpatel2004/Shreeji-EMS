import { ChevronLeft, ChevronRight, LogOut, Menu, Search, UserCircle2, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { NavLink, useLocation, useNavigate } from 'react-router';
import { NAV_ITEMS } from '@/app/nav';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
} from '@/components/ui';
import { useAuth } from '@/features/auth/auth-context';
import type { EmployeesSearchResponse } from '@/features/employees';
import { callApiRpc } from '@/lib/api-rpc';
import { cn } from '@/lib/utils';

interface AppShellProps {
  children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const location = useLocation();
  const navigate = useNavigate();
  const { user, hasPerm, signOut } = useAuth();

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const visibleNavItems = NAV_ITEMS.filter(
    (item) => !item.requiredPermission || !user || hasPerm(item.requiredPermission),
  );

  const currentNav = visibleNavItems.find((item) => item.to === location.pathname);
  const mobilePrimaryItems = visibleNavItems.filter((item) => item.mobilePrimary);

  const filteredItems = visibleNavItems.filter((item) =>
    item.label.toLowerCase().includes(paletteQuery.trim().toLowerCase()),
  );

  const canReadEmployees = Boolean(user && hasPerm('employees.read'));
  const employeeQuickQuery = useQuery({
    queryKey: ['palette-employees', paletteQuery.trim()],
    enabled: paletteOpen && canReadEmployees && paletteQuery.trim().length >= 2,
    queryFn: () =>
      callApiRpc<EmployeesSearchResponse>('employees_search', {
        p_q: paletteQuery.trim(),
        p_filters: {},
        p_page: 1,
        p_page_size: 5,
      }),
  });

  const handleNavigateFromPalette = (to: string) => {
    setPaletteOpen(false);
    setPaletteQuery('');
    void navigate(to);
  };

  return (
    <div className="flex min-h-screen bg-bg text-text">
      {/* Desktop collapsible sidebar (240px expanded, 68px collapsed) */}
      <aside
        aria-label="Primary navigation"
        className={cn(
          'hidden md:flex md:shrink-0 md:flex-col md:border-r md:border-border md:bg-surface md:transition-[width] md:duration-[var(--duration-normal)]',
          collapsed ? 'md:w-[68px]' : 'md:w-[240px]',
        )}
      >
        <div className="flex h-14 items-center justify-between border-b border-border px-3">
          {!collapsed ? (
            <div className="flex items-center gap-2 px-1">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-badge)] bg-accent text-[12px] font-semibold text-surface">
                SE
              </span>
              <span className="text-[15px] font-semibold tracking-tight text-text">
                Shreeji EMS
              </span>
            </div>
          ) : (
            <span className="mx-auto inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-badge)] bg-accent text-[12px] font-semibold text-surface">
              SE
            </span>
          )}
          <button
            type="button"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!collapsed}
            onClick={() => setCollapsed((prev) => !prev)}
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[var(--radius-badge)] text-text-muted hover:bg-surface-subtle hover:text-text"
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" strokeWidth={1.5} />
            ) : (
              <ChevronLeft className="h-4 w-4" strokeWidth={1.5} />
            )}
          </button>
        </div>

        <nav className="flex flex-1 flex-col gap-1 p-2">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                title={collapsed ? item.label : undefined}
                className={({ isActive }) =>
                  cn(
                    'flex h-9 items-center gap-2.5 rounded-[var(--radius-input)] px-2.5 text-[13px] font-medium transition-colors duration-[var(--duration-fast)]',
                    isActive
                      ? 'bg-accent-soft text-accent'
                      : 'text-text-muted hover:bg-surface-subtle hover:text-text',
                    collapsed ? 'justify-center px-0' : '',
                  )
                }
              >
                <Icon aria-hidden="true" className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                {!collapsed ? <span className="truncate">{item.label}</span> : null}
              </NavLink>
            );
          })}
        </nav>
      </aside>

      {/* Main workspace column */}
      <div className="flex min-w-0 flex-1 flex-col pb-16 md:pb-0">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-border bg-surface px-4 md:px-6">
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-[var(--radius-input)] border border-border text-text md:hidden"
            >
              {mobileMenuOpen ? (
                <X className="h-4 w-4" strokeWidth={1.5} />
              ) : (
                <Menu className="h-4 w-4" strokeWidth={1.5} />
              )}
            </button>
            <span className="text-[14px] font-semibold text-text md:hidden">
              {currentNav?.label ?? 'Shreeji EMS'}
            </span>
          </div>

          <div className="flex flex-1 items-center justify-end gap-2 sm:justify-between">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setPaletteOpen(true)}
              aria-label="Open quick search"
              className="w-auto justify-between gap-3 text-text-muted sm:w-72"
            >
              <span className="flex items-center gap-2">
                <Search className="h-3.5 w-3.5" strokeWidth={1.5} />
                <span className="hidden sm:inline">Search screens or employees…</span>
                <span className="sm:hidden">Search</span>
              </span>
              <kbd className="hidden rounded border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[11px] text-text-muted sm:inline">
                Ctrl K
              </kbd>
            </Button>

            <div className="flex items-center gap-2">
              <div className="flex items-center gap-2 rounded-[var(--radius-input)] border border-border bg-surface-subtle px-2.5 py-1.5 text-[13px]">
                <UserCircle2
                  aria-hidden="true"
                  className="h-4 w-4 text-text-muted"
                  strokeWidth={1.5}
                />
                <span className="hidden font-medium text-text sm:inline">
                  {user
                    ? `${user.display_name}${user.login_id ? ` (${user.login_id})` : ''} · ${user.role_display_name}`
                    : 'Guest'}
                </span>
              </div>
              {user ? (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label="Sign out"
                  onClick={() => void signOut()}
                >
                  <LogOut className="h-4 w-4" strokeWidth={1.5} />
                  <span className="hidden sm:inline">Sign out</span>
                </Button>
              ) : null}
            </div>
          </div>
        </header>

        {/* Mobile full-menu drawer */}
        {mobileMenuOpen ? (
          <nav
            aria-label="Mobile all screens"
            className="border-b border-border bg-surface p-3 md:hidden"
          >
            <div className="grid grid-cols-2 gap-1.5">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === '/'}
                    onClick={() => setMobileMenuOpen(false)}
                    className={({ isActive }) =>
                      cn(
                        'flex h-10 items-center gap-2 rounded-[var(--radius-input)] px-3 text-[13px] font-medium',
                        isActive ? 'bg-accent-soft text-accent' : 'bg-surface-subtle text-text',
                      )
                    }
                  >
                    <Icon aria-hidden="true" className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                    <span className="truncate">{item.label}</span>
                  </NavLink>
                );
              })}
            </div>
          </nav>
        ) : null}

        <main className="mx-auto w-full max-w-[1280px] flex-1 p-4 md:p-6">{children}</main>
      </div>

      {/* Mobile bottom tab bar (<768px) */}
      <nav
        aria-label="Mobile quick tabs"
        className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-4 border-t border-border bg-surface md:hidden"
      >
        {mobilePrimaryItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                cn(
                  'flex h-14 flex-col items-center justify-center gap-1 text-[11px] font-medium',
                  isActive ? 'text-accent' : 'text-text-muted',
                )
              }
            >
              <Icon aria-hidden="true" className="h-4 w-4" strokeWidth={1.5} />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      {/* Command Palette (Ctrl/Cmd + K) */}
      <Dialog open={paletteOpen} onOpenChange={setPaletteOpen}>
        <DialogContent className="max-w-md p-4">
          <DialogHeader>
            <DialogTitle>Command palette</DialogTitle>
            <DialogDescription>Jump to any screen you have permission to open.</DialogDescription>
          </DialogHeader>
          <div className="mt-3 flex flex-col gap-3">
            <Input
              aria-label="Filter screens"
              placeholder="Type a screen name…"
              value={paletteQuery}
              onChange={(e) => setPaletteQuery(e.target.value)}
            />
            <div className="flex max-h-64 flex-col gap-1 overflow-y-auto">
              {(employeeQuickQuery.data?.rows ?? []).map((emp) => (
                <button
                  key={emp.id}
                  type="button"
                  onClick={() => handleNavigateFromPalette(`/employees/${emp.id}`)}
                  className="flex cursor-pointer items-center justify-between gap-2.5 rounded-[var(--radius-input)] px-3 py-2 text-left text-[13px] hover:bg-surface-subtle"
                >
                  <span className="font-medium text-text">{emp.full_name}</span>
                  <span className="font-mono text-[12px] text-text-muted">{emp.employee_code}</span>
                </button>
              ))}
              {filteredItems.length === 0 && (employeeQuickQuery.data?.rows ?? []).length === 0 ? (
                <p className="py-4 text-center text-[13px] text-text-muted">No matching results.</p>
              ) : (
                filteredItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.to}
                      type="button"
                      onClick={() => handleNavigateFromPalette(item.to)}
                      className="flex cursor-pointer items-center gap-2.5 rounded-[var(--radius-input)] px-3 py-2 text-left text-[13px] hover:bg-surface-subtle"
                    >
                      <Icon
                        aria-hidden="true"
                        className="h-4 w-4 text-text-muted"
                        strokeWidth={1.5}
                      />
                      <span className="font-medium text-text">{item.label}</span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
