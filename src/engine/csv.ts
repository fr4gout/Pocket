import { isISODate } from './dates';
import { parseMoney, toDecimalString } from './money';
import type { ID, Ledger, Transaction, TxType } from './types';

/* RFC 4180 CSV with formula-injection protection on export. */

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some((f) => f.trim() !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== '')) rows.push(row);
  return rows;
}

function cell(v: string): string {
  // Neutralise spreadsheet formula injection.
  let out = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  if (/[",\n\r]/.test(out)) out = `"${out.replace(/"/g, '""')}"`;
  return out;
}

export const CSV_HEADERS = ['date', 'type', 'amount', 'account', 'to_account', 'category', 'description', 'merchant'] as const;

export function toCsv(txs: Transaction[], ledger: Pick<Ledger, 'accounts' | 'categories'>): string {
  const acc = new Map(ledger.accounts.map((a) => [a.id, a.name]));
  const cat = new Map(ledger.categories.map((c) => [c.id, c.name]));
  const lines = [CSV_HEADERS.join(',')];
  for (const t of txs) {
    lines.push(
      [
        t.date,
        t.type,
        toDecimalString(t.amount),
        t.accountId ? acc.get(t.accountId) ?? '' : '',
        t.toAccountId ? acc.get(t.toAccountId) ?? '' : '',
        t.categoryId ? cat.get(t.categoryId) ?? '' : '',
        t.description,
        t.merchant ?? '',
      ]
        .map(cell)
        .join(','),
    );
  }
  return '﻿' + lines.join('\r\n') + '\r\n';
}

export interface ImportRow {
  line: number;
  draft?: Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'>;
  error?: string;
  duplicate?: boolean;
  /** Names that did not match an existing account/category. */
  missing?: { account?: string; toAccount?: string; category?: string };
}

const TYPE_ALIASES: Record<string, TxType> = {
  income: 'income',
  credit: 'income',
  in: 'income',
  expense: 'expense',
  debit: 'expense',
  out: 'expense',
  transfer: 'transfer',
  refund: 'refund',
};

function normaliseDate(v: string): string | null {
  const t = v.trim();
  if (isISODate(t)) return t;
  // DD/MM/YYYY or DD-MM-YYYY (Bangladesh convention)
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  if (m) {
    const iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    return isISODate(iso) ? iso : null;
  }
  return null;
}

export function dupKey(t: Pick<Transaction, 'date' | 'type' | 'amount' | 'accountId' | 'description'>): string {
  return [t.date, t.type, t.amount, t.accountId ?? '', t.description.trim().toLowerCase().replace(/\s+/g, ' ')].join('|');
}

/**
 * Map CSV rows onto drafts. Header names are matched case-insensitively.
 * A single signed "amount" column is supported when "type" is absent.
 */
export function mapImport(rows: string[][], ledger: Ledger): ImportRow[] {
  if (rows.length === 0) return [];
  const header = rows[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
  const col = (name: string, ...alts: string[]) => {
    for (const n of [name, ...alts]) {
      const i = header.indexOf(n);
      if (i >= 0) return i;
    }
    return -1;
  };
  const iDate = col('date');
  const iType = col('type');
  const iAmount = col('amount');
  const iAcc = col('account');
  const iTo = col('to_account', 'to');
  const iCat = col('category');
  const iDesc = col('description', 'note', 'details');
  const iMerch = col('merchant', 'payee');

  if (iDate < 0 || iAmount < 0) {
    return [{ line: 1, error: 'CSV needs at least "date" and "amount" columns' }];
  }

  const accByName = new Map(ledger.accounts.map((a) => [a.name.trim().toLowerCase(), a.id]));
  const catByName = new Map(ledger.categories.map((c) => [`${c.kind}:${c.name.trim().toLowerCase()}`, c.id]));
  const existing = new Set(ledger.transactions.map(dupKey));
  const seen = new Set<string>();
  const defaultAccount: ID | undefined = ledger.accounts.find((a) => !a.archived)?.id;

  const out: ImportRow[] = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const get = (i: number) => (i >= 0 ? (row[i] ?? '').trim() : '');
    const line = r + 1;
    const date = normaliseDate(get(iDate));
    if (!date) {
      out.push({ line, error: `Unrecognised date "${get(iDate)}"` });
      continue;
    }
    const raw = parseMoney(get(iAmount));
    if (raw === null || raw === 0) {
      out.push({ line, error: `Unrecognised amount "${get(iAmount)}"` });
      continue;
    }
    let type: TxType | undefined = iType >= 0 ? TYPE_ALIASES[get(iType).toLowerCase()] : undefined;
    if (iType >= 0 && get(iType) && !type) {
      out.push({ line, error: `Unknown type "${get(iType)}"` });
      continue;
    }
    if (!type) type = raw < 0 ? 'expense' : 'income';
    const amount = Math.abs(raw);

    const missing: ImportRow['missing'] = {};
    const accName = get(iAcc);
    let accountId = accName ? accByName.get(accName.toLowerCase()) : defaultAccount;
    if (!accountId) {
      missing.account = accName || '(none)';
    }
    let toAccountId: ID | undefined;
    if (type === 'transfer') {
      const toName = get(iTo);
      toAccountId = toName ? accByName.get(toName.toLowerCase()) : undefined;
      if (!toAccountId) missing.toAccount = toName || '(none)';
    }
    let categoryId: ID | undefined;
    const catName = get(iCat);
    if (catName && (type === 'income' || type === 'expense')) {
      categoryId = catByName.get(`${type}:${catName.toLowerCase()}`);
      if (!categoryId) missing.category = catName;
    }
    const draft = {
      type,
      amount,
      accountId: accountId ?? '',
      toAccountId,
      categoryId,
      date,
      description: get(iDesc).slice(0, 140),
      merchant: get(iMerch) || undefined,
    };
    const key = dupKey(draft);
    const duplicate = existing.has(key) || seen.has(key);
    seen.add(key);
    out.push({
      line,
      draft,
      duplicate,
      missing: Object.keys(missing).length ? missing : undefined,
      error: missing.account || missing.toAccount ? 'Account not found' : undefined,
    });
  }
  return out;
}
