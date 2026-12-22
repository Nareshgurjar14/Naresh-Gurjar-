import { useMemo, useState, type FormEvent } from 'react';
import { Calculator, History, Loader2, Trash2, UtensilsCrossed } from 'lucide-react';
import { formatReadableError } from '../lib/firebase';
import {
  formatIndianDate,
  formatINR,
  formatMonthLabel,
  getSafeMealLabel,
  getTodayISO,
} from '../lib/format';
import {
  applyRegularDietChargesForMonth,
  deleteDietEntry,
  updateIrregularDietPrice,
} from '../lib/firestoreService';
import type {
  Branch,
  DietEntry,
  DietPriceHistory,
  MessAccount,
  RegularDietCalculation,
  UserMapping,
} from '../types/mess';
import { ConfirmDialog } from './GlassUI';

interface DietManagementViewProps {
  branch: Branch;
  monthKey: string;
  accounts: MessAccount[];
  dietEntries: DietEntry[];
  priceHistory: DietPriceHistory[];
  regularCalc: RegularDietCalculation;
  userMapping: UserMapping;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export function DietManagementView({
  branch,
  monthKey,
  accounts,
  dietEntries,
  priceHistory,
  regularCalc,
  userMapping,
  onToast,
}: DietManagementViewProps) {
  const isManager = userMapping.role === 'manager';

  const [newPrice, setNewPrice] = useState(String(branch.currentIrregularPrice));
  const [effectiveDate, setEffectiveDate] = useState(getTodayISO());
  const [note, setNote] = useState('');
  const [priceBusy, setPriceBusy] = useState(false);

  const [applyOpen, setApplyOpen] = useState(false);
  const [applyBusy, setApplyBusy] = useState(false);

  const [mealFilter, setMealFilter] = useState<'all' | 'breakfast' | 'lunch' | 'dinner'>('all');
  const [deletingEntry, setDeletingEntry] = useState<DietEntry | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const regularConsumers = useMemo(
    () =>
      accounts.filter(
        (a) => a.accountType === 'consumer' && a.dietType === 'regular' && a.status === 'active',
      ),
    [accounts],
  );

  const monthDiets = useMemo(
    () =>
      dietEntries
        .filter((d) => d.monthKey === monthKey)
        .filter((d) => mealFilter === 'all' || d.mealType === mealFilter)
        .sort((a, b) => (a.date === b.date ? b.mealType.localeCompare(a.mealType) : b.date.localeCompare(a.date))),
    [dietEntries, monthKey, mealFilter],
  );

  const sortedHistory = useMemo(
    () =>
      [...priceHistory].sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate)),
    [priceHistory],
  );

  const handleUpdatePrice = async (e: FormEvent) => {
    e.preventDefault();
    const num = Number(newPrice);
    if (!Number.isFinite(num) || num < 0) {
      onToast('error', 'Please enter a valid price.');
      return;
    }
    setPriceBusy(true);
    try {
      await updateIrregularDietPrice({
        branchId: branch.id,
        price: num,
        effectiveDate,
        note,
        updatedByUid: userMapping.uid,
        updatedByName: userMapping.name,
      });
      setNote('');
      onToast('success', `Irregular diet price updated to ${formatINR(num)} effective ${formatIndianDate(effectiveDate)}.`);
    } catch (err) {
      onToast('error', formatReadableError(err));
    } finally {
      setPriceBusy(false);
    }
  };

  const handleApplyRegularCharges = async () => {
    if (regularConsumers.length === 0) {
      onToast('error', 'There are no active regular diet consumers to bill.');
      setApplyOpen(false);
      return;
    }
    setApplyBusy(true);
    try {
      const count = await applyRegularDietChargesForMonth({
        branchId: branch.id,
        monthKey,
        perConsumerCost: regularCalc.perRegularConsumerCost,
        regularConsumers,
        entryByUid: userMapping.uid,
        entryByName: userMapping.name,
      });
      setApplyOpen(false);
      onToast(
        'success',
        `Regular diet charge of ${formatINR(regularCalc.perRegularConsumerCost)} applied to ${count} active regular consumer${count === 1 ? '' : 's'} for ${formatMonthLabel(monthKey)}.`,
      );
    } catch (err) {
      onToast('error', formatReadableError(err));
    } finally {
      setApplyBusy(false);
    }
  };

  const handleDeleteDiet = async () => {
    if (!deletingEntry) return;
    setDeleteBusy(true);
    try {
      await deleteDietEntry(branch.id, deletingEntry);
      setDeletingEntry(null);
      onToast('success', 'Diet entry deleted and ledger recalculated.');
    } catch (err) {
      onToast('error', formatReadableError(err));
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display text-2xl font-extrabold tracking-tight">
          Diet Management &amp; Pricing
        </h2>
        <p className="text-sm text-[var(--text-secondary)]">
          Configure irregular diet rates and view automatic regular diet calculation for{' '}
          {formatMonthLabel(monthKey)}
        </p>
      </div>

      {/* Pricing Cards Split */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Regular Diet Price Automatic Calculation */}
        <div className="glass-panel-strong rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="font-display text-lg font-bold">Automatic Regular Diet Cost</h3>
              <p className="text-xs text-[var(--text-muted)]">
                Live formula calculated from the {formatMonthLabel(monthKey)} ledger
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-sky-500/14 flex items-center justify-center shrink-0">
              <Calculator className="w-5 h-5 text-sky-600 dark:text-sky-300" />
            </div>
          </div>

          <div className="rounded-2xl glass-panel-subtle p-4 space-y-2.5 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-secondary)]">Total To Pay Balance (All Accounts)</span>
              <span className="font-mono-num font-semibold text-pay">
                {formatINR(regularCalc.totalToPay)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-secondary)]">− Irregular Consumers To Receive</span>
              <span className="font-mono-num font-semibold text-receive">
                {formatINR(regularCalc.irregularToReceive)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-secondary)]">− Manager To Receive Balance</span>
              <span className="font-mono-num font-semibold text-receive">
                {formatINR(regularCalc.managerToReceive)}
              </span>
            </div>
            <div className="pt-2 border-t border-[var(--glass-hairline)] flex items-center justify-between font-semibold">
              <span>Net Pool Amount</span>
              <span className="font-mono-num">{formatINR(regularCalc.netPoolAmount)}</span>
            </div>
            <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span>÷ Active Regular Consumer Accounts</span>
              <span className="font-mono-num font-bold text-[var(--text-primary)]">
                {regularCalc.activeRegularCount} accounts
              </span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-1">
            <div>
              <p className="text-xs font-medium text-[var(--text-muted)]">
                Calculated Cost per Regular Consumer
              </p>
              <p className="font-display text-3xl font-extrabold font-mono-num text-sky-700 dark:text-sky-300">
                {formatINR(regularCalc.perRegularConsumerCost)}
              </p>
            </div>
            {isManager && (
              <button
                type="button"
                disabled={regularConsumers.length === 0}
                onClick={() => setApplyOpen(true)}
                className="btn-azure px-5 py-2.5 rounded-xl text-sm font-semibold cursor-pointer whitespace-nowrap"
              >
                Apply to {formatMonthLabel(monthKey).split(' ')[0]} Ledger
              </button>
            )}
          </div>
          <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
            Formula: (Total To Pay − Irregular Consumer &amp; Manager To Receive) ÷ Active Regular Consumers.
            Applying updates each active regular consumer&apos;s monthly entry idempotently without double-counting.
          </p>
        </div>

        {/* Irregular Diet Price Configuration */}
        <div className="glass-panel-strong rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="font-display text-lg font-bold">Irregular Diet Price</h3>
              <p className="text-xs text-[var(--text-muted)]">
                Current rate: <span className="font-mono-num font-bold text-[var(--text-primary)]">{formatINR(branch.currentIrregularPrice)}</span> / meal
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-sky-500/14 flex items-center justify-center shrink-0">
              <UtensilsCrossed className="w-5 h-5 text-sky-600 dark:text-sky-300" />
            </div>
          </div>

          {isManager ? (
            <form onSubmit={handleUpdatePrice} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">New Price (₹ / meal)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    required
                    value={newPrice}
                    onChange={(e) => setNewPrice(e.target.value)}
                    className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Effective Date</label>
                  <input
                    type="date"
                    required
                    value={effectiveDate}
                    onChange={(e) => setEffectiveDate(e.target.value)}
                    className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm font-mono-num"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Change Note (Optional)</label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. Updated due to seasonal vegetable rate"
                  className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={priceBusy}
                className="btn-azure w-full py-2.5 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                {priceBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                Update Irregular Diet Price
              </button>
            </form>
          ) : (
            <p className="text-sm text-[var(--text-secondary)]">
              Irregular diet prices are configured by your Branch Manager. Recorded meals retain the rate active on the meal date.
            </p>
          )}

          {/* Previous Price History */}
          <div className="pt-2 border-t border-[var(--glass-hairline)] space-y-2">
            <p className="text-xs font-bold flex items-center gap-1.5">
              <History className="w-3.5 h-3.5 text-sky-600 dark:text-sky-300" />
              Price History
            </p>
            {sortedHistory.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">No price changes recorded yet.</p>
            ) : (
              <div className="divide-y divide-[var(--glass-hairline)] max-h-44 overflow-y-auto">
                {sortedHistory.map((h) => (
                  <div key={h.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold truncate">{h.note || 'Price update'}</p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Effective {formatIndianDate(h.effectiveDate)} · By {h.updatedByName}
                      </p>
                    </div>
                    <span className="font-mono-num font-bold text-sm shrink-0">
                      {formatINR(h.price)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Monthly Diet Log */}
      <div className="glass-panel rounded-3xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-lg font-bold">
              Diet Records — {formatMonthLabel(monthKey)}
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              {monthDiets.length} meal{monthDiets.length === 1 ? '' : 's'} recorded
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-xl glass-panel-subtle overflow-x-auto">
            {(['all', 'breakfast', 'lunch', 'dinner'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMealFilter(m)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors cursor-pointer whitespace-nowrap ${
                  mealFilter === m
                    ? 'bg-white dark:bg-sky-500/25 text-sky-700 dark:text-sky-200 shadow-sm'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        {monthDiets.length === 0 ? (
          <p className="text-sm text-[var(--text-muted)] py-6 text-center">
            No diet entries recorded for {formatMonthLabel(monthKey)}. Open any Consumer profile to log Breakfast, Lunch, or Dinner.
          </p>
        ) : (
          <div className="divide-y divide-[var(--glass-hairline)]">
            {monthDiets.map((d) => (
              <div key={d.id} className="py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold truncate">
                    {d.accountName} · {getSafeMealLabel(d.mealType)}
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)] flex items-center gap-1.5 flex-wrap">
                    <span className="font-mono-num">{formatIndianDate(d.date)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">{d.dietType}</span>
                    <span aria-hidden="true">·</span>
                    <span>By {d.entryByName}</span>
                    {d.isOverride && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-pending font-semibold">
                          Override{d.overrideReason ? `: ${d.overrideReason}` : ''}
                        </span>
                      </>
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono-num font-bold text-sm">{formatINR(d.price)}</span>
                  {isManager && (
                    <button
                      type="button"
                      onClick={() => setDeletingEntry(d)}
                      className="p-2 rounded-lg text-[var(--text-muted)] hover:bg-rose-500/10 hover:text-pay cursor-pointer"
                      aria-label="Delete diet entry"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={applyOpen}
        title="Apply Monthly Regular Diet Charge"
        message={`Post or update ${formatINR(regularCalc.perRegularConsumerCost)} for each of the ${regularConsumers.length} active regular consumers in ${formatMonthLabel(monthKey)}? Re-running updates the same entry without double-counting.`}
        confirmLabel="Apply Charge"
        busy={applyBusy}
        onConfirm={handleApplyRegularCharges}
        onCancel={() => setApplyOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(deletingEntry)}
        title="Delete Diet Entry"
        message={`Delete ${deletingEntry ? getSafeMealLabel(deletingEntry.mealType) : ''} for ${deletingEntry?.accountName} on ${deletingEntry ? formatIndianDate(deletingEntry.date) : ''}? The ledger balance will update automatically.`}
        confirmLabel="Delete"
        destructive
        busy={deleteBusy}
        onConfirm={handleDeleteDiet}
        onCancel={() => setDeletingEntry(null)}
      />
    </div>
  );
}
