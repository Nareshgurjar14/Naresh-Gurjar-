import { useMemo, useState, type FormEvent } from 'react';
import {
  ChevronRight,
  Loader2,
  Plus,
  Search,
  Store,
  UserCog,
  Users,
} from 'lucide-react';
import { formatSignedINR } from '../lib/format';
import { formatReadableError } from '../lib/firebase';
import { createMemberAccount } from '../lib/firestoreService';
import {
  USER_ID_PATTERN,
  type AccountLedgerSummary,
  type AccountStatus,
  type Branch,
  type DietType,
  type MessAccount,
  type UserRole,
} from '../types/mess';
import { AccountAvatar, Modal } from './GlassUI';

interface AccountsViewProps {
  branch: Branch;
  category: UserRole;
  onCategoryChange: (cat: UserRole) => void;
  accounts: MessAccount[];
  summaries: Map<string, AccountLedgerSummary>;
  mediaMap: Map<string, string>;
  isManager: boolean;
  viewerRole: UserRole;
  managerUid: string;
  onSelectAccount: (acc: MessAccount) => void;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export function AccountsView({
  branch,
  category,
  onCategoryChange,
  accounts,
  summaries,
  mediaMap,
  isManager,
  viewerRole,
  managerUid,
  onSelectAccount,
  onToast,
}: AccountsViewProps) {
  const [search, setSearch] = useState('');
  const [dietFilter, setDietFilter] = useState<'all' | 'regular' | 'irregular'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [addOpen, setAddOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  // Add account form (no password field!)
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [address, setAddress] = useState('');
  const [userId, setUserId] = useState('');
  const [linkedEmail, setLinkedEmail] = useState('');
  const [dietType, setDietType] = useState<DietType>('irregular');
  const [status, setStatus] = useState<AccountStatus>('active');

  const isConsumerViewingSellers = viewerRole === 'consumer';
  const effectiveCategory: UserRole = isConsumerViewingSellers ? 'seller' : category;

  const categoryAccounts = useMemo(
    () => accounts.filter((a) => a.accountType === effectiveCategory),
    [accounts, effectiveCategory],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return categoryAccounts
      .filter((a) => {
        if (effectiveCategory === 'consumer' && dietFilter !== 'all' && a.dietType !== dietFilter) return false;
        if (effectiveCategory !== 'manager' && statusFilter !== 'all' && a.status !== statusFilter) return false;
        if (!q) return true;
        return (
          a.name.toLowerCase().includes(q) ||
          a.mobile.toLowerCase().includes(q) ||
          a.userId.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [categoryAccounts, effectiveCategory, dietFilter, statusFilter, search]);

  const netSummary = useMemo(() => {
    let toPay = 0;
    let toReceive = 0;
    for (const acc of categoryAccounts) {
      const s = summaries.get(acc.id);
      if (s) {
        toPay += s.toPay;
        toReceive += s.toReceive;
      }
    }
    return formatSignedINR(toPay - toReceive);
  }, [categoryAccounts, summaries]);

  const openAddModal = () => {
    const prefix = effectiveCategory === 'seller' ? 'SEL' : 'CON';
    const nextNum = 101 + categoryAccounts.length;
    setName('');
    setMobile('');
    setAddress('');
    setUserId(`${prefix}${nextNum}`);
    setLinkedEmail('');
    setDietType('irregular');
    setStatus('active');
    setAddOpen(true);
  };

  const handleAddAccount = async (e: FormEvent) => {
    e.preventDefault();
    if (effectiveCategory === 'manager') return;
    if (!USER_ID_PATTERN.test(userId.trim())) {
      onToast('error', 'User ID must be 3-40 characters using only letters, numbers, _ or -.');
      return;
    }
    const duplicate = accounts.some(
      (a) => a.userId.trim().toLowerCase() === userId.trim().toLowerCase(),
    );
    if (duplicate) {
      onToast('error', `User ID "${userId.trim()}" is already used in this branch.`);
      return;
    }

    setBusy(true);
    try {
      const { account } = await createMemberAccount({
        branchId: branch.id,
        accountType: effectiveCategory,
        userId: userId.trim(),
        name,
        mobile,
        address,
        dietType: effectiveCategory === 'consumer' ? dietType : 'none',
        linkedEmail: linkedEmail.trim() || undefined,
        status,
        managerUid,
      });
      setAddOpen(false);
      onToast(
        'success',
        `${effectiveCategory === 'consumer' ? 'Food Consumer' : 'Food Seller'} "${account.name}" created with User ID ${account.userId}.`,
      );
    } catch (err) {
      onToast('error', formatReadableError(err));
    } finally {
      setBusy(false);
    }
  };

  const managerAccount = effectiveCategory === 'manager' ? categoryAccounts[0] : null;

  return (
    <div className="space-y-5">
      {/* Page Title & Totals (no +/- signs) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-extrabold tracking-tight">
            {effectiveCategory === 'consumer'
              ? 'Food Consumers'
              : effectiveCategory === 'seller'
                ? 'Food Sellers'
                : 'Food Manager'}
          </h2>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)] mt-0.5 flex items-center gap-1.5 flex-wrap">
            <span>Net Balance:</span>
            <span
              className={`font-mono-num font-bold ${
                netSummary.direction === 'pay'
                  ? 'text-pay'
                  : netSummary.direction === 'receive'
                    ? 'text-receive'
                    : 'text-[var(--text-primary)]'
              }`}
            >
              {netSummary.amount}
            </span>
            <span className="text-xs text-[var(--text-muted)]">({netSummary.label})</span>
          </p>
        </div>

        {isManager && effectiveCategory !== 'manager' && (
          <button
            type="button"
            onClick={openAddModal}
            className="btn-azure px-4 py-2.5 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer shrink-0 min-h-[44px]"
          >
            <Plus className="w-4 h-4" />
            {effectiveCategory === 'consumer' ? 'Add New Consumer' : 'Add Food Seller'}
          </button>
        )}
      </div>

      {/* Category Switcher Tabs (Manager only) */}
      {isManager && (
        <div
          className="grid grid-cols-3 gap-1.5 p-1.5 rounded-2xl glass-panel max-w-xl"
          role="tablist"
          aria-label="Account categories"
        >
          {(
            [
              { id: 'consumer', label: 'Food Consumer', icon: Users },
              { id: 'seller', label: 'Food Seller', icon: Store },
              { id: 'manager', label: 'Food Manager', icon: UserCog },
            ] as { id: UserRole; label: string; icon: typeof Users }[]
          ).map((tab) => {
            const Icon = tab.icon;
            const active = effectiveCategory === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  onCategoryChange(tab.id);
                  setSearch('');
                }}
                className={`py-2.5 px-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap truncate ${
                  active
                    ? 'bg-white dark:bg-sky-500/25 text-sky-700 dark:text-sky-200 shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{tab.label.replace('Food ', '')}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Search & Filters */}
      {effectiveCategory !== 'manager' && (
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search ${effectiveCategory} by name, mobile, or ID...`}
              className="glass-input w-full rounded-2xl pl-10 pr-4 py-3 text-sm"
            />
          </div>

          <div className="flex items-center gap-2 overflow-x-auto">
            {effectiveCategory === 'consumer' && (
              <div className="flex items-center gap-1 p-1 rounded-xl glass-panel-subtle shrink-0">
                {(['all', 'regular', 'irregular'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setDietFilter(f)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors cursor-pointer whitespace-nowrap ${
                      dietFilter === f
                        ? 'bg-white dark:bg-sky-500/25 text-sky-700 dark:text-sky-200 shadow-sm'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            )}
            <div className="flex items-center gap-1 p-1 rounded-xl glass-panel-subtle shrink-0">
              {(['all', 'active', 'inactive'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors cursor-pointer whitespace-nowrap ${
                    statusFilter === st
                      ? 'bg-white dark:bg-sky-500/25 text-sky-700 dark:text-sky-200 shadow-sm'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Single Manager Account Card */}
      {effectiveCategory === 'manager' ? (
        managerAccount ? (
          <button
            type="button"
            onClick={() => onSelectAccount(managerAccount)}
            className="glass-panel-strong glass-interactive rounded-3xl p-5 sm:p-6 w-full max-w-2xl flex items-center justify-between gap-4 text-left cursor-pointer"
          >
            <div className="flex items-center gap-4 min-w-0">
              <AccountAvatar
                name={managerAccount.name}
                src={mediaMap.get(`${managerAccount.id}_avatar`)}
                size="lg"
                tone="blue"
              />
              <div className="min-w-0">
                <h3 className="font-display text-lg font-bold truncate">{managerAccount.name}</h3>
                <p className="text-sm text-[var(--text-secondary)] font-mono-num">
                  {managerAccount.mobile}
                </p>
                <p className="text-xs text-[var(--text-muted)] mt-0.5 flex items-center gap-2 flex-wrap">
                  <span className="font-mono-num">{managerAccount.userId}</span>
                  <span aria-hidden="true">·</span>
                  <span className="capitalize">{managerAccount.status}</span>
                  <span aria-hidden="true">·</span>
                  <span>Branch Manager</span>
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {(() => {
                const s = summaries.get(managerAccount.id);
                const fmt = formatSignedINR(s?.netBalance || 0);
                return (
                  <div className="text-right">
                    <p className="text-[11px] font-medium text-[var(--text-muted)]">Net Balance</p>
                    <p
                      className={`font-display text-lg font-extrabold font-mono-num ${
                        fmt.direction === 'pay'
                          ? 'text-pay'
                          : fmt.direction === 'receive'
                            ? 'text-receive'
                            : 'text-[var(--text-primary)]'
                      }`}
                    >
                      {fmt.amount}
                    </p>
                    <p className="text-[10px] text-[var(--text-muted)]">{fmt.label}</p>
                  </div>
                );
              })()}
              <ChevronRight className="w-5 h-5 text-[var(--text-muted)]" />
            </div>
          </button>
        ) : (
          <div className="glass-panel rounded-3xl p-8 text-center text-sm text-[var(--text-secondary)]">
            No manager account found for this branch.
          </div>
        )
      ) : filtered.length === 0 ? (
        <div className="glass-panel rounded-3xl p-10 text-center space-y-3">
          <p className="font-display text-base font-bold">
            No {effectiveCategory === 'consumer' ? 'Food Consumers' : 'Food Sellers'} found
          </p>
          <p className="text-xs text-[var(--text-secondary)] max-w-sm mx-auto">
            {search
              ? 'Try adjusting your search or filter.'
              : `No ${effectiveCategory === 'consumer' ? 'consumer' : 'seller'} accounts available yet.`}
          </p>
          {isManager && !search && (
            <button
              type="button"
              onClick={openAddModal}
              className="btn-azure px-5 py-2.5 rounded-xl text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {effectiveCategory === 'consumer' ? 'Add First Consumer' : 'Add First Seller'}
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          {filtered.map((acc) => {
            const s = summaries.get(acc.id);
            const fmt = formatSignedINR(s?.netBalance || 0);
            const avatarSrc = mediaMap.get(`${acc.id}_avatar`);
            return (
              <button
                key={acc.id}
                type="button"
                onClick={() => onSelectAccount(acc)}
                className="glass-panel glass-interactive rounded-2xl px-4 py-3.5 flex items-center justify-between gap-3.5 text-left cursor-pointer min-h-[76px]"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <AccountAvatar
                    name={acc.name}
                    src={avatarSrc}
                    size="md"
                    tone={acc.accountType === 'seller' ? 'amber' : acc.dietType === 'regular' ? 'blue' : 'emerald'}
                  />
                  <div className="min-w-0">
                    <p className="font-display font-bold text-[15px] truncate">{acc.name}</p>
                    <p className="text-xs text-[var(--text-secondary)] font-mono-num truncate">
                      {acc.mobile}
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)] mt-0.5 flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono-num">{acc.userId}</span>
                      <span aria-hidden="true">·</span>
                      <span className={acc.status === 'active' ? 'text-receive font-medium' : 'text-[var(--text-muted)]'}>
                        {acc.status === 'active' ? 'Active' : 'Inactive'}
                      </span>
                      {acc.accountType === 'consumer' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="capitalize">{acc.dietType}</span>
                        </>
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="text-right">
                    <p className="text-[11px] text-[var(--text-muted)] leading-tight">Net Balance</p>
                    <p
                      className={`font-display text-base font-extrabold font-mono-num leading-tight ${
                        fmt.direction === 'pay'
                          ? 'text-pay'
                          : fmt.direction === 'receive'
                            ? 'text-receive'
                            : 'text-[var(--text-primary)]'
                      }`}
                    >
                      {fmt.amount}
                    </p>
                    <p className="text-[10px] text-[var(--text-muted)] leading-tight">{fmt.label}</p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Create Consumer / Seller Modal (User ID only, no password!) */}
      <Modal
        open={addOpen}
        title={effectiveCategory === 'consumer' ? 'Add New Food Consumer' : 'Add New Food Seller'}
        subtitle={`Create unique User ID for ${branch.branchName}`}
        onClose={() => setAddOpen(false)}
      >
        <form onSubmit={handleAddAccount} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Full Name / Shop Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={effectiveCategory === 'consumer' ? 'e.g. Ramesh Kumar' : 'e.g. Krishna Snacks'}
                className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Mobile Number</label>
              <input
                type="tel"
                required
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                placeholder="+91 98765 43210"
                className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm font-mono-num"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Address</label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Room / street / area"
              className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Unique User ID</label>
              <input
                type="text"
                required
                value={userId}
                onChange={(e) => setUserId(e.target.value)}
                placeholder={effectiveCategory === 'consumer' ? 'CON101' : 'SEL201'}
                className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">
                Linked Gmail (Optional)
              </label>
              <input
                type="email"
                value={linkedEmail}
                onChange={(e) => setLinkedEmail(e.target.value)}
                placeholder="user@gmail.com"
                className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {effectiveCategory === 'consumer' && (
              <div>
                <label className="block text-xs font-semibold mb-1">Diet Type</label>
                <select
                  value={dietType}
                  onChange={(e) => setDietType(e.target.value as DietType)}
                  className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm cursor-pointer"
                >
                  <option value="regular" className="text-slate-900">Regular (Monthly Auto)</option>
                  <option value="irregular" className="text-slate-900">Irregular (Per Meal)</option>
                </select>
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold mb-1">Account Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as AccountStatus)}
                className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm cursor-pointer"
              >
                <option value="active" className="text-slate-900">Active</option>
                <option value="inactive" className="text-slate-900">Inactive</option>
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="btn-azure w-full py-3 rounded-xl text-sm font-bold flex items-center justify-center gap-2 cursor-pointer mt-2"
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            Create Account
          </button>
        </form>
      </Modal>
    </div>
  );
}
