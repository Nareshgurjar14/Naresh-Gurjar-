import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowLeftRight,
  CheckCircle2,
  Clock,
  ImagePlus,
  Loader2,
  Receipt,
  Trash2,
  XCircle,
} from 'lucide-react';
import { formatReadableError } from '../lib/firebase';
import { formatIndianDate, formatINR, getTodayISO } from '../lib/format';
import {
  approveTransferRequest,
  createTransferRequest,
  rejectTransferRequest,
} from '../lib/firestoreService';
import type {
  Branch,
  MessAccount,
  TransferRequest,
  UserMapping,
} from '../types/mess';
import { Modal } from './GlassUI';

interface TransfersViewProps {
  branch: Branch;
  accounts: MessAccount[];
  transfers: TransferRequest[];
  mediaMap: Map<string, string>;
  userMapping: UserMapping;
  prefillSender?: MessAccount | null;
  onClearPrefill: () => void;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export function TransfersView({
  branch,
  accounts,
  transfers,
  mediaMap,
  userMapping,
  prefillSender,
  onClearPrefill,
  onToast,
}: TransfersViewProps) {
  const isManager = userMapping.role === 'manager';
  const ownAccount = useMemo(
    () =>
      accounts.find(
        (a) => a.id === userMapping.accountId || a.authUid === userMapping.uid,
      ) || null,
    [accounts, userMapping],
  );

  const [senderId, setSenderId] = useState(prefillSender?.id || ownAccount?.id || accounts[0]?.id || '');
  const [receiverId, setReceiverId] = useState('');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState(getTodayISO());
  const [submitBusy, setSubmitBusy] = useState(false);

  // Payment slip upload state
  const slipInputRef = useRef<HTMLInputElement>(null);
  const [slipFile, setSlipFile] = useState<File | null>(null);
  const [slipPreviewUrl, setSlipPreviewUrl] = useState<string | null>(null);
  const [viewingSlip, setViewingSlip] = useState<{ title: string; url: string } | null>(null);

  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [actingId, setActingId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<TransferRequest | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  useEffect(() => {
    if (prefillSender) {
      setSenderId(prefillSender.id);
      onClearPrefill();
    } else if (!isManager && ownAccount) {
      setSenderId(ownAccount.id);
    } else if (!senderId && accounts[0]) {
      setSenderId(accounts[0].id);
    }
  }, [prefillSender, isManager, ownAccount, accounts, senderId, onClearPrefill]);

  // Cleanup local preview object URL
  useEffect(() => {
    return () => {
      if (slipPreviewUrl) URL.revokeObjectURL(slipPreviewUrl);
    };
  }, [slipPreviewUrl]);

  const receiverOptions = useMemo(
    () => accounts.filter((a) => a.id !== senderId),
    [accounts, senderId],
  );

  const filteredTransfers = useMemo(
    () =>
      [...transfers]
        .filter((t) => statusFilter === 'all' || t.status === statusFilter)
        .sort((a, b) => (a.date === b.date ? b.transferId.localeCompare(a.transferId) : b.date.localeCompare(a.date))),
    [transfers, statusFilter],
  );

  const pendingCount = transfers.filter((t) => t.status === 'pending').length;

  const handleSlipSelected = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onToast('error', 'Please select a valid image file for the payment slip.');
      return;
    }
    if (slipPreviewUrl) URL.revokeObjectURL(slipPreviewUrl);
    setSlipFile(file);
    setSlipPreviewUrl(URL.createObjectURL(file));
  };

