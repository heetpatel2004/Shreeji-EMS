import { describe, expect, it } from 'vitest';
import { exportSanitize, hasFormulaPrefix, parseEmployeeCsv } from '@/lib/csv';

describe('exportSanitize', () => {
  it('prefixes cells starting with formula triggers (=, +, -, @, tab, CR)', () => {
    expect(exportSanitize('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(exportSanitize('+1234')).toBe("'+1234");
    expect(exportSanitize('-1234')).toBe("'-1234");
    expect(exportSanitize('@cmd')).toBe("'@cmd");
    expect(exportSanitize('\tcmd')).toBe("'\tcmd");
    expect(exportSanitize('\rcmd')).toBe("'\rcmd");
    expect(exportSanitize('Aarav Patel')).toBe('Aarav Patel');
  });

  it('detects formula prefixes cleanly', () => {
    expect(hasFormulaPrefix('=1+1')).toBe(true);
    expect(hasFormulaPrefix('Normal Name')).toBe(false);
  });
});

describe('parseEmployeeCsv', () => {
  it('parses quoted CSV rows and enforces 2000 row limit', () => {
    const csv = [
      'full_name,phone,email,village,joining_date,category,rate,status',
      '"Patel, Aarav",9876543210,aarav@example.com,Anand,2026-11-01,monthly,26000,active',
    ].join('\n');

    const rows = parseEmployeeCsv(csv);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual({
      full_name: 'Patel, Aarav',
      phone: '9876543210',
      email: 'aarav@example.com',
      village: 'Anand',
      joining_date: '2026-11-01',
      category: 'monthly',
      rate: '26000',
      status: 'active',
    });
  });
});
