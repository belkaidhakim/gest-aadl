import React, { useMemo, useState } from 'react';
import {
  Wallet,
  Printer,
  Lock,
  Search,
  Paperclip,
  PiggyBank,
  ArrowDownRight,
  ArrowUpRight,
  History,
  ShieldCheck,
  Banknote,
  FileText,
} from 'lucide-react';
import { PaymentMethod, Transaction, TransactionCategory } from '../../types';
import { formatDZD, formatShortDate } from '../../utils/helpers';
import { useI18n } from '../../i18n';
import { useAppStore } from '../../stores/AppStore';
import { SlideOverDrawer } from '../../components/ui/SlideOverDrawer';
import { PaidOfficialStamp } from '../../components/ui/OfficialStamps';
import { FinancialReportModal } from '../treasury/FinancialReportModal';
import {
  ALL_PAYMENT_METHODS,
  EXPENSE_CATEGORIES,
  computeRunningBalances,
  getCategoryLabel,
  getPaymentMethodLabel,
  isCarryOverTransaction,
  isInternalTransfer,
} from '../treasury/treasuryHelpers';

export const ResidentTreasuryPage: React.FC = () => {
  const { lang, t } = useI18n();
  const { data } = useAppStore();

  const [yearFilter, setYearFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [viewTab, setViewTab] = useState<'expenses' | 'cashflow'>('expenses');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isReportOpen, setIsReportOpen] = useState<boolean>(false);
  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);

  const availableYears = useMemo(() => {
    const years = new Set<string>([String(new Date().getFullYear())]);
    data.transactions.forEach((tx) => {
      const yr = (tx.date || '').slice(0, 4);
      if (/^\d{4}$/.test(yr)) years.add(yr);
    });
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [data.transactions]);

  const runningBalances = useMemo(
    () => computeRunningBalances(data.transactions),
    [data.transactions]
  );

  // Global balances (across all funds)
  const courantBalance = useMemo(
    () =>
      data.transactions
        .filter((tx) => (tx.fund || 'courant') === 'courant')
        .reduce((acc, tx) => acc + (tx.type === 'recette' ? tx.amountDZD : -tx.amountDZD), 0),
    [data.transactions]
  );

  const reserveBalance = useMemo(
    () =>
      data.transactions
        .filter((tx) => tx.fund === 'reserve')
        .reduce((acc, tx) => acc + (tx.type === 'recette' ? tx.amountDZD : -tx.amountDZD), 0),
    [data.transactions]
  );

  const netBalance = courantBalance + reserveBalance;

  // Scoped transactions for selected year
  const scopedTransactions = useMemo(
    () =>
      data.transactions.filter(
        (tx) => yearFilter === 'all' || (tx.date || '').startsWith(yearFilter)
      ),
    [data.transactions, yearFilter]
  );

  const externalScoped = useMemo(
    () => scopedTransactions.filter((tx) => !isInternalTransfer(tx)),
    [scopedTransactions]
  );

  const operatingIncomes = useMemo(
    () =>
      externalScoped
        .filter((tx) => tx.type === 'recette' && !isCarryOverTransaction(tx))
        .reduce((s, tx) => s + tx.amountDZD, 0),
    [externalScoped]
  );

  const operatingExpenseList = useMemo(
    () =>
      externalScoped
        .filter((tx) => tx.type === 'depense' && !isCarryOverTransaction(tx))
        .sort((a, b) => {
          const diff = new Date(b.date).getTime() - new Date(a.date).getTime();
          return diff !== 0 ? diff : b.id.localeCompare(a.id);
        }),
    [externalScoped]
  );

  const operatingExpensesTotal = useMemo(
    () => operatingExpenseList.reduce((s, tx) => s + tx.amountDZD, 0),
    [operatingExpenseList]
  );

  const carryOverNet = useMemo(
    () =>
      externalScoped
        .filter((tx) => isCarryOverTransaction(tx))
        .reduce((s, tx) => s + (tx.type === 'recette' ? tx.amountDZD : -tx.amountDZD), 0),
    [externalScoped]
  );

  const expenseByCategory = useMemo(() => {
    const map: Record<string, { total: number; count: number }> = {};
    operatingExpenseList.forEach((tx) => {
      const cur = map[tx.category] || { total: 0, count: 0 };
      map[tx.category] = { total: cur.total + tx.amountDZD, count: cur.count + 1 };
    });
    return Object.entries(map).sort((a, b) => b[1].total - a[1].total);
  }, [operatingExpenseList]);

  const paymentMethodBalances = useMemo(() => {
    return ALL_PAYMENT_METHODS.map((method: PaymentMethod) => {
      const net = data.transactions
        .filter((tx) => tx.paymentMethod === method)
        .reduce((acc, tx) => acc + (tx.type === 'recette' ? tx.amountDZD : -tx.amountDZD), 0);
      return { method, net };
    }).filter((item) => item.net !== 0 || item.method === 'Espèces' || item.method === 'Virement CCP');
  }, [data.transactions]);

  const filteredExpenses = useMemo(() => {
    return operatingExpenseList.filter((tx) => {
      if (categoryFilter !== 'all' && tx.category !== categoryFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = `${tx.description} ${getCategoryLabel(tx.category, lang)} ${tx.referenceDoc || ''} ${tx.paymentMethod}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [operatingExpenseList, categoryFilter, searchQuery, lang]);

  const filteredCashflow = useMemo(() => {
    return [...scopedTransactions]
      .filter((tx) => {
        if (categoryFilter !== 'all' && tx.category !== categoryFilter) return false;
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase();
          const safeDesc =
            tx.type === 'recette' && tx.id.startsWith('tx-rec-')
              ? tx.description.replace(/\s*\([^)]*\)\s*$/, '')
              : tx.description;
          const hay = `${safeDesc} ${getCategoryLabel(tx.category, lang)} ${tx.referenceDoc || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const diff = new Date(b.date).getTime() - new Date(a.date).getTime();
        return diff !== 0 ? diff : b.id.localeCompare(a.id);
      });
  }, [scopedTransactions, categoryFilter, searchQuery, lang]);

  const isImageUrl = (url?: string) =>
    Boolean(url && (url.startsWith('data:image/') || /\.(png|jpe?g|webp|gif|svg)(\?.*)?$/i.test(url)));

  const sanitizeResidentTxDesc = (tx: Transaction) =>
    tx.type === 'recette' && tx.id.startsWith('tx-rec-')
      ? tx.description.replace(/\s*\([^)]*\)\s*$/, '')
      : tx.description;

  return (
    <div className="space-y-6">
      {/* Header + Strict Read-Only Notice + Edition A4 Button */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <Wallet className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
                {lang === 'ar'
                  ? 'شفافية الخزينة، الأرصدة وتفاصيل المصاريف'
                  : 'Trésorerie, Soldes & Détail des Dépenses'}
              </h1>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                <Lock className="w-3 h-3 text-emerald-600" />
                {lang === 'ar' ? 'قراءة فقط — بدون تعديل' : 'Lecture seule · Sans modification'}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {lang === 'ar'
                ? 'اطلع بكل شفافية على أرصدة العمارة وجميع المصاريف المسددة، وحمّل التقرير المالي المختوم بصيغة A4 / PDF.'
                : 'Consultez en toute transparence chaque dépense payée, les justificatifs et le solde exact de la caisse, et éditez le bilan officiel A4 / PDF cacheté.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <select
              value={yearFilter}
              onChange={(e) => setYearFilter(e.target.value)}
              className="px-3 py-2 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white cursor-pointer"
            >
              <option value="all">{lang === 'ar' ? 'كل السنوات (الوضعية الشاملة)' : 'Cumul global (Tous exercices)'}</option>
              {availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  {lang === 'ar' ? `السنة المالية ${yr}` : `Exercice ${yr}`}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setIsReportOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-xs cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>
                {lang === 'ar' ? 'طباعة / تحميل التقرير المختوم A4' : 'Édition Bilan & Dépenses A4 / PDF'}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* 4 Detailed Balance KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border-2 border-emerald-500/40 dark:border-emerald-700/60 rounded-2xl p-5 shadow-xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              {t('netGlobalBalance')}
            </span>
            <Wallet className="w-4 h-4 text-emerald-600" />
          </div>
          <div
            className={`text-2xl font-black font-mono tabular-nums ${
              netBalance >= 0 ? 'text-slate-900 dark:text-white' : 'text-rose-600'
            }`}
          >
            {formatDZD(netBalance, lang)}
          </div>
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-500 font-mono">
            <span>Courant : {formatDZD(courantBalance, lang)}</span>
            <span className="text-sky-600 dark:text-sky-400 inline-flex items-center gap-1">
              <PiggyBank className="w-3 h-3" />
              {formatDZD(reserveBalance, lang)}
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              {lang === 'ar' ? 'مداخيل الاشتراكات' : 'Recettes Encaissées'}
            </span>
            <ArrowUpRight className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-black font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
            +{formatDZD(operatingIncomes, lang)}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {lang === 'ar'
              ? 'مجموع اشتراكات السكان المحصلة'
              : 'Total des cotisations versées en caisse'}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              {lang === 'ar' ? 'مصاريف التسيير المسددة' : "Dépenses d'Exploitation"}
            </span>
            <PaidOfficialStamp label="PAYÉ" size="pill" />
          </div>
          <div className="text-2xl font-black font-mono text-rose-600 dark:text-rose-400 tabular-nums">
            -{formatDZD(operatingExpensesTotal, lang)}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {operatingExpenseList.length}{' '}
            {lang === 'ar' ? 'عملية ومصاريف مسددة' : 'dépenses & factures réglées'}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              {lang === 'ar' ? 'ترحيل وتوزيع الصندوق' : 'Report & Canaux Caisse'}
            </span>
            <Banknote className="w-4 h-4 text-amber-600" />
          </div>
          <div
            className={`text-lg font-black font-mono tabular-nums ${
              carryOverNet >= 0 ? 'text-slate-900 dark:text-white' : 'text-amber-700 dark:text-amber-400'
            }`}
          >
            {lang === 'ar' ? 'ترحيل سابق:' : 'Report antérieur :'}{' '}
            {carryOverNet > 0 ? `+${formatDZD(carryOverNet, lang)}` : formatDZD(carryOverNet, lang)}
          </div>
          <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-1.5 text-[10px] font-mono">
            {paymentMethodBalances.map((pm) => (
              <span
                key={pm.method}
                className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
              >
                {getPaymentMethodLabel(pm.method, lang)} : <strong>{formatDZD(pm.net, lang)}</strong>
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Category Breakdown Cards (Clickable to filter) */}
      {expenseByCategory.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-900 dark:text-white">
              {lang === 'ar'
                ? 'توزيع المصاريف المسددة حسب الفئة (اضغط للتصفية)'
                : 'Répartition des Dépenses Payées par Poste (cliquez pour filtrer)'}
            </h2>
            {categoryFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setCategoryFilter('all')}
                className="text-xs font-semibold text-emerald-600 hover:underline cursor-pointer"
              >
                {lang === 'ar' ? 'عرض جميع الفئات' : 'Afficher tous les postes'}
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            {expenseByCategory.map(([cat, info]) => {
              const pct =
                operatingExpensesTotal > 0
                  ? Math.round((info.total / operatingExpensesTotal) * 100)
                  : 0;
              const isSelected = categoryFilter === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(isSelected ? 'all' : cat)}
                  className={`text-start p-3.5 rounded-xl border transition-all cursor-pointer space-y-2 ${
                    isSelected
                      ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-500 ring-1 ring-emerald-500/30'
                      : 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 hover:border-emerald-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-bold text-slate-900 dark:text-white">
                      {getCategoryLabel(cat as TransactionCategory, lang)}
                    </span>
                    <span className="font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                      {pct}%
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-slate-500">
                      {info.count} {lang === 'ar' ? 'عملية' : 'opération(s)'}
                    </span>
                    <span className="font-mono font-extrabold text-slate-900 dark:text-white">
                      {formatDZD(info.total, lang)}
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                    <div className="h-full bg-emerald-600 rounded-full" style={{ width: `${pct}%` }} />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Detailed Read-Only Expense & Cashflow Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1 text-xs font-semibold w-fit">
            <button
              type="button"
              onClick={() => setViewTab('expenses')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg cursor-pointer ${
                viewTab === 'expenses'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                  : 'text-slate-500'
              }`}
            >
              <ArrowDownRight className="w-3.5 h-3.5 text-rose-600" />
              <span>
                {lang === 'ar'
                  ? `تفصيل المصاريف (${filteredExpenses.length})`
                  : `Détail des Dépenses (${filteredExpenses.length})`}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setViewTab('cashflow')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg cursor-pointer ${
                viewTab === 'cashflow'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                  : 'text-slate-500'
              }`}
            >
              <History className="w-3.5 h-3.5 text-emerald-600" />
              <span>
                {lang === 'ar'
                  ? `حركة الخزينة والرصيد التراكمي (${filteredCashflow.length})`
                  : `Flux & Solde Cumulé (${filteredCashflow.length})`}
              </span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200"
            >
              <option value="all">{lang === 'ar' ? 'كل الفئات' : 'Toutes les catégories'}</option>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {getCategoryLabel(c, lang)}
                </option>
              ))}
            </select>

            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute start-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={lang === 'ar' ? 'بحث في المصاريف...' : 'Rechercher une dépense...'}
                className="ps-8 pe-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white w-48 sm:w-60"
              />
            </div>
          </div>
        </div>

        {viewTab === 'expenses' ? (
          filteredExpenses.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">
              {lang === 'ar' ? 'لا توجد مصاريف مطابقة.' : 'Aucune dépense ne correspond à ce filtre.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-semibold">
                  <tr>
                    <th className="py-2.5 px-3">{lang === 'ar' ? 'التاريخ' : 'Date'}</th>
                    <th className="py-2.5 px-3">{lang === 'ar' ? 'بيان المصروف' : 'Désignation de la dépense'}</th>
                    <th className="py-2.5 px-3">{lang === 'ar' ? 'الفئة' : 'Poste'}</th>
                    <th className="py-2.5 px-3">{lang === 'ar' ? 'الدفع' : 'Mode'}</th>
                    <th className="py-2.5 px-3">{lang === 'ar' ? 'المرفق' : 'Pièce'}</th>
                    <th className="py-2.5 px-3 text-center">{lang === 'ar' ? 'الحالة' : 'Statut'}</th>
                    <th className="py-2.5 px-3 text-end">{lang === 'ar' ? 'المبلغ' : 'Montant'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredExpenses.map((tx) => (
                    <tr
                      key={tx.id}
                      onClick={() => setSelectedTx(tx)}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 px-3 font-mono text-slate-500 whitespace-nowrap">
                        {formatShortDate(tx.date, lang)}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-white">
                        {tx.description}
                        {tx.referenceDoc && (
                          <span className="ms-1.5 font-mono text-[10px] text-slate-400">
                            ({tx.referenceDoc})
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                        {getCategoryLabel(tx.category, lang)}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap text-slate-500">
                        {getPaymentMethodLabel(tx.paymentMethod, lang)}
                      </td>
                      <td className="py-2.5 px-3">
                        {tx.attachmentDataUrl ? (
                          <span className="inline-flex items-center gap-1 text-emerald-600 font-semibold">
                            <Paperclip className="w-3.5 h-3.5" />
                            <span>{lang === 'ar' ? 'عرض' : 'Voir'}</span>
                          </span>
                        ) : (
                          <span className="text-slate-300 dark:text-slate-600">—</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <PaidOfficialStamp label="PAYÉ" size="pill" />
                      </td>
                      <td className="py-2.5 px-3 text-end font-mono font-bold text-rose-600 dark:text-rose-400 whitespace-nowrap tabular-nums">
                        {formatDZD(tx.amountDZD, lang)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-50 dark:bg-slate-800/80 border-t border-slate-200 dark:border-slate-700 font-bold">
                  <tr>
                    <td colSpan={6} className="py-2.5 px-3 text-slate-700 dark:text-slate-200">
                      {lang === 'ar'
                        ? `مجموع المصاريف المعروضة (${filteredExpenses.length})`
                        : `Total des dépenses affichées (${filteredExpenses.length} opérations payées)`}
                    </td>
                    <td className="py-2.5 px-3 text-end font-mono text-rose-700 dark:text-rose-300 whitespace-nowrap">
                      {formatDZD(
                        filteredExpenses.reduce((s, tx) => s + tx.amountDZD, 0),
                        lang
                      )}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-semibold">
                <tr>
                  <th className="py-2.5 px-3">{lang === 'ar' ? 'التاريخ' : 'Date'}</th>
                  <th className="py-2.5 px-3">{lang === 'ar' ? 'البيان' : 'Opération'}</th>
                  <th className="py-2.5 px-3 text-center">{lang === 'ar' ? 'الحالة' : 'Statut'}</th>
                  <th className="py-2.5 px-3 text-end">{lang === 'ar' ? 'المبلغ' : 'Flux'}</th>
                  <th className="py-2.5 px-3 text-end">{lang === 'ar' ? 'الرصيد التراكمي' : 'Solde Cumulé'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredCashflow.map((tx) => {
                  const isInc = tx.type === 'recette';
                  const cumBal = runningBalances.get(tx.id) ?? 0;
                  return (
                    <tr
                      key={tx.id}
                      onClick={() => setSelectedTx(tx)}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                    >
                      <td className="py-2.5 px-3 font-mono text-slate-500 whitespace-nowrap">
                        {formatShortDate(tx.date, lang)}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {sanitizeResidentTxDesc(tx)}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {getCategoryLabel(tx.category, lang)} · {getPaymentMethodLabel(tx.paymentMethod, lang)}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        {isCarryOverTransaction(tx) ? (
                          <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                            REPORT
                          </span>
                        ) : (
                          <PaidOfficialStamp label="PAYÉ" size="pill" />
                        )}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-end font-mono font-bold whitespace-nowrap tabular-nums ${
                          isInc ? 'text-emerald-600' : 'text-rose-600'
                        }`}
                      >
                        {isInc ? '+' : '-'} {formatDZD(tx.amountDZD, lang)}
                      </td>
                      <td className="py-2.5 px-3 text-end font-mono font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap tabular-nums">
                        {formatDZD(cumBal, lang)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            {lang === 'ar'
              ? 'جميع الحسابات مؤمنة للقراءة فقط — التعديل محصور بمكتب السانديك.'
              : 'Comptabilité certifiée en consultation seule — aucune modification ni suppression possible en Mode Résident.'}
          </span>
          <button
            type="button"
            onClick={() => setIsReportOpen(true)}
            className="inline-flex items-center gap-1 font-semibold text-emerald-600 hover:underline cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'فتح النسخة الرسمية للطباعة PDF' : 'Ouvrir l’édition officielle cachetée A4'}</span>
          </button>
        </div>
      </div>

      {/* Read-Only Expense / Transaction Detail Drawer (Zero Edit/Delete controls) */}
      <SlideOverDrawer
        open={Boolean(selectedTx)}
        onClose={() => setSelectedTx(null)}
        title={selectedTx ? sanitizeResidentTxDesc(selectedTx) : ''}
        subtitle={
          selectedTx
            ? `${formatShortDate(selectedTx.date, lang)} · ${getCategoryLabel(selectedTx.category, lang)}`
            : undefined
        }
      >
        {selectedTx && (
          <div className="space-y-4 text-xs">
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3">
              <div>
                <span className="text-[11px] text-slate-400 block">
                  {selectedTx.type === 'recette'
                    ? lang === 'ar'
                      ? 'مدخول خزينة'
                      : 'Recette enregistrée'
                    : lang === 'ar'
                    ? 'مصروف مسدد'
                    : 'Dépense réglée'}
                </span>
                <div
                  className={`text-2xl font-black font-mono mt-0.5 ${
                    selectedTx.type === 'recette' ? 'text-emerald-600' : 'text-rose-600'
                  }`}
                >
                  {selectedTx.type === 'recette' ? '+' : '-'} {formatDZD(selectedTx.amountDZD, lang)}
                </div>
              </div>
              <PaidOfficialStamp label="PAYÉ" subLabel="CERTIFIÉ COMITÉ" size="md" />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
                <span className="text-[11px] text-slate-400 block">{t('paymentMethodLabel')}</span>
                <strong className="text-slate-900 dark:text-white mt-0.5 block">
                  {getPaymentMethodLabel(selectedTx.paymentMethod, lang)}
                </strong>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
                <span className="text-[11px] text-slate-400 block">
                  {lang === 'ar' ? 'مرجع الوصل / الفاتورة' : 'Référence facture / bon'}
                </span>
                <strong className="font-mono text-slate-900 dark:text-white mt-0.5 block">
                  {selectedTx.referenceDoc || '—'}
                </strong>
              </div>
            </div>

            {selectedTx.attachmentDataUrl && (
              <div className="space-y-2">
                <div className="font-bold text-slate-700 dark:text-slate-300">
                  {selectedTx.attachmentName || t('viewAttachment')}
                </div>
                <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 flex justify-center">
                  {isImageUrl(selectedTx.attachmentDataUrl) ? (
                    <img
                      src={selectedTx.attachmentDataUrl}
                      alt={selectedTx.attachmentName || 'Justificatif'}
                      className="max-h-80 rounded object-contain"
                    />
                  ) : (
                    <a
                      href={selectedTx.attachmentDataUrl}
                      target="_blank"
                      rel="noreferrer"
                      download={selectedTx.attachmentName || 'justificatif.pdf'}
                      className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-600 text-white font-semibold rounded-lg"
                    >
                      <Paperclip className="w-4 h-4" />
                      <span>{selectedTx.attachmentName || t('viewAttachment')}</span>
                    </a>
                  )}
                </div>
              </div>
            )}

            <div className="p-3 rounded-xl bg-slate-100/80 dark:bg-slate-800/60 text-[11px] text-slate-500 flex items-center gap-2">
              <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span>
                {lang === 'ar'
                  ? 'وضع القراءة فقط — لا يمكن للسكان تعديل أو حذف العمليات المحاسبية.'
                  : 'Consultation en lecture seule — aucune modification possible depuis le Portail Résident.'}
              </span>
            </div>
          </div>
        )}
      </SlideOverDrawer>

      {/* Official Stamped Read-Only Financial & Expense Edition A4 / PDF */}
      <FinancialReportModal
        open={isReportOpen}
        yearFilter={yearFilter}
        building={data.building}
        transactions={data.transactions}
        budgetPlan={data.budgetPlan || []}
        maskPrivateResidentNames={true}
        onClose={() => setIsReportOpen(false)}
      />
    </div>
  );
};