  const clearSlip = () => {
    if (slipPreviewUrl) URL.revokeObjectURL(slipPreviewUrl);
    setSlipFile(null);
    setSlipPreviewUrl(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const sender = accounts.find((a) => a.id === senderId);
    const receiver = accounts.find((a) => a.id === receiverId);
    const num = Number(amount);

    if (!sender || !receiver) {
      onToast('error', 'Please select both Sender and Receiver accounts.');
      return;
    }
    if (sender.id === receiver.id) {
      onToast('error', 'Sender and Receiver must be different accounts.');
      return;
    }
    if (!Number.isFinite(num) || num <= 0) {
      onToast('error', 'Amount must be greater than ₹0.');
      return;
    }

    setSubmitBusy(true);
    try {
      const trf = await createTransferRequest({
        branchId: branch.id,
        sender,
        receiver,
        amount: num,
        description: description.trim() || `Transfer from ${sender.name} to ${receiver.name}`,
        date,
        initiatedByUid: userMapping.uid,
        slipFile,
      });
      setAmount('');
      setDescription('');
      setReceiverId('');
      clearSlip();
      onToast(
        'success',
        `Transfer request (${trf.transferId}) submitted for Manager approval.${trf.hasSlip ? ' Slip photo attached.' : ''}`,
      );
    } catch (err) {
      onToast('error', formatReadableError(err));
    } finally {
      setSubmitBusy(false);
    }
  };

  const handleApprove = async (trf: TransferRequest) => {
    setActingId(trf.id);
    try {
      await approveTransferRequest({
        branchId: branch.id,
        transfer: trf,
        managerUid: userMapping.uid,
        managerName: userMapping.name,
      });
      onToast(
        'success',
        `Approved ${formatINR(trf.amount)} transfer from ${trf.senderName} to ${trf.receiverName}. Both ledgers updated.`,
      );
    } catch (err) {
      onToast('error', formatReadableError(err));
    } finally {
      setActingId(null);
    }
  };

  const handleReject = async (e: FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    setActingId(rejectTarget.id);
    try {
      await rejectTransferRequest({
        branchId: branch.id,
        transfer: rejectTarget,
        reason: rejectReason.trim() || 'Rejected by manager',
        managerUid: userMapping.uid,
        managerName: userMapping.name,
      });
      setRejectTarget(null);
      setRejectReason('');
      onToast('info', 'Transfer rejected. No account balances were changed.');
    } catch (err) {
      onToast('error', formatReadableError(err));
    } finally {
      setActingId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display text-2xl font-extrabold tracking-tight">
          Payment Transfers &amp; Approvals
        </h2>
        <p className="text-sm text-[var(--text-secondary)]">
          Submit account-to-account transfers with payment slip photo. Confirmed balances change only after Manager approval.
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Transfer Form */}
        <div className="xl:col-span-5 glass-panel-strong rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-sky-500/14 flex items-center justify-center">
              <ArrowLeftRight className="w-5 h-5 text-sky-600 dark:text-sky-300" />
            </div>
            <div>
              <h3 className="font-display text-lg font-bold">New Transfer</h3>
              <p className="text-xs text-[var(--text-muted)]">Between Consumer, Seller &amp; Manager</p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div>
              <label className="block text-xs font-semibold mb-1">Sender Account</label>
              <select
                required
                value={senderId}
                disabled={!isManager && Boolean(ownAccount)}
                onChange={(e) => {
                  setSenderId(e.target.value);
                  if (receiverId === e.target.value) setReceiverId('');
                }}
                className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm cursor-pointer disabled:opacity-75"
              >
                <option value="" className="text-slate-900">Select sender account</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id} className="text-slate-900">
                    {a.name} ({a.accountType}) — {a.userId}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Receiver Account</label>
              <select
                required
                value={receiverId}
                onChange={(e) => setReceiverId(e.target.value)}
                className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm cursor-pointer"
              >
                <option value="" className="text-slate-900">Select receiver account</option>
                {receiverOptions.map((a) => (
                  <option key={a.id} value={a.id} className="text-slate-900">
                    {a.name} ({a.accountType}) — {a.userId}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Amount (₹)</label>
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="e.g. 100"
                  className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Date</label>
                <input
                  type="date"
                  required
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm font-mono-num"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Description</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="UPI reference or payment reason"
                className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm"
              />
            </div>

            {/* Payment Slip Photo Upload */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold">Payment Slip Photo (Optional)</label>
              <input
                ref={slipInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleSlipSelected}
              />

              {slipPreviewUrl ? (
                <div className="rounded-2xl glass-panel-subtle p-3 space-y-2.5">
                  <img
                    src={slipPreviewUrl}
                    alt="Payment slip preview"
                    className="w-full max-h-48 object-contain rounded-xl bg-white"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[var(--text-secondary)] truncate">
                      {slipFile?.name || 'Slip photo ready'}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => slipInputRef.current?.click()}
                        className="glass-input px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                      >
                        Change
                      </button>
                      <button
                        type="button"
                        onClick={clearSlip}
                        className="p-1.5 rounded-lg text-pay hover:bg-rose-500/10 cursor-pointer"
                        aria-label="Remove slip photo"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => slipInputRef.current?.click()}
                  className="glass-input w-full rounded-xl px-4 py-3 text-xs font-semibold flex items-center justify-center gap-2 border-dashed hover:bg-white/80 dark:hover:bg-slate-800/80 cursor-pointer min-h-[48px]"
                >
                  <ImagePlus className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                  Upload Slip Photo (Camera or Gallery)
                </button>
              )}
            </div>

            <button
              type="submit"
              disabled={submitBusy || accounts.length < 2}
              className="btn-azure w-full py-3 rounded-xl text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
            >
              {submitBusy && <Loader2 className="w-4 h-4 animate-spin" />}
              Submit for Approval
            </button>
          </form>
        </div>

        {/* Approval Queue & History */}
        <div className="xl:col-span-7 glass-panel rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-lg font-bold">
                Approval Queue &amp; History
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                {pendingCount} pending approval{pendingCount === 1 ? '' : 's'}
              </p>
            </div>

            <div className="flex items-center gap-1 p-1 rounded-xl glass-panel-subtle overflow-x-auto">
              {(['all', 'pending', 'approved', 'rejected'] as const).map((st) => (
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

          {filteredTransfers.length === 0 ? (
            <p className="text-sm text-[var(--text-muted)] py-8 text-center">
              No payment transfers match this filter.
            </p>
          ) : (
            <div className="divide-y divide-[var(--glass-hairline)]">
              {filteredTransfers.map((trf) => {
                const isBusy = actingId === trf.id;
                const slipUrl = trf.slipMediaId
                  ? mediaMap.get(trf.slipMediaId)
                  : mediaMap.get(`slip_${trf.transferId}`);
                return (
                  <div key={trf.id} className="py-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-display font-bold text-sm truncate">
                          {trf.senderName}{' '}
                          <span className="text-[var(--text-muted)] font-normal">→</span>{' '}
                          {trf.receiverName}
                        </p>
                        <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                          {trf.description}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)] flex items-center gap-1.5 flex-wrap mt-1">
                          <span className="font-mono-num">{formatIndianDate(trf.date)}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-num">{trf.transferId}</span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 font-semibold capitalize">
                            {trf.status === 'pending' && <Clock className="w-3 h-3 text-pending" />}
                            {trf.status === 'approved' && <CheckCircle2 className="w-3 h-3 text-receive" />}
                            {trf.status === 'rejected' && <XCircle className="w-3 h-3 text-pay" />}
                            <span
                              className={
                                trf.status === 'pending'
                                  ? 'text-pending'
                                  : trf.status === 'approved'
                                    ? 'text-receive'
                                    : 'text-pay'
                              }
                            >
                              {trf.status}
                            </span>
                          </span>
                        </p>
                        {trf.status === 'rejected' && trf.rejectionReason && (
                          <p className="text-xs text-pay mt-1">Reason: {trf.rejectionReason}</p>
                        )}
                        {trf.reviewedByName && trf.status !== 'pending' && (
                          <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                            Reviewed by {trf.reviewedByName}
                          </p>
                        )}
                      </div>

                      <div className="text-right shrink-0 flex flex-col items-end gap-1.5">
                        <p className="font-display text-lg font-extrabold font-mono-num">
                          {formatINR(trf.amount)}
                        </p>
                        {slipUrl && (
                          <button
                            type="button"
                            onClick={() =>
                              setViewingSlip({
                                title: `${trf.senderName} → ${trf.receiverName} (${formatINR(trf.amount)})`,
                                url: slipUrl,
                              })
                            }
                            className="glass-input px-2.5 py-1 rounded-lg text-[11px] font-semibold text-sky-700 dark:text-sky-300 flex items-center gap-1 cursor-pointer"
                          >
                            <Receipt className="w-3 h-3" />
                            View Slip
                          </button>
                        )}
                      </div>
                    </div>

                    {isManager && trf.status === 'pending' && (
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleApprove(trf)}
                          className="px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          {isBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setRejectTarget(trf);
                            setRejectReason('');
                          }}
                          className="px-4 py-2 rounded-xl text-xs font-semibold glass-input text-pay hover:bg-rose-500/10 flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Reject Reason Modal */}
      <Modal
        open={Boolean(rejectTarget)}
        title="Reject Payment Transfer"
        subtitle={rejectTarget ? `${rejectTarget.senderName} → ${rejectTarget.receiverName} (${formatINR(rejectTarget.amount)})` : ''}
        onClose={() => setRejectTarget(null)}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleReject} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold mb-1">Rejection Reason</label>
            <textarea
              rows={3}
              required
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Explain why this transfer was rejected (e.g. UPI receipt not matched)"
              className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm resize-none"
            />
          </div>
          <button
            type="submit"
            disabled={actingId !== null}
            className="w-full py-2.5 rounded-xl text-sm font-bold text-white bg-rose-600 hover:bg-rose-700 flex items-center justify-center gap-2 cursor-pointer"
          >
            {actingId !== null && <Loader2 className="w-4 h-4 animate-spin" />}
            Confirm Rejection
          </button>
        </form>
      </Modal>

      {/* Slip Photo Viewer Modal */}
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
    </div>
  );
}
