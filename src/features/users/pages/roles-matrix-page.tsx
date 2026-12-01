import { ArrowLeft, Check, Minus } from 'lucide-react';
import { Fragment, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Badge, Card, CardContent, CardHeader, CardTitle, Input, Skeleton } from '@/components/ui';
import type { RolesMatrixResponse } from '@/features/auth/types';
import { callApiRpc } from '@/lib/api-rpc';
import { cn } from '@/lib/utils';

export function RolesMatrixPage() {
  const [lookup, setLookup] = useState('');

  const matrixQuery = useQuery({
    queryKey: ['roles-matrix'],
    queryFn: () => callApiRpc<RolesMatrixResponse>('list_roles_matrix'),
  });

  const grantSet = useMemo(() => {
    const set = new Set<string>();
    for (const rp of matrixQuery.data?.role_permissions ?? []) {
      set.add(`${rp.role_id}:${rp.permission_key}`);
    }
    return set;
  }, [matrixQuery.data?.role_permissions]);

  const grouped = useMemo(() => {
    const q = lookup.trim().toLowerCase();
    const map = new Map<string, RolesMatrixResponse['permissions']>();
    for (const p of matrixQuery.data?.permissions ?? []) {
      if (
        q &&
        !p.key.toLowerCase().includes(q) &&
        !p.description.toLowerCase().includes(q) &&
        !p.module.toLowerCase().includes(q)
      ) {
        continue;
      }
      const list = map.get(p.module) ?? [];
      list.push(p);
      map.set(p.module, list);
    }
    return Array.from(map.entries());
  }, [lookup, matrixQuery.data?.permissions]);

  if (matrixQuery.isLoading) {
    return <Skeleton className="h-72 w-full" />;
  }

  const roles = matrixQuery.data?.roles ?? [];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <Link to="/users" className="inline-flex items-center gap-1.5 text-[13px] text-accent">
          <ArrowLeft className="h-4 w-4" /> Back to Users
        </Link>
        <h1 className="text-[24px] font-semibold tracking-tight text-text">Permission Matrix</h1>
        <p className="text-[13px] text-text-muted">
          Read-only default capabilities per system role (E-01). Individual privileges can be
          granted on each user&apos;s detail page.
        </p>
      </div>

      <div className="max-w-md">
        <Input
          label="Who can…?"
          placeholder="Search capability (e.g. payroll.approve, salary.view, export)…"
          value={lookup}
          onChange={(e) => setLookup(e.target.value)}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>System Role Capabilities</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead className="border-y border-border bg-surface-subtle text-text-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">Permission</th>
                {roles.map((r) => (
                  <th key={r.id} className="px-4 py-2.5 text-center font-medium">
                    {r.display_name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {grouped.map(([moduleName, perms]) => (
                <Fragment key={moduleName}>
                  <tr className="bg-surface-subtle/60">
                    <td
                      colSpan={roles.length + 1}
                      className="px-4 py-1.5 text-[12px] font-semibold uppercase tracking-wide text-text-muted"
                    >
                      {moduleName}
                    </td>
                  </tr>
                  {perms.map((perm) => (
                    <tr key={perm.key} className="h-10 hover:bg-surface-subtle">
                      <td className="px-4 py-2">
                        <div className="flex flex-col">
                          <span className="font-mono text-[12px] text-text">{perm.key}</span>
                          <span className="text-[12px] text-text-muted">{perm.description}</span>
                        </div>
                      </td>
                      {roles.map((role) => {
                        const allowed = grantSet.has(`${role.id}:${perm.key}`);
                        return (
                          <td key={role.id} className="px-4 py-2 text-center">
                            <span
                              className={cn(
                                'inline-flex items-center justify-center rounded-[var(--radius-badge)] p-1',
                                allowed ? 'bg-success-soft text-success' : 'text-text-muted',
                              )}
                              aria-label={allowed ? 'Allowed' : 'Not included'}
                            >
                              {allowed ? (
                                <Check className="h-4 w-4" strokeWidth={2} />
                              ) : (
                                <Minus className="h-3.5 w-3.5 opacity-40" strokeWidth={1.5} />
                              )}
                            </span>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </Fragment>
              ))}
              {grouped.length === 0 ? (
                <tr>
                  <td colSpan={roles.length + 1} className="px-4 py-8 text-center text-text-muted">
                    No matching permissions.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <div className="flex items-center gap-2 text-[12px] text-text-muted">
        <Badge tone="neutral">Read-only</Badge>
        <span>
          System role matrices are immutable; use user-level extra privileges for exceptions.
        </span>
      </div>
    </div>
  );
}
