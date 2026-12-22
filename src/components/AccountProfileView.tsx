import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  Camera,
  Coffee,
  Edit3,
  KeyRound,
  Loader2,
  MapPin,
  Moon,
  Phone,
  QrCode,
  Receipt,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import { getEffectiveIrregularPrice } from '../lib/accounting';
import { formatReadableError } from '../lib/firebase';
import {
  formatIndianDate,
  formatINR,
  formatMonthLabel,
  formatSignedINR,
  getCategoryLabel,
  getTodayISO,
} from '../lib/format';
import {
  addDietEntry,
  addManualTransaction,
  changeAccountUserId,
  deleteLedgerTransaction,
  deleteMemberAccount,
  updateLedgerTransaction,
  updateMemberAccount,
  uploadAccountMedia,
} from '../lib/firestoreService';
import type {
  AccountLedgerSummary,
  AccountStatus,
  Branch,
  DietEntry,
  DietPriceHistory,
  DietType,
  LedgerTransaction,
  MealType,
  MessAccount,
  TransactionCategory,
  UserMapping,
} from '../types/mess';
import { AccountAvatar, ConfirmDialog, Modal } from './GlassUI';

interface AccountProfileViewProps {
  branch: Branch;
  account: MessAccount;
  summary: AccountLedgerSummary;
  monthKey: string;
  dietEntries: DietEntry[];
  priceHistory: DietPriceHistory[];
  mediaMap: Map<string, string>;
  avatarUrl?: string;
  qrUrl?: string;
  userMapping: UserMapping;
  onBack?: () => void;
  onStartTransfer: (sender: MessAccount) => void;
  onAccountDeleted: () => void;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export function AccountProfileView({
  branch,
  account,
  summary,
  monthKey,
  dietEntries,
  priceHistory,
  mediaMap,
  avatarUrl,
  qrUrl,
  userMapping,
  onBack,
  onStartTransfer,
  onAccountDeleted,
  onToast,
}: AccountProfileViewProps) {
  const isManager = userMapping.role === 'manager';
  const isSelf = userMapping.accountId === account.id || userMapping.uid === account.authUid;
  const canUploadMedia = isManager || isSelf;

  // Regular Food Consumers MUST NOT see or use manual Diet Entry
  const canAddDiet =
    account.accountType === 'consumer' &&
    account.dietType === 'irregular' &&
    (isManager || isSelf);

  // Manual Entry permissions:
  // - Manager: all accounts
  // - Consumer: own account + Food Seller accounts
  // - Seller: own account
  const canAddManualEntry =
    isManager ||
    (userMapping.role === 'consumer' && (isSelf || account.accountType === 'seller')) ||
    (userMapping.role === 'seller' && isSelf && account.accountType === 'seller');

  const avatarInputRef = useRef<HTMLInputElement>(null);
  const qrInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState<'avatar' | 'qr' | null>(null);
  const [qrPreviewOpen, setQrPreviewOpen] = useState(false);
  const [viewingSlip, setViewingSlip] = useState<{ title: string; url: string } | null>(null);

  // Diet entry controls
  const [dietDate, setDietDate] = useState(getTodayISO());
  const [dietBusy, setDietBusy] = useState<MealType | null>(null);
  const [overrideModal, setOverrideModal] = useState<{ meal: MealType; message: string } | null>(null);
  const [overrideReason, setOverrideReason] = useState('');

  // Manual entry controls ("Entry From / To" removed per requirement)
  const [manualAmount, setManualAmount] = useState('');
  const [manualType, setManualType] = useState<'manual_received' | 'manual_spent'>('manual_spent');
  const [sellerGoods, setSellerGoods] = useState('');
  const [sellerReceived, setSellerReceived] = useState('');
  const [manualDesc, setManualDesc] = useState('');
  const [manualDate, setManualDate] = useState(getTodayISO());
  const [paymentMethod, setPaymentMethod] = useState('Cash');
  const [manualBusy, setManualBusy] = useState(false);

  // Change User ID modal (Manager only)
  const [changeIdOpen, setChangeIdOpen] = useState(false);
  const [newUserId, setNewUserId] = useState(account.userId);
  const [changeIdBusy, setChangeIdBusy] = useState(false);

  // Edit transaction modal
  const [editingTx, setEditingTx] = useState<LedgerTransaction | null>(null);
  const [txAmount, setTxAmount] = useState('');
  const [txDate, setTxDate] = useState('');
  const [txDesc, setTxDesc] = useState('');
  const [txMethod, setTxMethod] = useState('');
  const [txCategory, setTxCategory] = useState<TransactionCategory>('manual_spent');
  const [txBusy, setTxBusy] = useState(false);
  const [deletingTx, setDeletingTx] = useState<LedgerTransaction | null>(null);

  // Edit account modal
  const [editAccOpen, setEditAccOpen] = useState(false);
  const [editName, setEditName] = useState(account.name);
  const [editMobile, setEditMobile] = useState(account.mobile);
  const [editAddress, setEditAddress] = useState(account.address || '');
  const [editUserId, setEditUserId] = useState(account.userId);
  const [editStatus, setEditStatus] = useState<AccountStatus>(account.status);
  const [editDietType, setEditDietType] = useState<DietType>(account.dietType);
  const [editEmail, setEditEmail] = useState(account.linkedEmail || '');
  const [editAccBusy, setEditAccBusy] = useState(false);
  const [deleteAccOpen, setDeleteAccOpen] = useState(false);

  const [txSearch, setTxSearch] = useState('');

  const effectivePrice = getEffectiveIrregularPrice(
    dietDate,
    priceHistory,
    branch.currentIrregularPrice,
  );

  const todayDiets = useMemo(
    () => dietEntries.filter((d) => d.accountId === account.id && d.date === dietDate),
    [dietEntries, account.id, dietDate],
  );

  const filteredTxs = useMemo(() => {
    const q = txSearch.trim().toLowerCase();
    return summary.allTransactionsUpToMonth.filter((t) => {
      if (!q) return true;
      return (
        t.description.toLowerCase().includes(q) ||
        t.txId.toLowerCase().includes(q) ||
        getCategoryLabel(t.category).toLowerCase().includes(q)
      );
    });
  }, [summary.allTransactionsUpToMonth, txSearch]);

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>, kind: 'avatar' | 'qr') => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(kind);
    try {
      await uploadAccountMedia({
        branchId: branch.id,
        accountId: account.id,
        kind,
        file,
        updatedByUid: userMapping.uid,
      });
      onToast('success', `${kind === 'avatar' ? 'Profile photo' : 'QR Code'} saved to cloud.`);
    } catch (err) {
      onToast('error', formatReadableError(err));
    } finally {
      setUploading(null);
    }
  };

  const handleAddDiet = async (meal: MealType, allowOverride = false) => {
    setDietBusy(meal);
    try {
      await addDietEntry({
        branchId: branch.id,
        account,
        date: dietDate,
        mealType: meal,
        price: effectivePrice,
        entryByUid: userMapping.uid,
        entryByName: userMapping.name,
        entryByRole: userMapping.role,
        allowOverride,
        overrideReason: allowOverride ? overrideReason : undefined,
      });
      setOverrideModal(null);
      setOverrideReason('');
      onToast(
        'success',
        `${meal.charAt(0).toUpperCase() + meal.slice(1)} diet (${formatINR(effectivePrice)}) recorded for ${formatIndianDate(dietDate)}.`,
      );
    } catch (err) {
      const msg = formatReadableError(err);
      if (msg.includes('Duplicate diet blocked') && isManager) {
        setOverrideModal({ meal, message: msg });
      } else {
        onToast('error', msg);
      }
    } finally {
      setDietBusy(null);
    }
  };

  const handleConsumerOrManagerManual = async (e: FormEvent) => {
    e.preventDefault();
    const amount = Number(manualAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      onToast('error', 'Please enter a valid amount greater than ₹0.');
      return;
    }
    setManualBusy(true);
    try {
      await addManualTransaction({
        branchId: branch.id,
        account,
        category: manualType,
        amount,
        date: manualDate,
        description:
          manualDesc.trim() ||
          (manualType === 'manual_received' ? 'Manual Money Received' : 'Manual Money Spent'),
        paymentMethod,
        entryByUid: userMapping.uid,
        entryByName: userMapping.name,
        entryByRole: userMapping.role,
      });
      setManualAmount('');
      setManualDesc('');
      onToast('success', 'Entry saved and ledger balance recalculated.');
    } catch (err) {
      onToast('error', formatReadableError(err));
    } finally {
      setManualBusy(false);
    }
  };

  const handleSellerManual = async (e: FormEvent) => {
    e.preventDefault();
    const goods = Number(sellerGoods || 0);
    const recv = Number(sellerReceived || 0);
    if (goods <= 0 && recv <= 0) {
      onToast('error', 'Enter Goods Supplied Amount and/or Money Received Amount.');
      return;
    }
    setManualBusy(true);
    try {
      if (goods > 0) {
        await addManualTransaction({
          branchId: branch.id,
          account,
          category: 'goods_supplied',
          amount: goods,
          date: manualDate,
          description: manualDesc.trim() || 'Goods supplied to mess',
          paymentMethod: 'Supplier Bill',
          entryByUid: userMapping.uid,
          entryByName: userMapping.name,
          entryByRole: userMapping.role,
        });
      }
      if (recv > 0) {
        await addManualTransaction({
          branchId: branch.id,
          account,
          category: 'manual_received',
          amount: recv,
          date: manualDate,
          description: manualDesc.trim() || 'Payment received by seller',
          paymentMethod,
          entryByUid: userMapping.uid,
          entryByName: userMapping.name,
          entryByRole: userMapping.role,
        });
      }
      setSellerGoods('');
      setSellerReceived('');
      setManualDesc('');
      onToast('success', 'Seller ledger updated automatically.');
    } catch (err) {
      onToast('error', formatReadableError(err));
    } finally {
      setManualBusy(false);
    }
  };

  const handleChangeUserId = async (e: FormEvent) => {
    e.preventDefault();
    setChangeIdBusy(true);
    try {
      const updated = await changeAccountUserId({
        branchId: branch.id,
        account,
        newUserId,
        managerUid: userMapping.uid,
        userMapping,
      });
      setChangeIdOpen(false);
      onToast('success', `User ID updated to "${updated}". All existing data remains safely linked.`);
    } catch (err) {
      onToast('error', formatReadableError(err));
    } finally {
      setChangeIdBusy(false);
    }
  };

  const openEditTx = (tx: LedgerTransaction) => {
    setEditingTx(tx);
    setTxAmount(String(tx.amount));
    setTxDate(tx.date);
    setTxDesc(tx.description);
    setTxMethod(tx.paymentMethod || 'Cash');
    setTxCategory(tx.category);
  };

  const handleSaveTx = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingTx) return;
    setTxBusy(true);
    try {
      await updateLedgerTransaction(branch.id, editingTx, {
        amount: Number(txAmount),
        date: txDate,
        description: txDesc,
        paymentMethod: txMethod,
        category: txCategory,
      });
      setEditingTx(null);
      onToast('success', 'Transaction updated and balances recalculated.');
    } catch (err) {
      onToast('error', formatReadableError(err));
    } finally {
      setTxBusy(false);
    }
  };

  const handleDeleteTx = async () => {
    if (!deletingTx) return;
    setTxBusy(true);
    try {
      await deleteLedgerTransaction(branch.id, deletingTx);
      setDeletingTx(null);
      onToast('success', 'Transaction removed and ledger updated.');
    } catch (err) {
      onToast('error', formatReadableError(err));
    } finally {
      setTxBusy(false);
    }
  };

  const handleSaveAccount = async (e: FormEvent) => {
    e.preventDefault();
    setEditAccBusy(true);
    try {
      await updateMemberAccount(
        branch.id,
        account,
        {
          name: editName,
          mobile: editMobile,
          address: editAddress,
          userId: editUserId,
          status: editStatus,
          dietType: editDietType,
          linkedEmail: editEmail,
        },
        userMapping.uid,
      );
      setEditAccOpen(false);
      onToast('success', 'Account details updated.');
    } catch (err) {
      onToast('error', formatReadableError(err));
    } finally {
      setEditAccBusy(false);
    }
  };

  const handleDeleteAccount = async () => {
    setEditAccBusy(true);
    try {
      await deleteMemberAccount(branch.id, account, userMapping.uid);
      setDeleteAccOpen(false);
      onToast('success', `Account "${account.name}" deleted.`);
      onAccountDeleted();
    } catch (err) {
      onToast('error', formatReadableError(err));
    } finally {
      setEditAccBusy(false);
    }
  };

  const signed = formatSignedINR(summary.netBalance);

  return (
    <div className="space-y-5">
      {/* Top Action Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            className="glass-panel px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 hover:bg-white/80 dark:hover:bg-slate-800/80 cursor-pointer min-h-[42px]"
          >
            <ArrowLeft className="w-4 h-4" />
            Back
          </button>
        ) : (
          <div />
        )}

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => onStartTransfer(account)}
            className="btn-azure px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 cursor-pointer min-h-[42px]"
          >
            <ArrowLeftRight className="w-4 h-4" />
            Transfer Payment
          </button>
          {isManager && (
            <>
              <button
                type="button"
                onClick={() => {
                  setNewUserId(account.userId);
                  setChangeIdOpen(true);
                }}
                className="glass-panel px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 cursor-pointer min-h-[42px]"
              >
                <KeyRound className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                User ID
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditName(account.name);
                  setEditMobile(account.mobile);
                  setEditAddress(account.address || '');
                  setEditUserId(account.userId);
                  setEditStatus(account.status);
                  setEditDietType(account.dietType);
                  setEditEmail(account.linkedEmail || '');
                  setEditAccOpen(true);
                }}
                className="glass-panel px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 cursor-pointer min-h-[42px]"
              >
                <Edit3 className="w-4 h-4" />
                Edit
              </button>
              {account.accountType !== 'manager' && (
                <button
                  type="button"
                  onClick={() => setDeleteAccOpen(true)}
                  className="glass-panel px-3 py-2 rounded-xl text-xs font-semibold text-pay flex items-center gap-1.5 cursor-pointer min-h-[42px]"
                  aria-label="Delete account"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Profile Header Card */}
      <div className="glass-panel-strong rounded-3xl p-5 sm:p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="flex items-center gap-4 min-w-0">
            <div className="relative shrink-0">
              <AccountAvatar
                name={account.name}
                src={avatarUrl}
                size="xl"
                tone={account.accountType === 'seller' ? 'amber' : account.accountType === 'manager' ? 'blue' : 'emerald'}
              />
              {canUploadMedia && (
                <>
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleFileUpload(e, 'avatar')}
                  />
                  <button
                    type="button"
                    onClick={() => avatarInputRef.current?.click()}
                    disabled={uploading === 'avatar'}
                    className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-sky-600 text-white flex items-center justify-center shadow-md hover:bg-sky-700 cursor-pointer"
                    aria-label="Upload profile photo"
                  >
                    {uploading === 'avatar' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Camera className="w-3.5 h-3.5" />
                    )}
                  </button>
                </>
              )}
            </div>

            <div className="min-w-0 space-y-1">
              <h2 className="font-display text-2xl font-extrabold truncate">{account.name}</h2>
              <p className="text-xs sm:text-sm text-[var(--text-secondary)] flex items-center gap-2 flex-wrap">
                <span className="capitalize font-semibold">Food {account.accountType}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-num">{account.userId}</span>
                <span aria-hidden="true">·</span>
                <span className={account.status === 'active' ? 'text-receive font-semibold' : 'text-[var(--text-muted)]'}>
                  {account.status === 'active' ? 'Active' : 'Inactive'}
                </span>
                {account.accountType === 'consumer' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">{account.dietType} Diet</span>
                  </>
                )}
              </p>
              <div className="text-xs text-[var(--text-muted)] flex flex-wrap gap-x-4 gap-y-1 pt-0.5">
                <span className="flex items-center gap-1 font-mono-num">
                  <Phone className="w-3.5 h-3.5" />
                  {account.mobile}
                </span>
                {account.address && (
                  <span className="flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" />
                    {account.address}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* QR Code Slot (Consumer & Seller) */}
          {account.accountType !== 'manager' && (
            <div className="flex items-center gap-3 shrink-0">
              {qrUrl && (
                <button
                  type="button"
                  onClick={() => setQrPreviewOpen(true)}
                  className="w-16 h-16 rounded-2xl overflow-hidden border border-[var(--glass-border)] bg-white p-1 shadow-sm cursor-pointer"
                  aria-label="View payment QR code"
                >
                  <img
                    src={qrUrl}
                    alt="Payment QR Code"
                    className="w-full h-full object-contain"
                  />
                </button>
              )}
              {canUploadMedia && (
                <>
                  <input
                    ref={qrInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleFileUpload(e, 'qr')}
                  />
                  <button
                    type="button"
                    onClick={() => qrInputRef.current?.click()}
                    disabled={uploading === 'qr'}
                    className="glass-input px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer"
                  >
                    {uploading === 'qr' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : qrUrl ? (
                      <QrCode className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                    ) : (
                      <Upload className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                    )}
                    {qrUrl ? 'Update QR' : 'Upload QR'}
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {/* Ledger KPI Strip — Net Balance only (normal currency values without +/- signs) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-5 pt-5 border-t border-[var(--glass-hairline)]">
          <div>
            <p className="text-xs font-medium text-[var(--text-muted)]">Net Balance</p>
            <p
              className={`font-display text-2xl sm:text-3xl font-extrabold font-mono-num ${
                signed.direction === 'pay'
                  ? 'text-pay'
                  : signed.direction === 'receive'
                    ? 'text-receive'
                    : 'text-[var(--text-primary)]'
              }`}
            >
              {signed.amount}{' '}
              <span className="text-xs font-semibold">{signed.label}</span>
            </p>
          </div>
          <div>
            <p className="text-xs font-medium text-[var(--text-muted)]">
              Previous Pending ({formatMonthLabel(monthKey)})
            </p>
            <p className="font-display text-2xl font-extrabold font-mono-num">
              {formatSignedINR(summary.previousPending).amount}{' '}
              <span className="text-xs font-medium text-[var(--text-muted)]">
                {formatSignedINR(summary.previousPending).label}
              </span>
            </p>
          </div>
        </div>

        {/* Role-Specific Monthly Totals */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-4 pt-4 border-t border-[var(--glass-hairline)] text-xs">
          {account.accountType === 'consumer' && (
            <>
              <div>
                <p className="text-[var(--text-muted)]">Total Diet Count ({formatMonthLabel(monthKey).split(' ')[0]})</p>
                <p className="font-display font-bold text-base font-mono-num">{summary.totalDietCount} meals</p>
              </div>
              <div>
                <p className="text-[var(--text-muted)]">Total Diet Amount</p>
                <p className="font-display font-bold text-base font-mono-num">{formatINR(summary.totalDietAmount)}</p>
              </div>
              <div>
                <p className="text-[var(--text-muted)]">Money Paid / Spent</p>
                <p className="font-display font-bold text-base font-mono-num">{formatINR(summary.totalMoneySpent)}</p>
              </div>
            </>
          )}
          {account.accountType === 'seller' && (
            <>
              <div>
                <p className="text-[var(--text-muted)]">Total Goods Supplied</p>
                <p className="font-display font-bold text-base font-mono-num">{formatINR(summary.totalGoodsSupplied)}</p>
              </div>
              <div>
                <p className="text-[var(--text-muted)]">Total Payments Received</p>
                <p className="font-display font-bold text-base font-mono-num">{formatINR(summary.totalPaymentsReceived)}</p>
              </div>
              <div>
                <p className="text-[var(--text-muted)]">Month Net Change</p>
                <p className="font-display font-bold text-base font-mono-num">
                  {formatSignedINR(summary.monthNet).amount} {formatSignedINR(summary.monthNet).label}
                </p>
              </div>
            </>
          )}
          {account.accountType === 'manager' && (
            <>
              <div>
                <p className="text-[var(--text-muted)]">Total Money Received</p>
                <p className="font-display font-bold text-base font-mono-num">{formatINR(summary.totalMoneyReceived)}</p>
              </div>
              <div>
                <p className="text-[var(--text-muted)]">Total Money Spent</p>
                <p className="font-display font-bold text-base font-mono-num">{formatINR(summary.totalMoneySpent)}</p>
              </div>
              <div>
                <p className="text-[var(--text-muted)]">Month Net Change</p>
                <p className="font-display font-bold text-base font-mono-num">
                  {formatSignedINR(summary.monthNet).amount} {formatSignedINR(summary.monthNet).label}
                </p>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Diet Entry Section — strictly Irregular Food Consumers only */}
      {canAddDiet && (
        <div className="glass-panel rounded-3xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-lg font-bold">Diet Entry</h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Rate on {formatIndianDate(dietDate)}:{' '}
                <span className="font-mono-num font-bold text-[var(--text-primary)]">
                  {formatINR(effectivePrice)}
                </span>{' '}
                / meal · Duplicates blocked automatically
              </p>
            </div>
            <input
              type="date"
              value={dietDate}
              onChange={(e) => setDietDate(e.target.value)}
              className="glass-input rounded-xl px-3.5 py-2 text-sm font-mono-num"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            {(
              [
                { id: 'breakfast', label: 'Breakfast', icon: Coffee },
                { id: 'lunch', label: 'Lunch', icon: Sun },
                { id: 'dinner', label: 'Dinner', icon: Moon },
              ] as { id: MealType; label: string; icon: typeof Sun }[]
            ).map((meal) => {
              const Icon = meal.icon;
              const recorded = todayDiets.some((d) => d.mealType === meal.id);
              const isLoading = dietBusy === meal.id;
              return (
                <button
                  key={meal.id}
                  type="button"
                  disabled={dietBusy !== null}
                  onClick={() => handleAddDiet(meal.id, false)}
                  className={`rounded-2xl p-4 flex flex-col items-center gap-2 transition-all cursor-pointer min-h-[96px] justify-center border ${
                    recorded
                      ? 'bg-emerald-500/14 border-emerald-500/35 text-receive'
                      : 'glass-panel-subtle hover:bg-sky-500/12 border-[var(--glass-border)] text-[var(--text-primary)]'
                  }`}
                >
                  {isLoading ? (
                    <Loader2 className="w-6 h-6 animate-spin" />
                  ) : (
                    <Icon className="w-6 h-6" />
                  )}
                  <span className="font-display text-sm font-bold">{meal.label}</span>
                  <span className="text-[11px] font-mono-num">
                    {recorded ? 'Recorded' : formatINR(effectivePrice)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Manual Entry Forms (Manager all, Consumer own + Seller, Seller own) */}
      {canAddManualEntry && (
        <div className="glass-panel rounded-3xl p-5 space-y-4">
          <h3 className="font-display text-lg font-bold">
            {account.accountType === 'seller'
              ? 'Seller Manual Entry'
              : account.accountType === 'manager'
                ? 'Manager Manual Entry'
                : 'Manual Consumer Account Entry'}
          </h3>

          {account.accountType === 'seller' ? (
            <form onSubmit={handleSellerManual} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Goods Supplied Amount (₹)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={sellerGoods}
                    onChange={(e) => setSellerGoods(e.target.value)}
                    placeholder="e.g. 500"
                    className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Money Received Amount (₹)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={sellerReceived}
                    onChange={(e) => setSellerReceived(e.target.value)}
                    placeholder="e.g. 300"
                    className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Date</label>
                  <input
                    type="date"
                    required
                    value={manualDate}
                    onChange={(e) => setManualDate(e.target.value)}
                    className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm font-mono-num"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Description</label>
                  <input
                    type="text"
                    value={manualDesc}
                    onChange={(e) => setManualDesc(e.target.value)}
                    placeholder="Vegetables, spices, ration, or payment note"
                    className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Payment Method</label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm cursor-pointer"
                  >
                    <option className="text-slate-900">Cash</option>
                    <option className="text-slate-900">UPI</option>
                    <option className="text-slate-900">Bank Transfer</option>
                    <option className="text-slate-900">Cheque</option>
                  </select>
                </div>
              </div>
              <button
                type="submit"
                disabled={manualBusy}
                className="btn-azure px-6 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-2 cursor-pointer"
              >
                {manualBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                Save Seller Entry
              </button>
            </form>
          ) : (
            <form onSubmit={handleConsumerOrManagerManual} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Amount (₹)</label>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={manualAmount}
                    onChange={(e) => setManualAmount(e.target.value)}
                    placeholder="e.g. 200"
                    className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Entry Type</label>
                  <select
                    value={manualType}
                    onChange={(e) => setManualType(e.target.value as 'manual_received' | 'manual_spent')}
                    className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm cursor-pointer"
                  >
                    <option value="manual_spent" className="text-slate-900">
                      Money Spent (Payable)
                    </option>
                    <option value="manual_received" className="text-slate-900">
                      Money Received (Receivable)
                    </option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Date</label>
                  <input
                    type="date"
                    required
                    value={manualDate}
                    onChange={(e) => setManualDate(e.target.value)}
                    className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm font-mono-num"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Description</label>
                  <input
                    type="text"
                    value={manualDesc}
                    onChange={(e) => setManualDesc(e.target.value)}
                    placeholder="Note or purpose"
                    className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Payment Method</label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm cursor-pointer"
                  >
                    <option className="text-slate-900">Cash</option>
                    <option className="text-slate-900">UPI</option>
                    <option className="text-slate-900">Bank Transfer</option>
                    <option className="text-slate-900">Card</option>
                  </select>
                </div>
              </div>
              <button
                type="submit"
                disabled={manualBusy}
                className="btn-azure px-6 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-2 cursor-pointer"
              >
                {manualBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                Save Entry
              </button>
            </form>
          )}
        </div>
      )}

      {/* Transaction History (NO + or - signs on To Pay / To Receive amounts) */}
      <div className="glass-panel rounded-3xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-lg font-bold">Transaction History</h3>
            <p className="text-xs text-[var(--text-muted)]">
              Authoritative ledger through {formatMonthLabel(monthKey)} · {filteredTxs.length} entries
            </p>
          </div>
          <input
            type="text"
            value={txSearch}
            onChange={(e) => setTxSearch(e.target.value)}
            placeholder="Filter by ID or description..."
            className="glass-input rounded-xl px-3.5 py-2 text-xs sm:w-64"
          />
        </div>

        {filteredTxs.length === 0 ? (
          <p className="text-sm text-[var(--text-muted)] py-6 text-center">
            No transactions recorded up to {formatMonthLabel(monthKey)}.
          </p>
        ) : (
          <div className="divide-y divide-[var(--glass-hairline)]">
            {filteredTxs.map((tx) => {
              const isToPay = tx.signedAmount >= 0;
              const isTransfer = tx.category === 'transfer_in' || tx.category === 'transfer_out';
              const slipUrl = isTransfer && tx.refId ? mediaMap.get(`slip_${tx.refId}`) : undefined;
              return (
                <div
                  key={tx.id}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">{tx.description}</p>
                    <p className="text-[11px] text-[var(--text-muted)] flex items-center gap-1.5 flex-wrap mt-0.5">
                      <span className="font-mono-num">{formatIndianDate(tx.date)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{getCategoryLabel(tx.category)}</span>
                      {tx.paymentMethod && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{tx.paymentMethod}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num">{tx.txId}</span>
                      <span aria-hidden="true">·</span>
                      <span>By {tx.entryByName}</span>
                    </p>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0 justify-between sm:justify-end">
                    {slipUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          setViewingSlip({
                            title: `${tx.description} (${formatINR(tx.amount)})`,
                            url: slipUrl,
                          })
                        }
                        className="glass-input px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-sky-700 dark:text-sky-300 flex items-center gap-1 cursor-pointer"
                      >
                        <Receipt className="w-3.5 h-3.5" />
                        Slip
                      </button>
                    )}

                    <div className="text-left sm:text-right">
                      <p
                        className={`font-display text-sm font-extrabold font-mono-num ${
                          isToPay ? 'text-pay' : 'text-receive'
                        }`}
                      >
                        {formatINR(tx.amount)}
                      </p>
                      <p className="text-[10px] text-[var(--text-muted)]">
                        {isToPay ? 'Payable' : 'Receivable'}
                      </p>
                    </div>
                    {isManager && !isTransfer && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditTx(tx)}
                          className="p-2 rounded-lg text-[var(--text-muted)] hover:bg-sky-500/10 hover:text-sky-700 dark:hover:text-sky-300 cursor-pointer"
                          aria-label="Edit transaction"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingTx(tx)}
                          className="p-2 rounded-lg text-[var(--text-muted)] hover:bg-rose-500/10 hover:text-pay cursor-pointer"
                          aria-label="Delete transaction"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Change User ID Modal (Manager only — preserves all existing data) */}
      <Modal
        open={changeIdOpen}
        title="Change Unique User ID"
        subtitle={`Current ID: ${account.userId} · Account data & Gmail link stay intact`}
        onClose={() => setChangeIdOpen(false)}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleChangeUserId} className="space-y-4">
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            Assign a new unique User ID for <strong className="text-[var(--text-primary)]">{account.name}</strong>. All transactions, balances, and branch records remain connected.
          </p>
          <div>
            <label className="block text-xs font-semibold mb-1">New User ID</label>
            <input
              type="text"
              required
              value={newUserId}
              onChange={(e) => setNewUserId(e.target.value)}
              placeholder="e.g. MGR_JAIPUR or CON101"
              className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm font-mono-num"
            />
          </div>
          <button
            type="submit"
            disabled={changeIdBusy}
            className="btn-azure w-full py-2.5 rounded-xl text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
          >
            {changeIdBusy && <Loader2 className="w-4 h-4 animate-spin" />}
            Update User ID
          </button>
        </form>
      </Modal>

      {/* Duplicate Override Modal (Manager only) */}
      <Modal
        open={Boolean(overrideModal)}
        title="Duplicate Diet Override"
        subtitle="Explicit manager permission required"
        onClose={() => setOverrideModal(null)}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--text-secondary)]">{overrideModal?.message}</p>
          <div>
            <label className="block text-xs font-semibold mb-1">Override Reason</label>
            <input
              type="text"
              required
              value={overrideReason}
              onChange={(e) => setOverrideReason(e.target.value)}
              placeholder="e.g. Guest meal / extra plate approved"
              className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm"
            />
          </div>
          <button
            type="button"
            disabled={!overrideReason.trim() || dietBusy !== null}
            onClick={() => overrideModal && handleAddDiet(overrideModal.meal, true)}
            className="btn-azure w-full py-2.5 rounded-xl text-sm font-bold cursor-pointer"
          >
            Approve Override &amp; Record Meal
          </button>
        </div>
      </Modal>

      {/* QR Preview Modal */}
      <Modal
        open={qrPreviewOpen}
        title={`${account.name} — Payment QR`}
        onClose={() => setQrPreviewOpen(false)}
        maxWidth="max-w-sm"
      >
        {qrUrl && (
          <div className="bg-white rounded-2xl p-4 flex items-center justify-center">
            <img src={qrUrl} alt="Payment QR Code" className="w-full max-w-[260px] object-contain" />
          </div>
        )}
      </Modal>

      {/* Payment Slip Viewer Modal */}
      <Modal
        open={Boolean(viewingSlip)}
        title="Payment Slip"
        subtitle={viewingSlip?.title}
        onClose={() => setViewingSlip(null)}
        maxWidth="max-w-lg"
      >
        {viewingSlip && (
          <div className="bg-white rounded-2xl p-2 flex items-center justify-center">
            <img
              src={viewingSlip.url}
              alt="Uploaded payment slip"
              className="w-full max-h-[68dvh] object-contain rounded-xl"
            />
          </div>
        )}
      </Modal>

      {/* Edit Transaction Modal */}
      <Modal
        open={Boolean(editingTx)}
        title="Edit Ledger Transaction"
        subtitle={editingTx?.txId}
        onClose={() => setEditingTx(null)}
      >
        <form onSubmit={handleSaveTx} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Amount (₹)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={txAmount}
                onChange={(e) => setTxAmount(e.target.value)}
                className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Date</label>
              <input
                type="date"
                required
                value={txDate}
                onChange={(e) => setTxDate(e.target.value)}
                className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm font-mono-num"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Description</label>
            <input
              type="text"
              required
              value={txDesc}
              onChange={(e) => setTxDesc(e.target.value)}
              className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Payment Method</label>
            <input
              type="text"
              value={txMethod}
              onChange={(e) => setTxMethod(e.target.value)}
              className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={txBusy}
            className="btn-azure w-full py-2.5 rounded-xl text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
          >
            {txBusy && <Loader2 className="w-4 h-4 animate-spin" />}
            Update Transaction
          </button>
        </form>
      </Modal>

      {/* Edit Account Modal */}
      <Modal
        open={editAccOpen}
        title="Edit Account Details"
        onClose={() => setEditAccOpen(false)}
      >
        <form onSubmit={handleSaveAccount} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Name</label>
              <input
                type="text"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Mobile</label>
              <input
                type="tel"
                required
                value={editMobile}
                onChange={(e) => setEditMobile(e.target.value)}
                className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm font-mono-num"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Address</label>
            <input
              type="text"
              value={editAddress}
              onChange={(e) => setEditAddress(e.target.value)}
              className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Unique User ID</label>
              <input
                type="text"
                required
                value={editUserId}
                onChange={(e) => setEditUserId(e.target.value)}
                className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Linked Gmail</label>
              <input
                type="email"
                value={editEmail}
                onChange={(e) => setEditEmail(e.target.value)}
                className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {account.accountType === 'consumer' && (
              <div>
                <label className="block text-xs font-semibold mb-1">Diet Type</label>
                <select
                  value={editDietType}
                  onChange={(e) => setEditDietType(e.target.value as DietType)}
                  className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm cursor-pointer"
                >
                  <option value="regular" className="text-slate-900">Regular</option>
                  <option value="irregular" className="text-slate-900">Irregular</option>
                </select>
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold mb-1">Status</label>
              <select
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value as AccountStatus)}
                className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm cursor-pointer"
              >
                <option value="active" className="text-slate-900">Active</option>
                <option value="inactive" className="text-slate-900">Inactive</option>
              </select>
            </div>
          </div>
          <button
            type="submit"
            disabled={editAccBusy}
            className="btn-azure w-full py-2.5 rounded-xl text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
          >
            {editAccBusy && <Loader2 className="w-4 h-4 animate-spin" />}
            Save Changes
          </button>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deletingTx)}
        title="Delete Transaction"
        message={`Delete "${deletingTx?.description}" (${deletingTx ? formatINR(deletingTx.amount) : ''})? Account balances and monthly reports will update automatically.`}
        confirmLabel="Delete"
        destructive
        busy={txBusy}
        onConfirm={handleDeleteTx}
        onCancel={() => setDeletingTx(null)}
      />

      <ConfirmDialog
        open={deleteAccOpen}
        title="Delete Account"
        message={`Are you sure you want to delete "${account.name}"? Existing ledger history will remain preserved for audit integrity.`}
        confirmLabel="Delete Account"
        destructive
        busy={editAccBusy}
        onConfirm={handleDeleteAccount}
        onCancel={() => setDeleteAccOpen(false)}
      />
    </div>
  );
}
