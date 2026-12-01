const FORMULA_TRIGGERS = new Set(['=', '+', '-', '@', '\t', '\r']);

export const MAX_IMPORT_ROWS = 2000;

export function hasFormulaPrefix(value: string): boolean {
  if (!value) return false;
  return FORMULA_TRIGGERS.has(value[0] ?? '');
}

/**
 * Protects CSV/XLSX exports against spreadsheet formula injection (TRD §4.3).
 */
export function exportSanitize(value: string | number | null | undefined): string {
  if (value === null || value === undefined) {
    return '';
  }
  const str = String(value);
  if (hasFormulaPrefix(str)) {
    return `'${str}`;
  }
  return str;
}

export interface EmployeeCsvRow {
  full_name: string;
  phone: string;
  email: string;
  village: string;
  joining_date: string;
  category: string;
  rate: string;
  status: string;
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i] ?? '';
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

/**
 * Parses an employee onboarding CSV string into typed rows (up to 2,000 rows).
 */
export function parseEmployeeCsv(csvText: string): EmployeeCsvRow[] {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    return [];
  }

  const header = splitCsvLine(lines[0] ?? '').map((h) => h.toLowerCase());
  const dataLines = lines.slice(1);
  if (dataLines.length > MAX_IMPORT_ROWS) {
    throw new Error(`CSV exceeds maximum allowed ${MAX_IMPORT_ROWS} rows.`);
  }

  const colIndex = (name: string) => header.indexOf(name);

  return dataLines.map((line) => {
    const cells = splitCsvLine(line);
    const get = (col: string) => {
      const idx = colIndex(col);
      return idx >= 0 ? (cells[idx] ?? '') : '';
    };
    return {
      full_name: get('full_name'),
      phone: get('phone'),
      email: get('email'),
      village: get('village'),
      joining_date: get('joining_date'),
      category: get('category'),
      rate: get('rate') || get('monthly_salary') || get('daily_rate'),
      status: get('status') || 'active',
    };
  });
}
