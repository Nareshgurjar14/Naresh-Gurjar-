import { useState, type FormEvent } from 'react';
import {
  Building2,
  Check,
  Loader2,
  LogOut,
  MapPin,
  Phone,
  Plus,
  User as UserIcon,
} from 'lucide-react';
import { formatINR } from '../lib/format';
import { formatReadableError } from '../lib/firebase';
import { createBranch, updateBranchSettings } from '../lib/firestoreService';
import type { Branch, UserMapping } from '../types/mess';
import { MessLogo, Modal } from './GlassUI';

interface BranchViewProps {
  mode: 'onboarding' | 'settings';
  branches: Branch[];
  activeBranch: Branch | null;
  userMapping: UserMapping;
  userEmail: string;
  onSelectBranch: (branch: Branch) => void;
  onBranchCreated: (branch: Branch) => void;
  onBranchUpdated: () => void;
  onLogout?: () => void;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export function BranchView({
  mode,
  branches,
  activeBranch,
  userMapping,
  userEmail,
  onSelectBranch,
  onBranchCreated,
  onBranchUpdated,
  onLogout,
  onToast,
}: BranchViewProps) {
  const [createOpen, setCreateOpen] = useState(mode === 'onboarding' && branches.length === 0);
  const [busy, setBusy] = useState(false);

  // Create form state
  const [branchName, setBranchName] = useState('');
  const [address, setAddress] = useState('');
  const [managerName, setManagerName] = useState(userMapping.name || '');
  const [managerMobile, setManagerMobile] = useState('');
  const [irregularPrice, setIrregularPrice] = useState('50');

  // Edit active branch state
  const [editName, setEditName] = useState(activeBranch?.branchName || '');
  const [editAddress, setEditAddress] = useState(activeBranch?.address || '');
  const [editManagerName, setEditManagerName] = useState(activeBranch?.managerName || '');
  const [editManagerMobile, setEditManagerMobile] = useState(activeBranch?.managerMobile || '');
  const [savingEdit, setSavingEdit] = useState(false);

  const handleCreateBranch = async (e: FormEvent) => {
    e.preventDefault();
    if (branchName.trim().length < 2 || address.trim().length < 2 || managerMobile.trim().length < 6) {
      onToast('error', 'Please fill Branch Name, Address, Manager Name, and valid Mobile Number.');
      return;
    }
    const priceNum = Number(irregularPrice);
    if (!Number.isFinite(priceNum) || priceNum < 0) {
      onToast('error', 'Please enter a valid irregular diet price.');
      return;
    }

    setBusy(true);
    try {
      const branch = await createBranch({
        branchName,
        address,
        managerName: managerName || userMapping.name,
        managerMobile,
        irregularPrice: priceNum,
        userMapping,
        userEmail,
      });
      setBranchName('');
      setAddress('');
      setManagerMobile('');
      setCreateOpen(false);
      onToast('success', `Branch "${branch.branchName}" created successfully.`);
      onBranchCreated(branch);
    } catch (err) {
      onToast('error', formatReadableError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeBranch) return;
    setSavingEdit(true);
    try {
      await updateBranchSettings(activeBranch.id, {
        branchName: editName,
        address: editAddress,
        managerName: editManagerName,
        managerMobile: editManagerMobile,
      });
      onToast('success', 'Branch details updated.');
      onBranchUpdated();
    } catch (err) {
      onToast('error', formatReadableError(err));
    } finally {
      setSavingEdit(false);
    }
  };

  const formFields = (
    <form onSubmit={handleCreateBranch} className="space-y-3.5">
      <div>
        <label className="block text-xs font-semibold mb-1">Branch Name</label>
        <input
          type="text"
          required
          value={branchName}
          onChange={(e) => setBranchName(e.target.value)}
          placeholder="e.g. Mess Branch - Jaipur"
          className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm"
        />
      </div>
      <div>
        <label className="block text-xs font-semibold mb-1">Branch Address</label>
        <textarea
          required
          rows={2}
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          placeholder="Full street address, city, PIN"
          className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm resize-none"
        />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-semibold mb-1">Manager Name</label>
          <input
            type="text"
            required
            value={managerName}
            onChange={(e) => setManagerName(e.target.value)}
            placeholder="Your full name"
            className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold mb-1">Manager Mobile Number</label>
          <input
            type="tel"
            required
            value={managerMobile}
            onChange={(e) => setManagerMobile(e.target.value)}
            placeholder="+91 98765 43210"
            className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm font-mono-num"
          />
        </div>
      </div>
      <div>
        <label className="block text-xs font-semibold mb-1">Initial Irregular Diet Price (₹ / meal)</label>
        <input
          type="number"
          min="0"
          step="1"
          required
          value={irregularPrice}
          onChange={(e) => setIrregularPrice(e.target.value)}
          className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm font-mono-num"
        />
      </div>
      <button
        type="submit"
        disabled={busy}
        className="btn-azure w-full py-3 rounded-xl text-sm font-bold flex items-center justify-center gap-2 cursor-pointer mt-2"
      >
        {busy && <Loader2 className="w-4 h-4 animate-spin" />}
        Create Branch
      </button>
    </form>
  );

  if (mode === 'onboarding') {
    return (
      <div className="mess-canvas flex flex-col items-center justify-center p-4 sm:p-6 min-h-dvh">
        <div className="w-full max-w-2xl relative z-10 space-y-5">
          <div className="glass-panel-strong rounded-3xl p-6 sm:p-8">
            <div className="flex items-start justify-between gap-4 mb-6">
              <div className="flex items-center gap-3.5">
                <MessLogo className="w-12 h-12" rounded="rounded-2xl" />
                <div>
                  <p className="text-xs font-semibold text-sky-700 dark:text-sky-300">Welcome Sir</p>
                  <h1 className="font-display text-2xl font-bold leading-tight">
                    {userMapping.name}
                  </h1>
                  <p className="text-xs text-[var(--text-muted)]">
                    Food Manager · {userEmail}
                  </p>
                </div>
              </div>
              {onLogout && (
                <button
                  type="button"
                  onClick={onLogout}
                  className="glass-input px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
              )}
            </div>

            {branches.length > 0 ? (
              <>
                <div className="flex items-center justify-between gap-3 mb-3">
                  <h2 className="font-display text-base font-bold">Select a Mess Branch</h2>
                  <button
                    type="button"
                    onClick={() => setCreateOpen(true)}
                    className="btn-azure px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Create Branch
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {branches.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => onSelectBranch(b)}
                      className="glass-panel glass-interactive rounded-2xl p-4 text-left flex flex-col gap-2 cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-display text-base font-bold">{b.branchName}</span>
                        <Building2 className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
                      </div>
                      <p className="text-xs text-[var(--text-secondary)] line-clamp-2">{b.address}</p>
                      <div className="pt-1 border-t border-[var(--glass-hairline)] flex items-center justify-between text-xs text-[var(--text-muted)]">
                        <span>{b.managerMobile}</span>
                        <span className="font-mono-num font-semibold text-[var(--text-primary)]">
                          Diet: {formatINR(b.currentIrregularPrice)}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <div>
                <h2 className="font-display text-lg font-bold mb-1">Create Your First Mess Branch</h2>
                <p className="text-xs text-[var(--text-secondary)] mb-5">
                  All accounts, diets, transactions, and reports will be securely linked to this branch in the cloud.
                </p>
                {formFields}
              </div>
            )}
          </div>
        </div>

        <Modal
          open={createOpen && branches.length > 0}
          title="Create New Branch"
          subtitle="Manage multiple mess branches under one account"
          onClose={() => setCreateOpen(false)}
        >
          {formFields}
        </Modal>
      </div>
    );
  }

  // Settings mode inside authenticated app shell
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-tight">Branch Settings</h2>
          <p className="text-sm text-[var(--text-secondary)]">
            Switch between branches or update active branch details
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="btn-azure px-4 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-2 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Create Branch
        </button>
      </div>

      {/* All branches list */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {branches.map((b) => {
          const isCurrent = activeBranch?.id === b.id;
          return (
            <button
              key={b.id}
              type="button"
              onClick={() => onSelectBranch(b)}
              className={`glass-panel glass-interactive rounded-2xl p-4 text-left flex flex-col gap-2 cursor-pointer ${
                isCurrent ? 'ring-2 ring-sky-500/70' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-display font-bold text-base truncate">{b.branchName}</span>
                {isCurrent && (
                  <span className="text-xs font-semibold text-sky-700 dark:text-sky-300 flex items-center gap-1 shrink-0">
                    <Check className="w-3.5 h-3.5" />
                    Active
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--text-secondary)] flex items-start gap-1.5">
                <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[var(--text-muted)]" />
                <span className="line-clamp-2">{b.address}</span>
              </p>
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)] pt-2 border-t border-[var(--glass-hairline)]">
                <span className="flex items-center gap-1">
                  <UserIcon className="w-3.5 h-3.5" />
                  {b.managerName}
                </span>
                <span className="flex items-center gap-1 font-mono-num">
                  <Phone className="w-3 h-3" />
                  {b.managerMobile}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Edit active branch */}
      {activeBranch && (
        <div className="glass-panel rounded-3xl p-5 sm:p-6 max-w-2xl">
          <h3 className="font-display text-lg font-bold mb-4">
            Edit {activeBranch.branchName}
          </h3>
          <form onSubmit={handleSaveSettings} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold mb-1">Branch Name</label>
              <input
                type="text"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Branch Address</label>
              <textarea
                required
                rows={2}
                value={editAddress}
                onChange={(e) => setEditAddress(e.target.value)}
                className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm resize-none"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Manager Name</label>
                <input
                  type="text"
                  required
                  value={editManagerName}
                  onChange={(e) => setEditManagerName(e.target.value)}
                  className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Manager Mobile</label>
                <input
                  type="tel"
                  required
                  value={editManagerMobile}
                  onChange={(e) => setEditManagerMobile(e.target.value)}
                  className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm font-mono-num"
                />
              </div>
            </div>
            <div className="pt-1">
              <button
                type="submit"
                disabled={savingEdit}
                className="btn-azure px-6 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-2 cursor-pointer"
              >
                {savingEdit && <Loader2 className="w-4 h-4 animate-spin" />}
                Save Branch Settings
              </button>
            </div>
          </form>
        </div>
      )}

      <Modal
        open={createOpen}
        title="Create New Branch"
        subtitle="Add another mess location under your manager account"
        onClose={() => setCreateOpen(false)}
      >
        {formFields}
      </Modal>
    </div>
  );
}
