import { useMemo } from 'react';
import { Download } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  exportToCSV,
  formatIndianDateNumeric,
  formatINR,
  formatMonthLabel,
  formatSignedINR,
  getCategoryLabel,
} from '../lib/format';
import type {
  AccountLedgerSummary,
  Branch,
  LedgerTransaction,
  MessAccount,
  RegularDietCalculation,
} from '../types/mess';

interface ReportsViewProps {
  branch: Branch;
  monthKey: string;
  accounts: MessAccount[];
  summaries: Map<string, AccountLedgerSummary>;
  transactions: LedgerTransaction[];
  regularCalc: RegularDietCalculation;
}

export function ReportsView({
  branch,
  monthKey,
  accounts,
  summaries,
  transactions,
  regularCalc,
}: ReportsViewProps) {
  const groupChartData = useMemo(() => {
    const groups: Record<'consumer' | 'seller' | 'manager', { name: string; netBalance: number }> = {
      consumer: { name: 'Consumers', netBalance: 0 },
      seller: { name: 'Sellers', netBalance: 0 },
      manager: { name: 'Manager', netBalance: 0 },
    };
    for (const acc of accounts) {
      const s = summaries.get(acc.id);
      if (!s) continue;
      groups[acc.accountType].netBalance += s.netBalance;
    }
    return [groups.consumer, groups.seller, groups.manager];
  }, [accounts, summaries]);

  const totalNetFmt = useMemo(() => {
    const total = groupChartData.reduce((a, g) => a + g.netBalance, 0);
    return formatSignedINR(total);
  }, [groupChartData]);

  const monthTxs = useMemo(
    () => transactions.filter((t) => t.monthKey === monthKey),
    [transactions, monthKey],
  );

  const exportBalancesCSV = () => {
    const headers = [
      'User ID',
      'Name',
      'Role',
      'Status',
      'Diet Type',
      'Previous Pending',
      'Month Activity',
      'To Pay (INR)',
      'To Receive (INR)',
      'Net Balance',
    ];
    const rows = accounts.map((a) => {
      const s = summaries.get(a.id);
      return [
        a.userId,
        a.name,
        a.accountType,
        a.status,
        a.dietType,
        s?.previousPending || 0,
        s?.monthNet || 0,
        s?.toPay || 0,
        s?.toReceive || 0,
        s?.netBalance || 0,
      ];
    });
    exportToCSV(`${branch.branchName.replace(/\s+/g, '_')}_Balances_${monthKey}.csv`, headers, rows);
  };

  const exportLedgerCSV = () => {
    const headers = [
      'Transaction ID',
      'Date',
      'Account',
      'Role',
      'Category',
      'Amount (INR)',
      'Signed Effect',
      'Payment Method',
      'Description',
      'Entry By',
    ];
    const rows = monthTxs
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((t) => [
        t.txId,
        formatIndianDateNumeric(t.date),
        t.accountName,
        t.accountType,
        getCategoryLabel(t.category),
        t.amount,
        t.signedAmount,
        t.paymentMethod || '',
        t.description,
        t.entryByName,
      ]);
    exportToCSV(`${branch.branchName.replace(/\s+/g, '_')}_Ledger_${monthKey}.csv`, headers, rows);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-extrabold tracking-tight">Reports &amp; Statements</h2>
          <p className="text-sm text-[var(--text-secondary)]">
            {branch.branchName} · {formatMonthLabel(monthKey)}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={exportBalancesCSV}
            className="glass-panel px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Balances CSV
          </button>
          <button
            type="button"
            onClick={exportLedgerCSV}
            className="btn-azure px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Ledger CSV
          </button>
        </div>
      </div>

      {/* KPI Summary Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="glass-panel rounded-2xl p-4">
          <p className="text-xs text-[var(--text-muted)]">Net Balance</p>
          <p
            className={`font-display text-2xl font-extrabold font-mono-num mt-1 ${
              totalNetFmt.direction === 'pay'
                ? 'text-pay'
                : totalNetFmt.direction === 'receive'
                  ? 'text-receive'
                  : 'text-[var(--text-primary)]'
            }`}
          >
            {totalNetFmt.amount}{' '}
            <span className="text-xs font-semibold text-[var(--text-muted)]">{totalNetFmt.label}</span>
          </p>
        </div>
        <div className="glass-panel rounded-2xl p-4">
          <p className="text-xs text-[var(--text-muted)]">Auto Regular Cost</p>
          <p className="font-display text-2xl font-extrabold text-sky-700 dark:text-sky-300 font-mono-num mt-1">
            {formatINR(regularCalc.perRegularConsumerCost)}
          </p>
        </div>
        <div className="glass-panel rounded-2xl p-4">
          <p className="text-xs text-[var(--text-muted)]">Month Transactions</p>
          <p className="font-display text-2xl font-extrabold font-mono-num mt-1">
            {monthTxs.length}
          </p>
        </div>
      </div>

      {/* Chart */}
      <div className="glass-panel rounded-3xl p-5 sm:p-6">
        <h3 className="font-display text-base font-bold mb-4">
          Net Balance by Account Group
        </h3>
        <div className="h-[260px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={groupChartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(125,160,195,0.22)" />
              <XAxis dataKey="name" tick={{ fill: 'currentColor', fontSize: 12 }} />
              <YAxis tick={{ fill: 'currentColor', fontSize: 11 }} />
              <Tooltip
                formatter={(val: unknown) => {
                  const fmt = formatSignedINR(Number(val));
                  return `${fmt.amount} (${fmt.label})`;
                }}
                contentStyle={{
                  background: 'rgba(15, 36, 56, 0.92)',
                  border: '1px solid rgba(148, 202, 255, 0.25)',
                  borderRadius: 12,
                  color: '#fff',
                  fontSize: 12,
                }}
              />
              <Bar dataKey="netBalance" name="Net Balance" fill="#2589f5" radius={[8, 8, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Balance Statement Table */}
      <div className="glass-panel rounded-3xl p-5 sm:p-6 space-y-3 overflow-hidden">
        <h3 className="font-display text-base font-bold">Account Balance Statement</h3>
        <div className="overflow-x-auto -mx-2 px-2">
          <table className="w-full text-sm min-w-[680px]">
            <thead>
              <tr className="text-left text-xs text-[var(--text-muted)] border-b border-[var(--glass-hairline)]">
                <th className="py-2.5 pr-3 font-semibold">Account</th>
                <th className="py-2.5 px-2 font-semibold">Role</th>
                <th className="py-2.5 px-2 text-right font-semibold">Prev Pending</th>
                <th className="py-2.5 pl-2 text-right font-semibold">Net Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--glass-hairline)]">
              {accounts.map((a) => {
                const s = summaries.get(a.id);
                const netFmt = formatSignedINR(s?.netBalance || 0);
                const prevFmt = formatSignedINR(s?.previousPending || 0);
                return (
                  <tr key={a.id} className="hover:bg-sky-500/5">
                    <td className="py-3 pr-3">
                      <p className="font-semibold">{a.name}</p>
                      <p className="text-[11px] text-[var(--text-muted)] font-mono-num">{a.userId}</p>
                    </td>
                    <td className="py-3 px-2 capitalize text-xs text-[var(--text-secondary)]">
                      {a.accountType}
                      {a.accountType === 'consumer' ? ` · ${a.dietType}` : ''}
                    </td>
                    <td className="py-3 px-2 text-right font-mono-num text-xs">
                      {prevFmt.amount} <span className="text-[10px] text-[var(--text-muted)]">{prevFmt.label}</span>
                    </td>
                    <td
                      className={`py-3 pl-2 text-right font-mono-num font-bold ${
                        netFmt.direction === 'pay'
                          ? 'text-pay'
                          : netFmt.direction === 'receive'
                            ? 'text-receive'
                            : 'text-[var(--text-primary)]'
                      }`}
                    >
                      {netFmt.amount} <span className="text-[10px] font-medium">{netFmt.label}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
