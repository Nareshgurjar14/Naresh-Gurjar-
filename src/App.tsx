import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import {
  ArrowLeftRight,
  BarChart3,
  LayoutDashboard,
  LogOut,
  Moon,
  Settings,
  Store,
  Sun,
  User as UserIcon,
  Users,
  UtensilsCrossed,
} from 'lucide-react';
import { AccountProfileView } from './components/AccountProfileView';
import { AccountsView } from './components/AccountsView';
import { BranchView } from './components/BranchView';
import { DashboardView, type AppSection } from './components/DashboardView';
import { DietManagementView } from './components/DietManagementView';
import {
  AccountAvatar,
  ErrorBoundary,
  FullPageLoader,
  MessLogo,
  ToastContainer,
} from './components/GlassUI';
import { LoginView } from './components/LoginView';
import { ReportsView } from './components/ReportsView';
import { TransfersView } from './components/TransfersView';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import { calculateRegularDietCost, computeAllSummaries } from './lib/accounting';
import {
  auth,
  db,
  formatReadableError,
  handleFirestoreError,
  OperationType,
  testConnection,
} from './lib/firebase';
import {
  fetchBranchById,
  fetchManagerBranches,
  isPendingMemberUserIdAuth,
  resolveOrCreateUserMapping,
  signOutUser,
  syncBranchUserIdsToDirectory,
} from './lib/firestoreService';
import { getCurrentMonthKey } from './lib/format';
import type {
  AccountMedia,
  Branch,
  DietEntry,
  DietPriceHistory,
  LedgerTransaction,
  MessAccount,
  ToastMessage,
  TransferRequest,
  UserMapping,
  UserRole,
} from './types/mess';

