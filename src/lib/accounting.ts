import type {
  AccountLedgerSummary,
  DietEntry,
  DietPriceHistory,
  LedgerTransaction,
  MessAccount,
  RegularDietCalculation,
} from '../types/mess';

/**
 * Authoritative accounting ledger calculation for a single account up to selected month.
 * Sign convention:
 *   Positive signedAmount => To Pay (mess owes account)
 *   Negative signedAmount => To Receive (account owes mess)
 */
export function computeAccountSummary(
  accountId: string,
  monthKey: string,
  transactions: LedgerTransaction[],
  dietEntries: DietEntry[],
): AccountLedgerSummary {
  const acctTxs = transactions.filter((t) => t.accountId === accountId);
  const allUpToMonth = acctTxs
    .filter((t) => t.monthKey <= monthKey)
    .sort((a, b) => (a.date === b.date ? b.txId.localeCompare(a.txId) : b.date.localeCompare(a.date)));

  const priorTxs = allUpToMonth.filter((t) => t.monthKey < monthKey);
  const monthTxs = allUpToMonth.filter((t) => t.monthKey === monthKey);

  const previousPending = priorTxs.reduce((acc, t) => acc + t.signedAmount, 0);
  const monthNet = monthTxs.reduce((acc, t) => acc + t.signedAmount, 0);
  const netBalance = previousPending + monthNet;

  const monthDiets = dietEntries.filter((d) => d.accountId === accountId && d.monthKey === monthKey);
  const totalDietCount = monthDiets.length;
  const totalDietAmountFromMeals = monthTxs
    .filter((t) => t.category === 'diet_charge' || t.category === 'regular_diet_charge')
    .reduce((acc, t) => acc + t.amount, 0);

  const totalGoodsSupplied = monthTxs
    .filter((t) => t.category === 'goods_supplied')
    .reduce((acc, t) => acc + t.amount, 0);

  const totalPaymentsReceived = monthTxs
    .filter((t) => t.category === 'manual_received' || t.category === 'transfer_in')
    .reduce((acc, t) => acc + t.amount, 0);

  const totalMoneyReceived = monthTxs
    .filter((t) => t.category === 'manual_received' || t.category === 'transfer_in')
    .reduce((acc, t) => acc + t.amount, 0);

  const totalMoneySpent = monthTxs
    .filter((t) => t.category === 'manual_spent' || t.category === 'transfer_out')
    .reduce((acc, t) => acc + t.amount, 0);

  return {
    accountId,
    monthKey,
    netBalance: round2(netBalance),
    toPay: netBalance > 0 ? round2(netBalance) : 0,
    toReceive: netBalance < 0 ? round2(Math.abs(netBalance)) : 0,
    monthNet: round2(monthNet),
    previousPending: round2(previousPending),
    totalDietCount,
    totalDietAmount: round2(totalDietAmountFromMeals),
    totalGoodsSupplied: round2(totalGoodsSupplied),
    totalPaymentsReceived: round2(totalPaymentsReceived),
    totalMoneyReceived: round2(totalMoneyReceived),
    totalMoneySpent: round2(totalMoneySpent),
    monthTransactions: monthTxs,
    allTransactionsUpToMonth: allUpToMonth,
  };
}

/**
 * Computes summaries for all accounts in the branch for the selected month.
 */
export function computeAllSummaries(
  accounts: MessAccount[],
  monthKey: string,
  transactions: LedgerTransaction[],
  dietEntries: DietEntry[],
): Map<string, AccountLedgerSummary> {
  const map = new Map<string, AccountLedgerSummary>();
  for (const acc of accounts) {
    map.set(acc.id, computeAccountSummary(acc.id, monthKey, transactions, dietEntries));
  }
  return map;
}

/**
 * Automatic Regular Diet Price calculation per user formula:
 * (Total To Pay Account Balance - Total Irregular Consumer & Manager Account To Receive Balance)
 * ÷ Total Active Regular Consumer Accounts = Regular Consumer Diet Cost
 *
 * Note: To avoid circular double-counting when regular diet charges are already posted
 * for the month, we exclude auto-posted 'regular_diet_charge' entries of the *selected month*
 * from the pool calculation so re-running the formula yields the exact same true mess cost.
 */
export function calculateRegularDietCost(
  accounts: MessAccount[],
  monthKey: string,
  transactions: LedgerTransaction[],
  dietEntries: DietEntry[],
): RegularDietCalculation {
  const nonAutoRegTxs = transactions.filter(
    (t) => !(t.category === 'regular_diet_charge' && t.monthKey === monthKey),
  );
  const summaries = computeAllSummaries(accounts, monthKey, nonAutoRegTxs, dietEntries);

  let totalToPay = 0;
  let irregularToReceive = 0;
  let managerToReceive = 0;
  let activeRegularCount = 0;

  for (const acc of accounts) {
    const s = summaries.get(acc.id);
    if (!s) continue;
    if (s.toPay > 0) {
      totalToPay += s.toPay;
    }
    if (acc.accountType === 'consumer' && acc.dietType === 'irregular' && s.toReceive > 0) {
      irregularToReceive += s.toReceive;
    }
    if (acc.accountType === 'manager' && s.toReceive > 0) {
      managerToReceive += s.toReceive;
    }
    if (acc.accountType === 'consumer' && acc.dietType === 'regular' && acc.status === 'active') {
      activeRegularCount += 1;
    }
  }

  const totalIrregularAndManagerToReceive = round2(irregularToReceive + managerToReceive);
  const netPoolAmount = round2(Math.max(0, totalToPay - totalIrregularAndManagerToReceive));
  const perRegularConsumerCost =
    activeRegularCount > 0 ? round2(netPoolAmount / activeRegularCount) : 0;

  return {
    monthKey,
    totalToPay: round2(totalToPay),
    totalIrregularAndManagerToReceive,
    netPoolAmount,
    activeRegularCount,
    perRegularConsumerCost,
    irregularToReceive: round2(irregularToReceive),
    managerToReceive: round2(managerToReceive),
  };
}

/**
 * Returns the configured irregular diet price effective on a given YYYY-MM-DD date.
 */
export function getEffectiveIrregularPrice(
  dateISO: string,
  history: DietPriceHistory[],
  fallbackPrice: number,
): number {
  const eligible = history
    .filter((h) => h.effectiveDate <= dateISO)
    .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate));
  if (eligible.length > 0) {
    return eligible[0].price;
  }
  return fallbackPrice;
}

export function round2(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}
