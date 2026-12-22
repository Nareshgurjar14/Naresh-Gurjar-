import {
  Calendar,
  ChevronRight,
  ClipboardCheck,
  Store,
  UserCheck,
  Users,
  UtensilsCrossed,
  Wallet,
} from 'lucide-react';
import { formatINR, formatMonthLabel, formatSignedINR, getMonthOptions, getYearOptions } from '../lib/format';
import type {
  AccountLedgerSummary,
  Branch,
  MessAccount,
  RegularDietCalculation,
  TransferRequest,
  UserMapping,
} from '../types/mess';
import { MessLogo } from './GlassUI';

export type AppSection =
  | 'dashboard'
  | 'accounts'
  | 'profile'
  | 'diet'
  | 'transfers'
  | 'reports'
  | 'settings';

interface DashboardViewProps {
  branch: Branch;
  userMapping: UserMapping;
  monthKey: string;
  onMonthChange: (monthKey: string) => void;
  accounts: MessAccount[];
  summaries: Map<string, AccountLedgerSummary>;
  regularCalc: RegularDietCalculation;
  transfers: TransferRequest[];
  onNavigate: (section: AppSection, accountCategory?: 'consumer' | 'seller' | 'manager') => void;
}

export function DashboardView({
  branch,
  userMapping,
  monthKey,
  onMonthChange,
  accounts,
  summaries,
  regularCalc,
  transfers,
  onNavigate,
}: DashboardViewProps) {
  const [curYear, curMonth] = monthKey.split('-');
  const monthOptions = getMonthOptions();
  const yearOptions = getYearOptions();

  let totalToPay = 0;
  let totalToReceive = 0;
  let activeRegularConsumers = 0;
  let activeIrregularConsumers = 0;
  let totalConsumers = 0;
  let totalSellers = 0;

  for (const acc of accounts) {
    const s = summaries.get(acc.id);
    if (s) {
      totalToPay += s.toPay;
      totalToReceive += s.toReceive;
    }
    if (acc.accountType === 'consumer') {
      totalConsumers += 1;
      if (acc.status === 'active') {
        if (acc.dietType === 'regular') activeRegularConsumers += 1;
        else activeIrregularConsumers += 1;
      }
    } else if (acc.accountType === 'seller') {
      totalSellers += 1;
    }
  }

  const netBalance = totalToPay - totalToReceive;
  const netFmt = formatSignedINR(netBalance);
  const pendingApprovals = transfers.filter((t) => t.status === 'pending').length;

  return (
    <div className="space-y-5">
      {/* Header Banner matching attached Dashboard reference */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-semibold text-sky-700 dark:text-sky-300 mb-0.5">
            <span>Welcome Sir</span>
            <span aria-hidden="true">·</span>
            <span>{userMapping.name}</span>
            <span aria-hidden="true">·</span>
            <span className="capitalize">Food {userMapping.role}</span>
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight truncate">
            {branch.branchName}
          </h2>
        </div>

        {/* Month & Year Selector */}
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <div className="glass-panel rounded-2xl px-3 py-2 flex items-center gap-2">
            <Calendar className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
            <select
              aria-label="Select month"
              value={curMonth}
              onChange={(e) => onMonthChange(`${curYear}-${e.target.value}`)}
              className="bg-transparent text-sm font-semibold text-[var(--text-primary)] outline-none cursor-pointer pr-1"
            >
              {monthOptions.map((m) => (
                <option key={m.value} value={m.value} className="text-slate-900">
                  {m.label}
                </option>
              ))}
            </select>
            <select
              aria-label="Select year"
              value={curYear}
              onChange={(e) => onMonthChange(`${e.target.value}-${curMonth}`)}
              className="bg-transparent text-sm font-semibold text-[var(--text-primary)] outline-none cursor-pointer font-mono-num"
            >
              {yearOptions.map((y) => (
                <option key={y} value={String(y)} className="text-slate-900">
                  {y}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Primary Balance Summary Row (single Net Balance card) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="glass-panel-strong rounded-3xl p-5 flex items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-[var(--text-secondary)]">Net Balance</p>
            <p
              className={`font-display text-3xl font-extrabold font-mono-num ${
                netFmt.direction === 'pay'
                  ? 'text-pay'
                  : netFmt.direction === 'receive'
                    ? 'text-receive'
                    : 'text-[var(--text-primary)]'
              }`}
            >
              {netFmt.amount}
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              {netFmt.label} · {formatMonthLabel(monthKey)}
            </p>
          </div>
          <div
            className={`w-12 h-12 rounded-2xl border flex items-center justify-center shrink-0 ${
              netFmt.direction === 'pay'
                ? 'bg-rose-500/12 border-rose-500/20 text-pay'
                : netFmt.direction === 'receive'
                  ? 'bg-emerald-500/12 border-emerald-500/20 text-receive'
                  : 'bg-sky-500/12 border-sky-500/20 text-sky-600 dark:text-sky-300'
            }`}
          >
            <Wallet className="w-6 h-6" />
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('transfers')}
          className="glass-panel-strong glass-interactive rounded-3xl p-5 flex items-center justify-between gap-4 text-left cursor-pointer"
        >
          <div className="space-y-1">
            <p className="text-xs font-semibold text-[var(--text-secondary)]">Pending Approvals</p>
            <p className="font-display text-3xl font-extrabold text-pending font-mono-num">
              {pendingApprovals}
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              {pendingApprovals === 0 ? 'All transfers reviewed' : 'Tap to approve or reject'}
            </p>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-amber-500/12 border border-amber-500/20 flex items-center justify-center shrink-0">
            <ClipboardCheck className="w-6 h-6 text-pending" />
          </div>
        </button>
      </div>

      {/* Diet Pricing & Active Diet Accounts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-bold">
              Diet Pricing ({formatMonthLabel(monthKey).split(' ')[0]})
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('diet')}
              className="text-xs font-semibold text-sky-700 dark:text-sky-300 hover:underline cursor-pointer flex items-center gap-0.5"
            >
              Manage Pricing
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3.5">
            <button
              type="button"
              onClick={() => onNavigate('diet')}
              className="glass-panel glass-interactive rounded-3xl p-4 sm:p-5 text-left space-y-2.5 cursor-pointer"
            >
              <div className="w-10 h-10 rounded-xl bg-sky-500/14 border border-sky-500/20 flex items-center justify-center">
                <Calendar className="w-5 h-5 text-sky-600 dark:text-sky-300" />
              </div>
              <div>
                <p className="text-xs font-medium text-[var(--text-secondary)]">Regular Diet Price</p>
                <p className="font-display text-2xl font-extrabold font-mono-num mt-0.5">
                  {formatINR(regularCalc.perRegularConsumerCost)}
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">Auto / month</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('diet')}
              className="glass-panel glass-interactive rounded-3xl p-4 sm:p-5 text-left space-y-2.5 cursor-pointer"
            >
              <div className="w-10 h-10 rounded-xl bg-sky-500/14 border border-sky-500/20 flex items-center justify-center">
                <UtensilsCrossed className="w-5 h-5 text-sky-600 dark:text-sky-300" />
              </div>
              <div>
                <p className="text-xs font-medium text-[var(--text-secondary)]">Irregular Diet Price</p>
                <p className="font-display text-2xl font-extrabold font-mono-num mt-0.5">
                  {formatINR(branch.currentIrregularPrice)}
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">Configurable / diet</p>
              </div>
            </button>
          </div>
        </section>

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-bold">Active Diet Accounts</h3>
            <span className="text-xs text-[var(--text-muted)] font-mono-num">
              {totalConsumers} Consumers · {totalSellers} Sellers
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3.5">
            <button
              type="button"
              onClick={() => onNavigate('accounts', 'consumer')}
              className="glass-panel glass-interactive rounded-3xl p-4 sm:p-5 text-left space-y-2.5 cursor-pointer"
            >
              <div className="w-10 h-10 rounded-xl bg-sky-500/14 border border-sky-500/20 flex items-center justify-center">
                <Users className="w-5 h-5 text-sky-600 dark:text-sky-300" />
              </div>
              <div>
                <p className="text-xs font-medium text-[var(--text-secondary)]">Active Regular</p>
                <p className="font-display text-2xl font-extrabold font-mono-num mt-0.5">
                  {activeRegularConsumers}
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">Monthly subscribers</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('accounts', 'consumer')}
              className="glass-panel glass-interactive rounded-3xl p-4 sm:p-5 text-left space-y-2.5 cursor-pointer"
            >
              <div className="w-10 h-10 rounded-xl bg-sky-500/14 border border-sky-500/20 flex items-center justify-center">
                <UserCheck className="w-5 h-5 text-sky-600 dark:text-sky-300" />
              </div>
              <div>
                <p className="text-xs font-medium text-[var(--text-secondary)]">Active Irregular</p>
                <p className="font-display text-2xl font-extrabold font-mono-num mt-0.5">
                  {activeIrregularConsumers}
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">Per-meal basis</p>
              </div>
            </button>
          </div>
        </section>
      </div>

      {/* Accounts Quick Access (matching mockup bottom row) */}
      <section className="space-y-3">
        <h3 className="font-display text-base font-bold">Accounts</h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <button
            type="button"
            onClick={() => onNavigate('accounts', 'consumer')}
            className="glass-panel glass-interactive rounded-2xl p-4 flex items-center justify-between gap-3 cursor-pointer"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/14 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                <Users className="w-5 h-5" />
              </div>
              <div className="text-left min-w-0">
                <p className="font-display font-bold text-sm truncate">Food Consumer</p>
                <p className="text-xs text-[var(--text-muted)] font-mono-num">
                  {totalConsumers} Accounts
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('accounts', 'seller')}
            className="glass-panel glass-interactive rounded-2xl p-4 flex items-center justify-between gap-3 cursor-pointer"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-rose-500/14 text-rose-700 dark:text-rose-300 flex items-center justify-center shrink-0">
                <Store className="w-5 h-5" />
              </div>
              <div className="text-left min-w-0">
                <p className="font-display font-bold text-sm truncate">Food Seller</p>
                <p className="text-xs text-[var(--text-muted)] font-mono-num">
                  {totalSellers} Accounts
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('accounts', 'manager')}
            className="glass-panel glass-interactive rounded-2xl p-4 flex items-center justify-between gap-3 cursor-pointer"
          >
            <div className="flex items-center gap-3 min-w-0">
              <MessLogo className="w-10 h-10" rounded="rounded-xl" />
              <div className="text-left min-w-0">
                <p className="font-display font-bold text-sm truncate">Food Manager</p>
                <p className="text-xs text-[var(--text-muted)] truncate">Branch Account</p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
          </button>
        </div>
      </section>
    </div>
  );
}
