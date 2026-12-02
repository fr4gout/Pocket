import { useMemo } from 'react';
import {
  ACCOUNT_TYPE_LABEL,
  balances,
  balanceSeries,
  budgetStatuses,
  creditStatus,
  cumulativeSpend,
  cycleRange,
  fmtDate,
  monthlyPlan,
  netWorth,
  sortTx,
  spendByCategory,
  summarize,
  today,
  upcoming,
  addDays,
  diffDays,
  groupTotals,
  GROUP_LABEL,
  type DateRange,
} from '../engine';
import { CheckNudge, checkAge, CHECK_EVERY } from './Check';
import { useApp } from '../data/store';
import { openTxForm, usePeriod } from '../data/ui';
import { navigate, useIsMobile } from '../lib/hooks';
import { LineChart, RankBars } from '../ui/charts';
import { ACCOUNT_ICON } from '../ui/icons';
import { ACCOUNT_COLOR, categoryColor } from '../ui/colors';
import { Button, Card, Empty, Glyph, Money, Progress, SectionHead, Stat, useHidden } from '../ui/primitives';
import { PeriodSwitch } from './Shell';
import { TxRow } from './Transactions';

export function Overview() {
  const ledger = useApp((s) => s.ledger);
  const name = useApp((s) => s.settings.name);
  const checkedAt = useApp((s) => s.settings.checkedAt);
  const hidden = useHidden();
  const startDay = useApp((s) => s.settings.cycleStartDay);
  const mobile = useIsMobile();
  const { range, isCurrent } = usePeriod();
  const t0 = today();

  const data = useMemo(() => {
    const nw = netWorth(ledger);
    const bal = balances(ledger);
    const sum = summarize(ledger.transactions, range);
    const plan = monthlyPlan(ledger, range);
    const prevRange: DateRange = cycleRange(addDays(range.from, -1), startDay);
    const prev = summarize(ledger.transactions, { from: prevRange.from, to: addDays(prevRange.from, Math.min(diffDays(range.from, isCurrent ? t0 : range.to), diffDays(prevRange.from, prevRange.to))) });
    const spend = [...spendByCategory(ledger.transactions, range).entries()]
      .filter(([, v]) => v > 0)
      .sort((a, b) => b[1] - a[1]);
    const cats = new Map(ledger.categories.map((c) => [c.id, c]));
    const top = spend.slice(0, 5).map(([id, v]) => ({ id, name: cats.get(id)?.name ?? 'Uncategorised', value: v, icon: cats.get(id)?.icon, color: categoryColor(cats.get(id)) }));
    const otherVal = spend.slice(5).reduce((s, [, v]) => s + v, 0);
    if (otherVal > 0) top.push({ id: 'other', name: `${spend.length - 5} more`, value: otherVal, icon: 'dots', color: 'var(--text-3)' });
    const cum = cumulativeSpend(ledger.transactions, range.from);
    // Trim the current series at today so the line doesn't flatline into the future.
    const current = isCurrent ? cum.current.filter((p) => p.date <= t0) : cum.current;
    const bs = balanceSeries(ledger, { from: addDays(t0, -89), to: t0 });
    const budgets = budgetStatuses(
      ledger.budgets.filter((b) => cats.get(b.categoryId)?.kind === 'expense' && b.amount > 0),
      ledger.transactions,
      range,
      t0,
    ).sort((a, b) => b.progress - a.progress);
    const bills = upcoming(ledger.bills, t0, 14).slice(0, 5);
    const groups = groupTotals(ledger);
    return { nw, bal, sum, prev, top, cum: { current, previous: cum.previous }, bs, budgets, bills, plan, cats, groups };
  }, [ledger, range, isCurrent, t0, startDay]);

  if (ledger.accounts.length === 0) {
    return (
      <div className="page">
        <Greeting name={name} />
        <Empty
          icon="wallet"
          watermark
          title="Add your first account"
          body="Start with where your money lives: cash in your wallet, a bank account, bKash or a card. Opening balances can be edited later."
          action={
            <Button variant="primary" icon="plus" onClick={() => navigate('/accounts/new')}>
              Add account
            </Button>
          }
        />
      </div>
    );
  }

  const { nw, sum, prev, top, cum, bs, budgets, bills, plan } = data;
  const spendDelta = prev.expense > 0 ? (sum.expense - prev.expense) / prev.expense : null;
  const recent = sortTx(ledger.transactions).slice(0, mobile ? 5 : 7);

  return (
    <div className="page overview">
      <div className="ov-top">
        <Greeting name={name} />
        {!mobile && <PeriodSwitch />}
      </div>

      {/* 1 — The balance: highest attention */}
      <section className="hero tex-grain" aria-label="Total balance">
        <div className="hero-main">
          <span className="hero-label">Net worth</span>
          <Money value={nw.net} animate className="hero-balance" decimals="never" />
          <div className="hero-sub">
            <span>
              Assets <Money value={nw.assets} decimals="never" />
            </span>
            {nw.liabilities > 0 && (
              <span>
                Owed <Money value={nw.liabilities} decimals="never" />
              </span>
            )}
            <span className="hero-sub-strong">
              Left to spend <Money value={plan.leftToSpend} decimals="never" />
            </span>
          </div>
        </div>
        <div className="hero-chart">
          <LineChart label="Total balance, last 90 days" height={mobile ? 96 : 120} series={[{ name: 'Balance', points: bs.filter((_, i) => i % 2 === 0 || i === bs.length - 1), style: 'accent', area: true }]} />
        </div>
      </section>

      <CheckNudge compact />

      {/* 2 — Income / Expenses / Net */}
      <section className="ov-stats card mat-solid">
        <Stat glyph="+" tone="pos" label="Income" value={<Money value={sum.income} animate decimals="never" />} sub={`${plan.income.budget ? `of ${hidden ? '••••' : formatShort(plan.income.budget)} planned` : 'this period'}`} />
        <Stat
          glyph="−"
          tone="neg"
          label="Spending"
          value={<Money value={sum.expense} animate decimals="never" />}
          sub={spendDelta == null ? 'this period' : `${spendDelta > 0 ? '↑' : '↓'} ${Math.abs(Math.round(spendDelta * 100))}% vs. same point last period`}
        />
        <Stat glyph="=" tone="accent" label="Net cash flow" value={<Money value={sum.net} plus animate decimals="never" />} sub={sum.refunds ? `includes ${hidden ? '••••' : formatShort(sum.refunds)} refunded` : 'income minus spending'} />
      </section>

      <div className="ov-grid">
        {/* 3 — Spending overview */}
        <Card className="ov-spending">
          <SectionHead
            title="Spending"
            sub="Cumulative this period vs. last"
            action={
              <div className="chart-legend">
                <span>
                  <i className="chart-key chart-key-neg" />
                  This period
                </span>
                <span>
                  <i className="chart-key chart-key-dashed" />
                  Last period
                </span>
              </div>
            }
          />
          <LineChart
            label="Cumulative spending this period compared with last period"
            height={mobile ? 170 : 210}
            xFormat="dom"
            series={[
              { name: 'Last period', points: cum.previous, style: 'dashed' },
              { name: 'This period', points: cum.current, style: 'neg', area: true },
            ]}
          />
          {top.length > 0 ? (
            <div className="ov-rank">
              <RankBars items={top} total={sum.expense} />
            </div>
          ) : (
            <p className="muted-note">No spending recorded in this period yet.</p>
          )}
        </Card>

        {/* 4 — Where your money is: cash / bank / mobile banking / savings / cards */}
        <Card className="ov-accounts">
          <SectionHead
            title="Where your money is"
            action={
              <Button variant="ghost" size="sm" iconRight="chevronRight" onClick={() => navigate('/accounts')}>
                All
              </Button>
            }
          />
          <div className="where">
            <div className="where-bar" aria-hidden>
              {data.groups
                .filter((g) => g.group !== 'credit' && g.total > 0)
                .map((g) => (
                  <i key={g.group} className={`where-seg where-${g.group}`} style={{ flexGrow: g.total }} />
                ))}
            </div>
            {data.groups.map((g) => (
              <div key={g.group} className="where-group">
                <div className="where-head">
                  <i className={`where-dot where-${g.group}`} />
                  <span>{GROUP_LABEL[g.group]}</span>
                  <Money value={g.group === 'credit' ? -g.total : g.total} decimals="never" className={`where-total${g.group === 'credit' && g.total < 0 ? ' is-neg' : ''}`} />
                </div>
                <ul className="acc-mini">
                  {g.accounts.slice(0, 4).map((a) => {
                    const b = data.bal.get(a.id) ?? 0;
                    const cs = a.type === 'credit' ? creditStatus(a, b) : null;
                    const age = checkAge(checkedAt, a, t0);
                    const due = age == null || age >= CHECK_EVERY;
                    return (
                      <li key={a.id}>
                        <a href={`#/accounts/${a.id}`} className="acc-mini-row">
                          <Glyph icon={ACCOUNT_ICON[a.type]} size="sm" color={ACCOUNT_COLOR[a.type]} />
                          <span className="acc-mini-name">
                            {a.name}
                            <small className={due && age != null ? 'is-due' : undefined}>{cs ? `${Math.round(cs.utilisation * 100)}% of limit used` : due ? (age == null ? 'Not checked yet' : `Checked ${age}d ago`) : ACCOUNT_TYPE_LABEL[a.type]}</small>
                          </span>
                          <Money value={b} className={`acc-mini-bal${b < 0 ? ' is-neg' : ''}`} />
                        </a>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
          <Button variant="secondary" size="sm" icon="scale" className="where-check" onClick={() => navigate('/check')}>
            Check balances
          </Button>
        </Card>

        {/* 5 — Recent */}
        <Card className="ov-recent" pad={false}>
          <div className="card-pad-h">
            <SectionHead
              title="Recent"
              action={
                <Button variant="ghost" size="sm" iconRight="chevronRight" onClick={() => navigate('/transactions')}>
                  All
                </Button>
              }
            />
          </div>
          {recent.length ? (
            <div className="tx-list">
              {recent.map((t) => (
                <TxRow key={t.id} t={t} ledger={ledger} />
              ))}
            </div>
          ) : (
            <div className="card-pad-h">
              <p className="muted-note">
                Nothing yet.{' '}
                <button className="link" onClick={() => openTxForm()}>
                  Add a transaction
                </button>
              </p>
            </div>
          )}
        </Card>

        {/* 6 — Budgets */}
        <Card className="ov-budgets">
          <SectionHead
            title="Budgets"
            action={
              <Button variant="ghost" size="sm" iconRight="chevronRight" onClick={() => navigate('/budgets')}>
                Manage
              </Button>
            }
          />
          {budgets.length ? (
            <ul className="bud-mini">
              {budgets.slice(0, 5).map((b) => (
                <li key={b.budget.id}>
                  <div className="bud-mini-top">
                    <span>{data.cats.get(b.budget.categoryId)?.name}</span>
                    <span className="num">
                      <Money value={b.spent} decimals="never" /> <span className="muted">/ <Money value={b.budget.amount} decimals="never" /></span>
                    </span>
                  </div>
                  <Progress value={b.progress} state={b.state} label={`${data.cats.get(b.budget.categoryId)?.name} budget`} />
                  {b.state === 'over' && <span className="bud-flag">Over by <Money value={-b.remaining} decimals="never" /></span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted-note">
              No budgets yet.{' '}
              <a className="link" href="#/budgets">
                Set a monthly limit
              </a>
            </p>
          )}
        </Card>

        {/* 7 — Upcoming bills */}
        <Card className="ov-bills">
          <SectionHead
            title="Upcoming"
            sub="Next 14 days"
            action={
              <Button variant="ghost" size="sm" iconRight="chevronRight" onClick={() => navigate('/bills')}>
                Bills
              </Button>
            }
          />
          {bills.length ? (
            <ul className="due-list">
              {bills.map((o) => (
                <li key={o.bill.id + o.date}>
                  <span className={`due-date${o.date <= addDays(t0, 3) ? ' is-soon' : ''}`}>
                    <strong className="num">{fmtDate(o.date).split(' ')[0]}</strong>
                    <small>{fmtDate(o.date).split(' ')[1]}</small>
                  </span>
                  <span className="due-name">
                    {o.bill.name}
                    <small>{fmtDate(o.date, 'relative')}</small>
                  </span>
                  <Money value={o.bill.amount} decimals="never" className="due-amt" />
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted-note">Nothing due in the next two weeks.</p>
          )}
        </Card>
      </div>
    </div>
  );
}

function Greeting({ name }: { name: string }) {
  const h = new Date().getHours();
  const part = h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  return (
    <div className="greeting">
      <h1 className="page-title">
        {part}
        {name ? `, ${name}` : ''}
      </h1>
      <p className="page-sub">{fmtDate(today(), 'long')}</p>
    </div>
  );
}

function formatShort(v: number) {
  return '৳' + new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(Math.round(v / 100));
}
