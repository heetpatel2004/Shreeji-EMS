import {
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  LogOut,
  Menu,
  Search,
  UserCircle2,
  X,
} from 'lucide-react';
import { Dialog as RadixDialog } from 'radix-ui';
import { useEffect, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { NavLink, useLocation, useNavigate } from 'react-router';
import { NAV_ITEMS } from '@/app/nav';
import {
  Badge,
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
  const [mobileMenuPath, setMobileMenuPath] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const location = useLocation();
  const navigate = useNavigate();
  const { user, hasPerm, signOut } = useAuth();

  const mobileMenuOpen = mobileMenuPath === location.pathname;
  const setMobileMenuOpen = (open: boolean) => {
    setMobileMenuPath(open ? location.pathname : null);
  };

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

  const currentNav =
    visibleNavItems.find((item) => item.to === location.pathname) ??
    visibleNavItems.find((item) => item.to !== '/' && location.pathname.startsWith(`${item.to}/`));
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
      {/* Desktop collapsible sidebar */}
      <aside
        aria-label="Primary navigation"
        className={cn(
          'hidden md:sticky md:top-0 md:flex md:h-screen md:shrink-0 md:flex-col md:border-r md:border-border md:bg-surface md:shadow-[var(--shadow-card)] md:transition-[width] md:duration-[var(--duration-normal)]',
          collapsed ? 'md:w-[72px]' : 'md:w-[248px]',
        )}
      >
        <div className="flex h-15 items-center justify-between border-b border-border px-3.5">
          {!collapsed ? (
            <div className="flex min-w-0 items-center gap-2.5 px-0.5">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-input)] bg-accent font-mono text-[12px] font-bold text-surface shadow-[var(--shadow-control)]">
                SE
              </span>
              <div className="min-w-0">
                <div className="truncate text-[15px] font-bold tracking-[-0.02em] text-text">
                  Shreeji EMS
                </div>
                <div className="truncate text-[11px] font-medium text-text-muted">
                  Workforce &amp; Payroll
                </div>
              </div>
            </div>
          ) : (
            <span className="mx-auto inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-input)] bg-accent font-mono text-[12px] font-bold text-surface shadow-[var(--shadow-control)]">
              SE
            </span>
          )}
          <button
            type="button"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!collapsed}
            onClick={() => setCollapsed((prev) => !prev)}
            className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-badge)] text-text-muted transition-colors hover:bg-surface-subtle hover:text-text"
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" strokeWidth={1.5} />
            ) : (
              <ChevronLeft className="h-4 w-4" strokeWidth={1.5} />
            )}
          </button>
        </div>

        <nav className="flex flex-1 flex-col gap-1 overflow-y-auto p-2.5">
          {!collapsed ? (
            <div className="px-2.5 pb-1 text-[10px] font-semibold tracking-[0.08em] uppercase text-text-muted">
              Workspace
            </div>
          ) : null}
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
                    'flex h-10 items-center gap-3 rounded-[var(--radius-input)] px-3 text-[13px] transition-all duration-[var(--duration-fast)]',
                    isActive
                      ? 'border border-accent/20 bg-accent-soft font-semibold text-accent shadow-[var(--shadow-control)]'
                      : 'border border-transparent font-medium text-[var(--text-secondary)] hover:bg-surface-subtle hover:text-text',
                    collapsed ? 'justify-center px-0' : '',
                  )
                }
              >
                <Icon aria-hidden="true" className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                {!collapsed ? <span className="truncate">{item.label}</span> : null}
              </NavLink>
            );
          })}
        </nav>

        {!collapsed && user ? (
          <div className="border-t border-border p-3">
            <div className="rounded-[var(--radius-input)] border border-border bg-surface-subtle/70 px-3 py-2.5">
              <div className="truncate text-[12px] font-semibold text-text">
                {user.display_name}
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-text-muted">
                <span className="truncate">{user.role_display_name}</span>
                {user.login_id ? (
                  <span className="shrink-0 font-mono text-[10px] text-accent">
                    {user.login_id}
                  </span>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
      </aside>

      {/* Main workspace column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-2 border-b border-border bg-surface/95 px-3 backdrop-blur-md sm:h-15 sm:gap-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              aria-label="Open navigation menu"
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen(true)}
              className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-input)] border border-border bg-surface text-text shadow-[var(--shadow-control)] transition-colors hover:bg-surface-subtle active:translate-y-px md:hidden"
            >
              <Menu className="h-4.5 w-4.5" strokeWidth={1.75} />
            </button>
            <div className="flex min-w-0 items-center gap-2 md:hidden">
              <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-badge)] bg-accent font-mono text-[11px] font-bold text-surface">
                SE
              </span>
              <div className="min-w-0">
                <div className="truncate text-[14px] font-bold tracking-[-0.015em] text-text">
                  {currentNav?.label ?? 'Shreeji EMS'}
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 md:flex-1 md:justify-between">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setPaletteOpen(true)}
              aria-label="Open quick search"
              className="h-9 w-9 justify-center px-0 text-text-muted sm:w-auto sm:justify-between sm:gap-3 sm:px-3 md:w-72"
            >
              <span className="flex items-center gap-2">
                <Search className="h-4 w-4 sm:h-3.5 sm:w-3.5" strokeWidth={1.75} />
                <span className="hidden sm:inline">Search screens or employees…</span>
              </span>
              <kbd className="hidden rounded border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[11px] text-text-muted md:inline">
                Ctrl K
              </kbd>
            </Button>

            <div className="flex items-center gap-2">
              <div className="hidden items-center gap-2 rounded-[var(--radius-input)] border border-border bg-surface-subtle/80 px-2.5 py-1.5 text-[13px] md:flex">
                <UserCircle2
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 text-accent"
                  strokeWidth={1.75}
                />
                <span className="max-w-[240px] truncate font-medium text-text">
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
                  className="h-9 w-9 px-0 sm:w-auto sm:px-3"
                >
                  <LogOut className="h-4 w-4" strokeWidth={1.75} />
                  <span className="hidden sm:inline">Sign out</span>
                </Button>
              ) : null}
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1280px] flex-1 px-3.5 pt-4 pb-24 sm:px-5 sm:pt-5 md:p-6 md:pb-8">
          {children}
        </main>
      </div>

      {/* Slide-over Mobile Navigation Drawer (<768px) */}
      <RadixDialog.Root open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
        <RadixDialog.Portal>
          <RadixDialog.Overlay className="fixed inset-0 z-40 bg-text/30 backdrop-blur-[2px] md:hidden" />
          <RadixDialog.Content className="fixed inset-y-0 left-0 z-50 flex w-[86vw] max-w-[320px] flex-col border-r border-border bg-surface text-text shadow-[var(--shadow-overlay)] focus:outline-none md:hidden">
            <div className="flex h-15 items-center justify-between border-b border-border px-4">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-input)] bg-accent font-mono text-[12px] font-bold text-surface">
                  SE
                </span>
                <div>
                  <RadixDialog.Title className="text-[15px] font-bold tracking-[-0.02em] text-text">
                    Shreeji EMS
                  </RadixDialog.Title>
                  <RadixDialog.Description className="sr-only">
                    All screens &amp; actions
                  </RadixDialog.Description>
                </div>
              </div>
              <RadixDialog.Close
                aria-label="Close navigation menu"
                className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-[var(--radius-input)] border border-border bg-surface-subtle/60 text-text-muted hover:text-text"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </RadixDialog.Close>
            </div>

            {user ? (
              <div className="border-b border-border bg-surface-subtle/50 px-4 py-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-[14px] font-semibold text-text">
                      {user.display_name}
                    </div>
                    <div className="truncate text-[12px] text-text-muted">
                      {user.role_display_name}
                    </div>
                  </div>
                  {user.login_id ? (
                    <Badge tone="accent" className="shrink-0 font-mono">
                      {user.login_id}
                    </Badge>
                  ) : null}
                </div>
              </div>
            ) : null}

            <nav aria-label="Mobile all screens" className="flex-1 overflow-y-auto p-3">
              <div className="flex flex-col gap-1.5">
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
                          'flex items-center gap-3 rounded-[var(--radius-card)] border px-3 py-2 transition-all duration-[var(--duration-fast)]',
                          isActive
                            ? 'border-accent/25 bg-accent-soft text-accent shadow-[var(--shadow-control)]'
                            : 'border-transparent bg-surface text-text hover:bg-surface-subtle active:bg-surface-subtle',
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <span
                            className={cn(
                              'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-input)] border',
                              isActive
                                ? 'border-accent/25 bg-surface text-accent'
                                : 'border-border bg-surface-subtle text-[var(--text-secondary)]',
                            )}
                          >
                            <Icon aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
                          </span>
                          <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">
                            {item.label}
                          </span>
                        </>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            </nav>

            {user ? (
              <div className="border-t border-border p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                <Button
                  variant="secondary"
                  className="w-full justify-center text-danger hover:border-danger/30 hover:bg-danger-soft"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    void signOut();
                  }}
                >
                  <LogOut className="h-4 w-4" strokeWidth={1.75} />
                  Sign out
                </Button>
              </div>
            ) : null}
          </RadixDialog.Content>
        </RadixDialog.Portal>
      </RadixDialog.Root>

      {/* Mobile bottom quick bar (<768px) */}
      <nav
        aria-label="Mobile quick tabs"
        className="fixed inset-x-0 bottom-0 z-30 flex items-stretch justify-around border-t border-border bg-surface/95 px-1 pb-[env(safe-area-inset-bottom)] shadow-[var(--shadow-nav)] backdrop-blur-md md:hidden"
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
                  'relative flex h-15 min-w-0 flex-1 flex-col items-center justify-center gap-1 px-1 text-[11px] transition-colors',
                  isActive ? 'font-semibold text-accent' : 'font-medium text-text-muted',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <span
                    className={cn(
                      'inline-flex h-7 w-11 items-center justify-center rounded-full transition-colors',
                      isActive ? 'bg-accent-soft text-accent' : 'text-current',
                    )}
                  >
                    <Icon
                      aria-hidden="true"
                      className="h-4 w-4"
                      strokeWidth={isActive ? 2 : 1.75}
                    />
                  </span>
                  <span className="max-w-full truncate leading-none">{item.label}</span>
                </>
              )}
            </NavLink>
          );
        })}
        <button
          type="button"
          aria-label="More navigation"
          aria-expanded={mobileMenuOpen}
          onClick={() => setMobileMenuOpen(true)}
          className={cn(
            'relative flex h-15 min-w-0 flex-1 cursor-pointer flex-col items-center justify-center gap-1 px-1 text-[11px] transition-colors',
            mobileMenuOpen ? 'font-semibold text-accent' : 'font-medium text-text-muted',
          )}
        >
          <span
            className={cn(
              'inline-flex h-7 w-11 items-center justify-center rounded-full transition-colors',
              mobileMenuOpen ? 'bg-accent-soft text-accent' : 'text-current',
            )}
          >
            <LayoutGrid aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
          </span>
          <span className="max-w-full truncate leading-none">More</span>
        </button>
      </nav>

      {/* Command Palette (Ctrl/Cmd + K) */}
      <Dialog open={paletteOpen} onOpenChange={setPaletteOpen}>
        <DialogContent className="max-w-md p-4 sm:p-5">
          <DialogHeader>
            <DialogTitle>Command palette</DialogTitle>
            <DialogDescription>Jump to any screen you have permission to open.</DialogDescription>
          </DialogHeader>
          <div className="mt-3 flex flex-col gap-3">
            <Input
              aria-label="Filter screens"
              placeholder="Type a screen or employee name…"
              value={paletteQuery}
              onChange={(e) => setPaletteQuery(e.target.value)}
            />
            <div className="flex max-h-72 flex-col gap-1 overflow-y-auto">
              {(employeeQuickQuery.data?.rows ?? []).map((emp) => (
                <button
                  key={emp.id}
                  type="button"
                  onClick={() => handleNavigateFromPalette(`/employees/${emp.id}`)}
                  className="flex cursor-pointer items-center justify-between gap-2.5 rounded-[var(--radius-input)] px-3 py-2.5 text-left text-[13px] transition-colors hover:bg-surface-subtle"
                >
                  <span className="font-medium text-text">{emp.full_name}</span>
                  <span className="font-mono text-[12px] text-accent">{emp.employee_code}</span>
                </button>
              ))}
              {filteredItems.length === 0 && (employeeQuickQuery.data?.rows ?? []).length === 0 ? (
                <p className="py-6 text-center text-[13px] text-text-muted">No matching results.</p>
              ) : (
                filteredItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.to}
                      type="button"
                      onClick={() => handleNavigateFromPalette(item.to)}
                      className="flex cursor-pointer items-center gap-3 rounded-[var(--radius-input)] px-3 py-2.5 text-left text-[13px] transition-colors hover:bg-surface-subtle"
                    >
                      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-badge)] border border-border bg-surface-subtle text-[var(--text-secondary)]">
                        <Icon aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
                      </span>
                      <span className="min-w-0 flex-1 truncate font-semibold text-text">
                        {item.label}
                      </span>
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
