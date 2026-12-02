import { useMemo, useState } from 'react';
import {
  fmtCycle,
  fmtDate,
  incomeByCategory,
  monthlyFlow,
  netWorth,
  shiftCycle,
  cycleRange,
  spendByCategory,
  summarize,
  today,
  yearRange,
  type DateRange,
} from '../engine';
import { useApp } from '../data/store';
import { usePeriod } from '../data/ui';
import { useIsMobile } from '../lib/hooks';
import { Symbol } from '../ui/brand';
import { FlowBars, RankBars } from '../ui/charts';
import { Button, Card, Money, PageHeader, SectionHead, Segmented, Stat } from '../ui/primitives';
import { PeriodSwitch } from './Shell';
import { categoryColor } from '../ui/colors';

type Span = 'period' | 'quarter' | 'year';

export function Reports() {
  const ledger = useApp((s) => s.ledger);
  const settings = useApp((s) => s.settings);
  const mobile = useIsMobile();
  const { range: periodRange, anchor } = usePeriod();
  const [span, setSpan] = useState<Span>('period');
  const t0 = today();

  const range: DateRange = useMemo(() => {
    if (span === 'period') return periodRange;
    if (span === 'year') return yearRange(anchor);
    const from = cycleRange(shiftCycle(anchor, -2, settings.cycleStartDay), settings.cycleStartDay).from;
    return { from, to: periodRange.to };
  }, [span, periodRange, anchor, settings.cycleStartDay]);

  const r = useMemo(() => {
    const sum = summarize(ledger.transactions, range);
    const cats = new Map(ledger.categories.map((c) => [c.id, c]));
    const spend = [...spendByCategory(ledger.transactions, range).entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    const inc = [...incomeByCategory(ledger.transactions, range).entries()].sort((a, b) => b[1] - a[1]);
    const flow = monthlyFlow(ledger.transactions, range.to, span === 'year' ? 12 : 6);
    const savingsRate = sum.income > 0 ? sum.net / sum.income : null;
    const merchants = new Map<string, number>();
    for (const t of ledger.transactions) {
      if (t.type !== 'expense' || !t.merchant || t.date < range.from || t.date > range.to) continue;
      merchants.set(t.merchant, (merchants.get(t.merchant) ?? 0) + t.amount);
    }
    const topMerchants = [...merchants.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    const days = Math.max(1, Math.round((Math.min(+new Date(range.to), +new Date(t0)) - +new Date(range.from)) / 86400000) + 1);
    return {
      sum,
      spend: spend.map(([id, v]) => ({ id, name: cats.get(id)?.name ?? 'Uncategorised', value: v, color: categoryColor(cats.get(id)) })),
      inc: inc.map(([id, v]) => ({ id, name: cats.get(id)?.name ?? 'Other', value: v, color: categoryColor(cats.get(id)) })),
      flow,
      savingsRate,
      topMerchants,
      avgDaily: Math.round(sum.expense / days),
      nw: netWorth(ledger, range.to),
    };
  }, [ledger, range, span, t0]);

  const label = span === 'period' ? fmtCycle(range) : span === 'year' ? `Year ${range.from.slice(0, 4)}` : `${fmtDate(range.from)} – ${fmtDate(range.to)}`;

  return (
    <div className="page report">
      <PageHeader
        title="Reports"
        sub={label}
        actions={
          <>
            <Segmented size="sm" label="Span" value={span} onChange={setSpan} options={[{ value: 'period', label: 'Month' }, { value: 'quarter', label: '3 months' }, { value: 'year', label: 'Year' }]} />
            {!mobile && <PeriodSwitch />}
            <Button variant="secondary" icon="download" onClick={() => window.print()}>
              PDF
            </Button>
          </>
        }
      />

      {/* Branded cover — only visible when printing / saving as PDF */}
      <section className="print-cover tex-monogram" aria-hidden>
        <Symbol size={44} />
        <h1>Financial report</h1>
        <p>{label}</p>
        <p className="muted">
          {settings.name ? `${settings.name} · ` : ''}Generated {fmtDate(t0, 'long')}
        </p>
        <span className="print-wm">POCKET</span>
      </section>

      <section className="card mat-solid stat-row stat-row-4">
        <Stat glyph="+" tone="pos" label="Income" value={<Money value={r.sum.income} decimals="never" />} />
        <Stat glyph="−" tone="neg" label="Spending" value={<Money value={r.sum.expense} decimals="never" />} sub={r.sum.refunds ? <>after <Money value={r.sum.refunds} decimals="never" /> refunds</> : undefined} />
        <Stat glyph="=" tone="accent" label="Net" value={<Money value={r.sum.net} plus decimals="never" />} sub={r.savingsRate != null ? `${Math.round(r.savingsRate * 100)}% of income kept` : undefined} />
        <Stat label="Avg. daily spend" value={<Money value={r.avgDaily} decimals="never" />} />
      </section>

      <Card>
        <SectionHead
          title="Income and spending"
          sub={`Last ${span === 'year' ? 12 : 6} months`}
          action={
            <div className="chart-legend">
              <span>
                <i className="chart-key chart-key-pos chart-key-bar" />
                Income
              </span>
              <span>
                <i className="chart-key chart-key-hatch" />
                Spending
              </span>
            </div>
          }
        />
        <FlowBars data={r.flow} label="Monthly income and spending" height={mobile ? 200 : 240} />
      </Card>

      <div className="two-col">
        <Card>
          <SectionHead title="Where it went" sub="Spending by category, net of refunds" />
          {r.spend.length ? <RankBars items={r.spend.slice(0, 10)} total={r.sum.expense} /> : <p className="muted-note">No spending in this range.</p>}
        </Card>
        <div className="stack">
          <Card>
            <SectionHead title="Where it came from" />
            {r.inc.length ? <RankBars items={r.inc} total={r.sum.income} /> : <p className="muted-note">No income in this range.</p>}
          </Card>
          <Card>
            <SectionHead title="Top merchants" />
            {r.topMerchants.length ? (
              <ol className="merchant-list">
                {r.topMerchants.map(([m, v], i) => (
                  <li key={m}>
                    <span className="num muted">{i + 1}</span>
                    <span>{m}</span>
                    <Money value={v} decimals="never" />
                  </li>
                ))}
              </ol>
            ) : (
              <p className="muted-note">Add merchants to transactions to see who you pay most.</p>
            )}
          </Card>
          <Card>
            <SectionHead title={`Net worth on ${fmtDate(range.to)}`} />
            <div className="nw-line">
              <Money value={r.nw.net} decimals="never" className="stat-value" />
              <span className="muted">
                Assets <Money value={r.nw.assets} decimals="never" /> · Owed <Money value={r.nw.liabilities} decimals="never" />
              </span>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

/** Mobile "Insights" hub: monthly plan, budgets and reports. */
export function Insights() {
  return (
    <div className="page">
      <PageHeader title="Insights" />
      <div className="hub">
        <a className="card mat-solid hub-item" href="#/plan">
          <strong>Monthly plan</strong>
          <span>Budget vs actual: income, bills, savings, expenses, debt, and what's left to spend</span>
        </a>
        <a className="card mat-solid hub-item" href="#/budgets">
          <strong>Budgets</strong>
          <span>Category limits and how fast you're spending</span>
        </a>
        <a className="card mat-solid hub-item" href="#/reports">
          <strong>Reports</strong>
          <span>Trends, categories, merchants, PDF export</span>
        </a>
      </div>
    </div>
  );
}