function MessManagerShell() {
  const { theme, toggleTheme } = useTheme();
  const [authReady, setAuthReady] = useState(false);
  const [fbUser, setFbUser] = useState<User | null>(null);
  const [userMapping, setUserMapping] = useState<UserMapping | null>(null);
  const [bootError, setBootError] = useState('');

  const [branches, setBranches] = useState<Branch[]>([]);
  const [activeBranch, setActiveBranch] = useState<Branch | null>(null);
  const [branchLoaded, setBranchLoaded] = useState(false);

  // Live branch collections
  const [accounts, setAccounts] = useState<MessAccount[]>([]);
  const [mediaMap, setMediaMap] = useState<Map<string, string>>(new Map());
  const [transactions, setTransactions] = useState<LedgerTransaction[]>([]);
  const [dietEntries, setDietEntries] = useState<DietEntry[]>([]);
  const [priceHistory, setPriceHistory] = useState<DietPriceHistory[]>([]);
  const [transfers, setTransfers] = useState<TransferRequest[]>([]);

  // Navigation & filters
  const [monthKey, setMonthKey] = useState(getCurrentMonthKey());
  const [section, setSection] = useState<AppSection>('dashboard');
  const [accountCategory, setAccountCategory] = useState<UserRole>('consumer');
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [transferPrefillSender, setTransferPrefillSender] = useState<MessAccount | null>(null);
  const [showBranchPicker, setShowBranchPicker] = useState(false);

  const syncedBranchIdsRef = useRef<Set<string>>(new Set());
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const addToast = useCallback((type: ToastMessage['type'], message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    testConnection().catch(() => {});
  }, []);

  const hydrateUserMapping = useCallback(
    async (user: User, mapping: UserMapping) => {
      setUserMapping(mapping);
      if (mapping.role === 'manager') {
        const list = await fetchManagerBranches(user.uid);
        setBranches(list);
        let savedId: string | null = null;
        try {
          savedId = localStorage.getItem('mess_manager_active_branch');
        } catch {
          // ignore
        }
        const initial =
          list.find((b) => b.id === savedId) ||
          list.find((b) => b.id === mapping.branchId) ||
          list[0] ||
          null;
        setActiveBranch(initial);
        setSection('dashboard');
        addToast('success', `Welcome Sir — ${mapping.name} (Food Manager)`);
      } else {
        if (!mapping.branchId) {
          throw new Error('Your account is not assigned to a mess branch yet.');
        }
        const br = await fetchBranchById(mapping.branchId);
        if (!br) {
          throw new Error('Assigned mess branch was not found.');
        }
        setBranches([br]);
        setActiveBranch(br);
        setSelectedAccountId(mapping.accountId || null);
        setAccountCategory('seller');
        setSection('profile');
        addToast('success', `Welcome Sir — ${mapping.name} (Food ${mapping.role})`);
      }
    },
    [addToast],
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFbUser(user);
      setBootError('');

      if (!user) {
        setUserMapping(null);
        setBranches([]);
        setActiveBranch(null);
        setBranchLoaded(true);
        setAuthReady(true);
        return;
      }

      // Skip race while LoginView finishes creating the member /users/{uid} mapping
      if (user.isAnonymous && isPendingMemberUserIdAuth()) {
        return;
      }

      try {
        const mapping = await resolveOrCreateUserMapping(user);
        if (!mapping) {
          // Unmapped anonymous session: return cleanly to login screen without creating any account
          setUserMapping(null);
          setBranches([]);
          setActiveBranch(null);
          return;
        }
        await hydrateUserMapping(user, mapping);
      } catch (err) {
        const msg = formatReadableError(err);
        setBootError(msg);
        addToast('error', msg);
      } finally {
        setBranchLoaded(true);
        setAuthReady(true);
      }
    });

    return () => unsub();
  }, [addToast, hydrateUserMapping]);

  const handleMemberSessionResolved = useCallback(
    async (mapping: UserMapping) => {
      const current = auth.currentUser;
      if (!current) return;
      setBranchLoaded(false);
      setBootError('');
      try {
        await hydrateUserMapping(current, mapping);
      } catch (err) {
        const msg = formatReadableError(err);
        setBootError(msg);
        addToast('error', msg);
      } finally {
        setBranchLoaded(true);
        setAuthReady(true);
      }
    },
    [addToast, hydrateUserMapping],
  );

  const branchId = activeBranch?.id || '';
  const userRole = userMapping?.role || '';
  const userAccountId = userMapping?.accountId || '';
  const uid = fbUser?.uid || '';

  useEffect(() => {
    if (!authReady || !uid || !branchId || !userRole) {
      setAccounts([]);
      setMediaMap(new Map());
      setTransactions([]);
      setDietEntries([]);
      setPriceHistory([]);
      setTransfers([]);
      return;
    }

    const unsubs: (() => void)[] = [];

    // 1. Live branch doc
    unsubs.push(
      onSnapshot(
        doc(db, 'branches', branchId),
        (snap) => {
          if (snap.exists()) {
            const updated = { id: snap.id, ...(snap.data() as Omit<Branch, 'id'>) };
            setActiveBranch(updated);
            setBranches((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
          }
        },
        (err) => console.warn('Branch sync error:', err.message),
      ),
    );

    // 2. Accounts
    const accQuery = query(
      collection(db, 'branches', branchId, 'accounts'),
      where('branchId', '==', branchId),
      limit(300),
    );
    unsubs.push(
      onSnapshot(
        accQuery,
        (snap) => {
          setAccounts(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MessAccount, 'id'>) })));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, `branches/${branchId}/accounts`),
      ),
    );

    // 3. Media (avatars, QR codes, and transfer payment slips)
    const mediaQuery = query(
      collection(db, 'branches', branchId, 'media'),
      where('branchId', '==', branchId),
      limit(500),
    );
    unsubs.push(
      onSnapshot(
        mediaQuery,
        (snap) => {
          const map = new Map<string, string>();
          snap.docs.forEach((d) => {
            const data = d.data() as AccountMedia;
            map.set(d.id, data.dataUrl);
          });
          setMediaMap(map);
        },
        (err) => console.warn('Media sync warning:', err.message),
      ),
    );

    // 4. Ledger Transactions (scoped strictly to match firestore.rules!)
    if (userRole === 'manager') {
      const txQuery = query(
        collection(db, 'branches', branchId, 'transactions'),
        where('branchId', '==', branchId),
        limit(1000),
      );
      unsubs.push(
        onSnapshot(
          txQuery,
          (snap) => {
            setTransactions(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LedgerTransaction, 'id'>) })),
            );
          },
          (err) => handleFirestoreError(err, OperationType.LIST, `branches/${branchId}/transactions`),
        ),
      );
    } else if (userRole === 'consumer' && userAccountId) {
      // Consumer reads OWN transactions AND Food Seller transactions (for manual entries on Seller accounts)
      const byId = new Map<string, LedgerTransaction>();
      const syncMerged = () => setTransactions(Array.from(byId.values()));

      const ownQ = query(
        collection(db, 'branches', branchId, 'transactions'),
        where('branchId', '==', branchId),
        where('accountId', '==', userAccountId),
        limit(400),
      );
      const sellerQ = query(
        collection(db, 'branches', branchId, 'transactions'),
        where('branchId', '==', branchId),
        where('accountType', '==', 'seller'),
        limit(400),
      );
      unsubs.push(
        onSnapshot(
          ownQ,
          (snap) => {
            snap.docs.forEach((d) =>
              byId.set(d.id, { id: d.id, ...(d.data() as Omit<LedgerTransaction, 'id'>) }),
            );
            syncMerged();
          },
          (err) => handleFirestoreError(err, OperationType.LIST, `branches/${branchId}/transactions`),
        ),
      );
      unsubs.push(
        onSnapshot(
          sellerQ,
          (snap) => {
            snap.docs.forEach((d) =>
              byId.set(d.id, { id: d.id, ...(d.data() as Omit<LedgerTransaction, 'id'>) }),
            );
            syncMerged();
          },
          (err) => console.warn('Seller transactions sync:', err.message),
        ),
      );
    } else if (userAccountId) {
      // Seller reads OWN transactions
      const txQuery = query(
        collection(db, 'branches', branchId, 'transactions'),
        where('branchId', '==', branchId),
        where('accountId', '==', userAccountId),
        limit(500),
      );
      unsubs.push(
        onSnapshot(
          txQuery,
          (snap) => {
            setTransactions(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LedgerTransaction, 'id'>) })),
            );
          },
          (err) => handleFirestoreError(err, OperationType.LIST, `branches/${branchId}/transactions`),
        ),
      );
    }

    // 5. Diet Entries
    if (userRole === 'manager' || userRole === 'consumer') {
      const dietQuery =
        userRole === 'manager'
          ? query(
              collection(db, 'branches', branchId, 'dietEntries'),
              where('branchId', '==', branchId),
              limit(1000),
            )
          : query(
              collection(db, 'branches', branchId, 'dietEntries'),
              where('branchId', '==', branchId),
              where('accountId', '==', userAccountId),
              limit(500),
            );
      unsubs.push(
        onSnapshot(
          dietQuery,
          (snap) => {
            setDietEntries(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DietEntry, 'id'>) })),
            );
          },
          (err) => handleFirestoreError(err, OperationType.LIST, `branches/${branchId}/dietEntries`),
        ),
      );
    }

    // 6. Diet Price History
    const priceQuery = query(
      collection(db, 'branches', branchId, 'dietPrices'),
      where('branchId', '==', branchId),
      limit(100),
    );
    unsubs.push(
      onSnapshot(
        priceQuery,
        (snap) => {
          setPriceHistory(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DietPriceHistory, 'id'>) })),
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, `branches/${branchId}/dietPrices`),
      ),
    );

    // 7. Transfer Requests
    if (userRole === 'manager') {
      const trfQuery = query(
        collection(db, 'branches', branchId, 'transfers'),
        where('branchId', '==', branchId),
        limit(300),
      );
      unsubs.push(
        onSnapshot(
          trfQuery,
          (snap) => {
            setTransfers(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TransferRequest, 'id'>) })),
            );
          },
          (err) => handleFirestoreError(err, OperationType.LIST, `branches/${branchId}/transfers`),
        ),
      );
    } else if (userAccountId) {
      const byId = new Map<string, TransferRequest>();
      const syncMerged = () => setTransfers(Array.from(byId.values()));

      const sentQ = query(
        collection(db, 'branches', branchId, 'transfers'),
        where('branchId', '==', branchId),
        where('senderAccountId', '==', userAccountId),
        limit(150),
      );
      const recvQ = query(
        collection(db, 'branches', branchId, 'transfers'),
        where('branchId', '==', branchId),
        where('receiverAccountId', '==', userAccountId),
        limit(150),
      );
      unsubs.push(
        onSnapshot(
          sentQ,
          (snap) => {
            snap.docs.forEach((d) =>
              byId.set(d.id, { id: d.id, ...(d.data() as Omit<TransferRequest, 'id'>) }),
            );
            syncMerged();
          },
          (err) => console.warn('Sent transfers sync:', err.message),
        ),
      );
      unsubs.push(
        onSnapshot(
          recvQ,
          (snap) => {
            snap.docs.forEach((d) =>
              byId.set(d.id, { id: d.id, ...(d.data() as Omit<TransferRequest, 'id'>) }),
            );
            syncMerged();
          },
          (err) => console.warn('Received transfers sync:', err.message),
        ),
      );
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, uid, branchId, userRole, userAccountId]);

  // Backfill existing branch accounts into userIdDirectory once per branch session for Managers
  useEffect(() => {
    if (
      userMapping?.role === 'manager' &&
      activeBranch &&
      accounts.length > 0 &&
      !syncedBranchIdsRef.current.has(activeBranch.id)
    ) {
      syncedBranchIdsRef.current.add(activeBranch.id);
      syncBranchUserIdsToDirectory(activeBranch, accounts, userMapping.uid).catch(() => {});
    }
  }, [userMapping, activeBranch, accounts]);

  const summaries = useMemo(
    () => computeAllSummaries(accounts, monthKey, transactions, dietEntries),
    [accounts, monthKey, transactions, dietEntries],
  );

  const regularCalc = useMemo(
    () => calculateRegularDietCost(accounts, monthKey, transactions, dietEntries),
    [accounts, monthKey, transactions, dietEntries],
  );

  const selectedAccount = useMemo(
    () => accounts.find((a) => a.id === selectedAccountId) || null,
    [accounts, selectedAccountId],
  );

  const handleSelectBranch = (b: Branch) => {
    setActiveBranch(b);
    setSelectedAccountId(null);
    setShowBranchPicker(false);
    setSection('dashboard');
    try {
      localStorage.setItem('mess_manager_active_branch', b.id);
    } catch {
      // ignore
    }
    addToast('info', `Switched to ${b.branchName}`);
  };

  const handleBranchCreated = (b: Branch) => {
    setBranches((prev) => [...prev, b].sort((a, c) => a.branchName.localeCompare(c.branchName)));
    setActiveBranch(b);
    setShowBranchPicker(false);
    setSection('dashboard');
    try {
      localStorage.setItem('mess_manager_active_branch', b.id);
    } catch {
      // ignore
    }
  };

  const handleLogout = async () => {
    try {
      await signOutUser();
      setSelectedAccountId(null);
      addToast('info', 'Signed out securely.');
    } catch (err) {
      addToast('error', formatReadableError(err));
    }
  };

  const handleNavigate = (next: AppSection, cat?: UserRole) => {
    if (cat) setAccountCategory(cat);
    if (next === 'profile' && userMapping && userMapping.role !== 'manager') {
      setSelectedAccountId(userMapping.accountId || null);
    } else if (next !== 'profile' && userMapping?.role === 'manager') {
      setSelectedAccountId(null);
    } else if (next === 'accounts' && userMapping?.role === 'consumer') {
      setAccountCategory('seller');
    }
    setSection(next);
  };

  if (!authReady || !branchLoaded) {
    return <FullPageLoader />;
  }

  if (!fbUser || (fbUser.isAnonymous && !userMapping && !bootError)) {
    return (
      <>
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
        <LoginView
          onSuccessMessage={(m) => addToast('success', m)}
          onErrorMessage={(m) => addToast('error', m)}
          onMemberSessionResolved={handleMemberSessionResolved}
        />
      </>
    );
  }

  if (bootError && !userMapping) {
    return (
      <div className="mess-canvas flex items-center justify-center p-6">
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
        <div className="glass-panel-strong rounded-3xl p-7 max-w-md w-full text-center space-y-4 relative z-10">
          <MessLogo className="w-16 h-16 mx-auto" rounded="rounded-2xl" />
          <h2 className="font-display text-xl font-bold">Account Setup Required</h2>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{bootError}</p>
          <button
            type="button"
            onClick={handleLogout}
            className="btn-azure px-6 py-2.5 rounded-xl text-sm font-semibold cursor-pointer"
          >
            Back to Login
          </button>
        </div>
      </div>
    );
  }

  if (userMapping?.role === 'manager' && (!activeBranch || showBranchPicker)) {
    return (
      <>
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
        <BranchView
          mode="onboarding"
          branches={branches}
          activeBranch={activeBranch}
          userMapping={userMapping}
          userEmail={fbUser.email || ''}
          onSelectBranch={handleSelectBranch}
          onBranchCreated={handleBranchCreated}
          onBranchUpdated={() => {}}
          onLogout={handleLogout}
          onToast={addToast}
        />
      </>
    );
  }

  if (!userMapping || !activeBranch) {
    return <FullPageLoader message="Loading your mess branch..." />;
  }

  const isManager = userMapping.role === 'manager';
  const isConsumer = userMapping.role === 'consumer';
  const pendingCount = transfers.filter((t) => t.status === 'pending').length;

  const navItems: { id: AppSection; label: string; icon: typeof LayoutDashboard; badge?: number }[] =
    isManager
      ? [
          { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
          { id: 'accounts', label: 'Accounts', icon: Users },
          { id: 'diet', label: 'Diet', icon: UtensilsCrossed },
          { id: 'transfers', label: 'Approvals', icon: ArrowLeftRight, badge: pendingCount || undefined },
          { id: 'reports', label: 'Reports', icon: BarChart3 },
          { id: 'settings', label: 'Branch', icon: Settings },
        ]
      : isConsumer
        ? [
            { id: 'profile', label: 'My Profile', icon: UserIcon },
            { id: 'accounts', label: 'Sellers', icon: Store },
            { id: 'transfers', label: 'Transfers', icon: ArrowLeftRight },
            { id: 'diet', label: 'Diet Rates', icon: UtensilsCrossed },
          ]
        : [
            { id: 'profile', label: 'My Profile', icon: UserIcon },
            { id: 'transfers', label: 'Transfers', icon: ArrowLeftRight },
          ];

  const mobileNavItems = navItems.slice(0, 5);
  const ownSummary = selectedAccount ? summaries.get(selectedAccount.id) : undefined;
  const canGoBackFromProfile =
    isManager || (isConsumer && selectedAccount && selectedAccount.id !== userMapping.accountId);

  return (
    <div className="mess-canvas flex min-h-dvh">
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />

      {/* Desktop Glass Sidebar */}
      <aside className="hidden lg:flex flex-col w-64 shrink-0 p-4 sticky top-0 h-dvh z-30">
        <div className="glass-panel-strong rounded-3xl flex flex-col h-full p-4">
          <button
            type="button"
            onClick={() => handleNavigate(isManager ? 'dashboard' : 'profile')}
            className="flex items-center gap-2.5 px-2 pb-4 border-b border-[var(--glass-hairline)] cursor-pointer text-left"
          >
            <MessLogo className="w-9 h-9" rounded="rounded-xl" />
            <span className="font-display text-lg font-extrabold tracking-tight whitespace-nowrap">
              Mess Manager
            </span>
          </button>

          <div className="py-3 border-b border-[var(--glass-hairline)]">
            <p className="text-[11px] font-medium text-[var(--text-muted)] px-2 mb-1">Active Branch</p>
            {isManager && branches.length > 1 ? (
              <select
                value={activeBranch.id}
                onChange={(e) => {
                  const found = branches.find((b) => b.id === e.target.value);
                  if (found) handleSelectBranch(found);
                }}
                className="glass-input w-full rounded-xl px-3 py-2 text-xs font-semibold cursor-pointer"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id} className="text-slate-900">
                    {b.branchName}
                  </option>
                ))}
              </select>
            ) : (
              <p className="text-xs font-bold px-2 truncate">{activeBranch.branchName}</p>
            )}
          </div>

          <nav className="flex-1 py-4 space-y-1 overflow-y-auto" aria-label="Main navigation">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active =
                section === item.id ||
                (isManager && section === 'profile' && item.id === 'accounts');
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigate(item.id)}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-sm font-semibold transition-all cursor-pointer ${
                    active
                      ? 'bg-sky-500/16 text-sky-700 dark:text-sky-200 shadow-sm'
                      : 'text-[var(--text-secondary)] hover:bg-white/50 dark:hover:bg-slate-800/40 hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badge ? (
                    <span className="font-mono-num text-xs font-bold text-pending">
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>

          <div className="pt-3 border-t border-[var(--glass-hairline)] space-y-2.5">
            <div className="flex items-center gap-2.5 px-2">
              <AccountAvatar name={userMapping.name} size="sm" tone="blue" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold truncate">{userMapping.name}</p>
                <p className="text-[11px] text-[var(--text-muted)] capitalize truncate">
                  Food {userMapping.role}
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={toggleTheme}
                className="glass-input py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                aria-label="Toggle theme"
              >
                {theme === 'light' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
                {theme === 'light' ? 'Dark' : 'Light'}
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="glass-input py-2 rounded-xl text-xs font-semibold text-pay flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Logout
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 relative z-10">
        {/* Compact Mobile Top Header */}
        <header className="lg:hidden sticky top-0 z-30 glass-panel border-x-0 border-t-0 px-4 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <MessLogo className="w-8 h-8" rounded="rounded-xl" />
            <span className="font-display font-extrabold text-base tracking-tight truncate">
              Mess Manager
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {isManager && (
              <button
                type="button"
                onClick={() => handleNavigate('settings')}
                className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-[var(--text-primary)] hover:bg-sky-500/10 cursor-pointer"
                aria-label="Branch settings"
              >
                <Settings className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-[var(--text-primary)] hover:bg-sky-500/10 cursor-pointer"
              aria-label="Toggle theme"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-pay hover:bg-rose-500/10 cursor-pointer"
              aria-label="Logout"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 pb-24 lg:pb-8">
          {section === 'dashboard' && isManager && (
            <DashboardView
              branch={activeBranch}
              userMapping={userMapping}
              monthKey={monthKey}
              onMonthChange={setMonthKey}
              accounts={accounts}
              summaries={summaries}
              regularCalc={regularCalc}
              transfers={transfers}
              onNavigate={handleNavigate}
            />
          )}

          {section === 'accounts' && (isManager || isConsumer) && (
            <AccountsView
              branch={activeBranch}
              category={isConsumer ? 'seller' : accountCategory}
              onCategoryChange={setAccountCategory}
              accounts={accounts}
              summaries={summaries}
              mediaMap={mediaMap}
              isManager={isManager}
              viewerRole={userMapping.role}
              managerUid={userMapping.uid}
              onSelectAccount={(acc) => {
                setSelectedAccountId(acc.id);
                setSection('profile');
              }}
              onToast={addToast}
            />
          )}

          {section === 'profile' && selectedAccount && ownSummary && (
            <AccountProfileView
              branch={activeBranch}
              account={selectedAccount}
              summary={ownSummary}
              monthKey={monthKey}
              dietEntries={dietEntries}
              priceHistory={priceHistory}
              mediaMap={mediaMap}
              avatarUrl={mediaMap.get(`${selectedAccount.id}_avatar`)}
              qrUrl={mediaMap.get(`${selectedAccount.id}_qr`)}
              userMapping={userMapping}
              onBack={
                canGoBackFromProfile
                  ? () => {
                      if (isManager) {
                        setAccountCategory(selectedAccount.accountType);
                      } else {
                        setAccountCategory('seller');
                      }
                      setSection('accounts');
                    }
                  : undefined
              }
              onStartTransfer={(sender) => {
                setTransferPrefillSender(sender);
                setSection('transfers');
              }}
              onAccountDeleted={() => {
                setSelectedAccountId(null);
                setSection('accounts');
              }}
              onToast={addToast}
            />
          )}

          {section === 'profile' && !selectedAccount && (
            <div className="glass-panel rounded-3xl p-8 text-center text-sm text-[var(--text-secondary)]">
              Loading account profile...
            </div>
          )}

          {section === 'diet' && (
            <DietManagementView
              branch={activeBranch}
              monthKey={monthKey}
              accounts={accounts}
              dietEntries={dietEntries}
              priceHistory={priceHistory}
              regularCalc={regularCalc}
              userMapping={userMapping}
              onToast={addToast}
            />
          )}

          {section === 'transfers' && (
            <TransfersView
              branch={activeBranch}
              accounts={accounts}
              transfers={transfers}
              mediaMap={mediaMap}
              userMapping={userMapping}
              prefillSender={transferPrefillSender}
              onClearPrefill={() => setTransferPrefillSender(null)}
              onToast={addToast}
            />
          )}

          {section === 'reports' && isManager && (
            <ReportsView
              branch={activeBranch}
              monthKey={monthKey}
              accounts={accounts}
              summaries={summaries}
              transactions={transactions}
              regularCalc={regularCalc}
            />
          )}

          {section === 'settings' && isManager && (
            <BranchView
              mode="settings"
              branches={branches}
              activeBranch={activeBranch}
              userMapping={userMapping}
              userEmail={fbUser.email || ''}
              onSelectBranch={handleSelectBranch}
              onBranchCreated={handleBranchCreated}
              onBranchUpdated={() => addToast('success', 'Branch synchronized.')}
              onToast={addToast}
            />
          )}
        </main>

        {/* Fixed Mobile Bottom Tab Bar */}
        <nav
          className="lg:hidden fixed bottom-0 left-0 right-0 z-40 glass-panel-strong border-x-0 border-b-0 pb-safe"
          aria-label="Mobile navigation"
        >
          <div
            className="grid items-center h-16"
            style={{ gridTemplateColumns: `repeat(${mobileNavItems.length}, minmax(0, 1fr))` }}
          >
            {mobileNavItems.map((item) => {
              const Icon = item.icon;
              const active =
                section === item.id ||
                (isManager && section === 'profile' && item.id === 'accounts');
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigate(item.id)}
                  className={`flex flex-col items-center justify-center gap-0.5 h-full cursor-pointer transition-colors ${
                    active ? 'text-sky-700 dark:text-sky-300' : 'text-[var(--text-muted)]'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span className="text-[10px] font-semibold truncate max-w-[68px]">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <MessManagerShell />
      </ThemeProvider>
    </ErrorBoundary>
  );
}
