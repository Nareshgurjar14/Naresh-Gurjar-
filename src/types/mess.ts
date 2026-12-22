export type UserRole = 'manager' | 'consumer' | 'seller';
export type AccountStatus = 'active' | 'inactive';
export type DietType = 'regular' | 'irregular' | 'none';
export type MealType = 'breakfast' | 'lunch' | 'dinner';
export type TransferStatus = 'pending' | 'approved' | 'rejected';

export type TransactionCategory =
  | 'diet_charge'
  | 'regular_diet_charge'
  | 'manual_received'
  | 'manual_spent'
  | 'goods_supplied'
  | 'transfer_in'
  | 'transfer_out';

export interface UserMapping {
  uid: string;
  role: UserRole;
  name: string;
  userId: string;
  email?: string;
  branchId?: string;
  accountId?: string;
  status: AccountStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface EmailInvite {
  email: string;
  role: 'consumer' | 'seller';
  branchId: string;
  accountId: string;
  userId: string;
  name: string;
  managerUid: string;
  createdAt?: unknown;
}

export interface Branch {
  id: string;
  branchName: string;
  address: string;
  managerName: string;
  managerMobile: string;
  managerUid: string;
  managerEmail?: string;
  managerUserId?: string;
  currentIrregularPrice: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MessAccount {
  id: string;
  branchId: string;
  accountType: UserRole;
  userId: string;
  name: string;
  mobile: string;
  address?: string;
  status: AccountStatus;
  dietType: DietType;
  linkedEmail?: string;
  authUid?: string;
  hasAvatar?: boolean;
  hasQr?: boolean;
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserIdDirectory {
  userId: string;
  role: UserRole;
  name: string;
  branchId?: string;
  accountId?: string;
  authUid?: string;
  linkedEmail?: string;
  ownerManagerUid: string;
  status: AccountStatus;
  updatedAt?: unknown;
}

export interface AccountMedia {
  id: string;
  branchId: string;
  accountId: string;
  kind: 'avatar' | 'qr' | 'slip';
  dataUrl: string;
  updatedByUid: string;
  updatedAt?: unknown;
}

export interface LedgerTransaction {
  id: string;
  txId: string;
  branchId: string;
  accountId: string;
  accountType: UserRole;
  accountName: string;
  category: TransactionCategory;
  amount: number;
  /**
   * Positive signedAmount => Mess owes this account ("To Pay")
   * Negative signedAmount => Account owes the Mess ("To Receive")
   */
  signedAmount: number;
  date: string; // YYYY-MM-DD
  monthKey: string; // YYYY-MM
  description: string;
  paymentMethod?: string;
  counterparty?: string;
  refId?: string;
  entryByUid: string;
  entryByName: string;
  entryByRole: UserRole;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DietEntry {
  id: string;
  branchId: string;
  accountId: string;
  accountName: string;
  date: string; // YYYY-MM-DD
  monthKey: string; // YYYY-MM
  mealType: MealType;
  dietType: 'regular' | 'irregular';
  price: number;
  isOverride: boolean;
  overrideReason?: string;
  txId: string;
  entryByUid: string;
  entryByName: string;
  entryByRole: UserRole;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DietPriceHistory {
  id: string;
  branchId: string;
  price: number;
  effectiveDate: string; // YYYY-MM-DD
  note?: string;
  updatedByUid: string;
  updatedByName: string;
  createdAt?: unknown;
}

export interface TransferRequest {
  id: string;
  transferId: string;
  branchId: string;
  senderAccountId: string;
  senderName: string;
  senderType: UserRole;
  receiverAccountId: string;
  receiverName: string;
  receiverType: UserRole;
  amount: number;
  description: string;
  date: string; // YYYY-MM-DD
  monthKey: string; // YYYY-MM
  status: TransferStatus;
  hasSlip?: boolean;
  slipMediaId?: string;
  rejectionReason?: string;
  initiatedByUid: string;
  reviewedByUid?: string;
  reviewedByName?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AccountLedgerSummary {
  accountId: string;
  monthKey: string;
  netBalance: number; // Cumulative up to end of selected month: +To Pay, -To Receive
  toPay: number;
  toReceive: number;
  monthNet: number;
  previousPending: number; // Cumulative balance before selected month
  totalDietCount: number;
  totalDietAmount: number;
  totalGoodsSupplied: number;
  totalPaymentsReceived: number;
  totalMoneyReceived: number;
  totalMoneySpent: number;
  monthTransactions: LedgerTransaction[];
  allTransactionsUpToMonth: LedgerTransaction[];
}

export interface RegularDietCalculation {
  monthKey: string;
  totalToPay: number;
  totalIrregularAndManagerToReceive: number;
  netPoolAmount: number;
  activeRegularCount: number;
  perRegularConsumerCost: number;
  irregularToReceive: number;
  managerToReceive: number;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

export const FIELD_LIMITS = {
  NAME: 120,
  ADDRESS: 300,
  MOBILE: 20,
  USER_ID: 40,
  EMAIL: 160,
  DESCRIPTION: 300,
  NOTE: 200,
  OVERRIDE_REASON: 200,
  REJECTION_REASON: 240,
  PAYMENT_METHOD: 60,
  COUNTERPARTY: 160,
  MAX_AMOUNT: 10000000,
  MAX_DIET_PRICE: 100000,
  MEDIA_DATA_URL_MAX: 140000,
} as const;

export const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
export const USER_ID_PATTERN = /^[a-zA-Z0-9_-]{3,40}$/;

export function normalizeUserIdKey(userId: string): string {
  return userId.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
}
