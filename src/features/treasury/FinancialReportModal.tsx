import React, { useMemo, useState } from 'react';
import { Printer, X, FileSpreadsheet, ListFilter, BookOpen, LayoutList } from 'lucide-react';
import { BudgetAllocation, BuildingInfo, Transaction, TransactionCategory } from '../../types';
import { formatDZD, formatDateFr, formatShortDate } from '../../utils/helpers';
import { useI18n } from '../../i18n';
import { PrintModalShell, triggerPrintWithTitle } from '../../components/ui/PrintModalShell';
import { PaidOfficialStamp, SyndicOfficialStamp } from '../../components/ui/OfficialStamps';
import {
  ALL_PAYMENT_METHODS,
  computeRunningBalances,
  getCategoryLabel,
  getPaymentMethodLabel,
  isCarryOverTransaction,
  isInternalTransfer,
} from './treasuryHelpers';

interface FinancialReportModalProps {
  open: boolean;
  yearFilter: string;
  building: BuildingInfo;
  transactions: Transaction[];
  budgetPlan: BudgetAllocation[];
  maskPrivateResidentNames?: boolean;
  onClose: () => void;
}

export const FinancialReportModal: React.FC<FinancialReportModalProps> = ({
  open,
  yearFilter,
  building,
  transactions,
  budgetPlan,
  maskPrivateResidentNames = false,
  onClose,
}) => {
  const { lang, t } = useI18n();
  const [reportMode, setReportMode] = useState<'hall_summary' | 'expenses_detail' | 'full_ledger'>(
    'expenses_detail'
  );

  const runningBalances = useMemo(() => computeRunningBalances(transactions), [transactions]);

  if (!open) return null;

  const scopeTransactions = [...transactions]
    .filter((tx) => yearFilter === 'all' || (tx.date || '').startsWith(yearFilter))
    .sort((a, b) => {
      const diff = new Date(a.date).getTime() - new Date(b.date).getTime();
      return diff !== 0 ? diff : a.id.localeCompare(b.id);
    });

  const externalScope = scopeTransactions.filter((tx) => !isInternalTransfer(tx));

  // Separate operating incomes, operating expenses, and prior-year carry-over (Report à Nouveau)
  const operatingIncomes = externalScope
    .filter((tx) => tx.type === 'recette' && !isCarryOverTransaction(tx))
    .reduce((a, tx) => a + tx.amountDZD, 0);

  const operatingExpenseList = externalScope.filter(
    (tx) => tx.type === 'depense' && !isCarryOverTransaction(tx)
  );
  const operatingExpensesTotal = operatingExpenseList.reduce((a, tx) => a + tx.amountDZD, 0);

  const carryOverNet = externalScope
    .filter((tx) => isCarryOverTransaction(tx))
    .reduce((acc, tx) => acc + (tx.type === 'recette' ? tx.amountDZD : -tx.amountDZD), 0);

  const scopeNetResult = operatingIncomes - operatingExpensesTotal + carryOverNet;

  const globalCourant =
    transactions
      .filter((tx) => (tx.fund || 'courant') === 'courant' && tx.type === 'recette')
      .reduce((a, tx) => a + tx.amountDZD, 0) -
    transactions
      .filter((tx) => (tx.fund || 'courant') === 'courant' && tx.type === 'depense')
      .reduce((a, tx) => a + tx.amountDZD, 0);

  const globalReserve =
    transactions
      .filter((tx) => tx.fund === 'reserve' && tx.type === 'recette')
      .reduce((a, tx) => a + tx.amountDZD, 0) -
    transactions
      .filter((tx) => tx.fund === 'reserve' && tx.type === 'depense')
      .reduce((a, tx) => a + tx.amountDZD, 0);

  const globalNet = globalCourant + globalReserve;

  // Operating expense breakdown by category (excluding Report à Nouveau)
  const expenseByCategory: Record<string, { total: number; count: number }> = {};
  operatingExpenseList.forEach((tx) => {
    const cur = expenseByCategory[tx.category] || { total: 0, count: 0 };
    expenseByCategory[tx.category] = {
      total: cur.total + tx.amountDZD,
      count: cur.count + 1,
    };
  });

  const sortedExpenseCategories = Object.entries(expenseByCategory).sort(
    (a, b) => b[1].total - a[1].total
  );

  const totalBudgetPlanned = budgetPlan.reduce((a, b) => a + b.plannedAnnualDZD, 0);
  const totalBudgetActual = budgetPlan.reduce(
    (a, b) => a + (expenseByCategory[b.category]?.total || 0),
    0
  );

  const paymentMethodBalances = ALL_PAYMENT_METHODS.map((method) => {
    const net = transactions
      .filter((tx) => tx.paymentMethod === method)
      .reduce((acc, tx) => acc + (tx.type === 'recette' ? tx.amountDZD : -tx.amountDZD), 0);
    return { method, net };
  }).filter((item) => item.net !== 0 || item.method === 'Espèces' || item.method === 'Virement CCP');

  const handlePrint = () => {
    const suffix =
      reportMode === 'hall_summary'
        ? 'Synthese_Hall'
        : reportMode === 'expenses_detail'
        ? 'Bilan_Depenses'
        : 'Grand_Livre';
    triggerPrintWithTitle(
      `Etat_Financier_${building.buildingNumber}_${yearFilter === 'all' ? 'Global' : yearFilter}_${suffix}`
    );
  };

  return (
    <PrintModalShell open={open} onClose={onClose} maxWidthClass="max-w-4xl">
      {/* Controls (no-print) */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800 no-print">
        <div className="flex items-center gap-2">
          <FileSpreadsheet className="w-5 h-5 text-emerald-600" />
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            {lang === 'ar'
              ? 'التقرير المالي وتنفيذ الميزانية (A4 / PDF)'
              : 'Édition Financière & État de Caisse (A4 / PDF)'}
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Edition Mode Switcher */}
          <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1 text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setReportMode('hall_summary')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg cursor-pointer ${
                reportMode === 'hall_summary'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                  : 'text-slate-500'
              }`}
            >
              <ListFilter className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'ملخص البهو (صفحة 1)' : 'Synthèse Hall (1 p.)'}</span>
            </button>
            <button
              type="button"
              onClick={() => setReportMode('expenses_detail')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg cursor-pointer ${
                reportMode === 'expenses_detail'
                  ? 'bg-white dark:bg-slate-700 text-emerald-700 dark:text-emerald-300 shadow-2xs'
                  : 'text-slate-500'
              }`}
            >
              <LayoutList className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'تفصيل المصاريف' : 'Bilan + Dépenses'}</span>
            </button>
            <button
              type="button"
              onClick={() => setReportMode('full_ledger')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg cursor-pointer ${
                reportMode === 'full_ledger'
                  ? 'bg-white dark:bg-slate-700 text-sky-700 dark:text-sky-300 shadow-2xs'
                  : 'text-slate-500'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'السجل الكامل' : 'Grand Livre'}</span>
            </button>
          </div>

          <button
            onClick={handlePrint}
            className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-xs cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>{t('printA4')} / PDF</span>
          </button>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Printable A4 Sheet */}
      <div className="p-6 sm:p-8 bg-white text-slate-900 border border-slate-300 rounded-xl print-card space-y-5 text-xs">
        {/* Republic & Syndic Header */}
        <div className="border-b-2 border-slate-900 pb-4 flex justify-between items-start gap-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
              {t('republicHeader')}
            </p>
            <h1 className="text-lg sm:text-xl font-black tracking-tight text-slate-900 mt-0.5">
              {t('syndicOfficialHeader')}
            </h1>
            <p className="text-sm font-bold text-slate-700">
              {building.residenceName} — {building.buildingNumber}
            </p>
            <p className="text-[11px] text-slate-500">
              {building.wilaya} · {building.gestImmoAgency}
            </p>
          </div>
          <div className="text-end text-[11px]">
            <span className="inline-block px-2.5 py-1 rounded bg-slate-100 border border-slate-300 font-mono font-bold text-slate-900">
              {yearFilter === 'all' ? 'CUMUL GLOBAL' : `EXERCICE ${yearFilter}`}
            </span>
            <p className="text-slate-500 mt-1">
              Édité le <strong>{formatDateFr(new Date().toISOString(), lang)}</strong>
            </p>
          </div>
        </div>

        <div className="bg-slate-100 p-3 rounded-lg border border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="text-center sm:text-start">
            <h2 className="text-sm sm:text-base font-black uppercase text-slate-900">
              {lang === 'ar'
                ? `التقرير المالي الرسمي — ${yearFilter === 'all' ? 'الوضعية الشاملة' : `السنة المالية ${yearFilter}`}`
                : `ÉTAT FINANCIER & BILAN DE TRÉSORERIE — ${
                    yearFilter === 'all' ? 'SITUATION CONSOLIDÉE' : `EXERCICE ${yearFilter}`
                  }`}
            </h2>
            <p className="text-[11px] text-slate-600 mt-0.5">
              {lang === 'ar'
                ? 'كشف رسمي مفصل للمصاريف المسددة وأرصدة الصندوق'
                : 'Relevé officiel des dépenses réglées et des soldes de trésorerie de la copropriété'}
            </p>
          </div>
          <PaidOfficialStamp
            label="PAYÉ"
            subLabel="DÉPENSES RÉGLÉES & CERTIFIÉES"
            size="md"
          />
        </div>

        {/* Section I: Treasury Balances & Operating Flow */}
        <div className="space-y-2.5 print-avoid-break">
          <h3 className="font-bold uppercase tracking-wider text-slate-800 border-b border-slate-300 pb-1">
            {lang === 'ar' ? 'أولاً: وضعية الخزينة والأرصدة' : 'I. Synthèse Comptable & Soldes Disponibles'}
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-3 border border-emerald-300 rounded-lg bg-emerald-50/50">
              <span className="text-[10px] font-bold uppercase text-emerald-800 block">
                {lang === 'ar' ? 'مداخيل الاشتراكات' : "Recettes d'Exploitation"}
              </span>
              <strong className="text-sm font-mono font-black text-emerald-800 mt-0.5 block">
                +{formatDZD(operatingIncomes, lang)}
              </strong>
            </div>

            <div className="p-3 border border-rose-300 rounded-lg bg-rose-50/50">
              <span className="text-[10px] font-bold uppercase text-rose-800 block">
                {lang === 'ar' ? 'مصاريف التسيير الفعلية' : "Dépenses d'Exploitation"}
              </span>
              <strong className="text-sm font-mono font-black text-rose-800 mt-0.5 block">
                -{formatDZD(operatingExpensesTotal, lang)}
              </strong>
              <span className="text-[10px] text-slate-500">
                {operatingExpenseList.length} {lang === 'ar' ? 'عملية' : 'factures / bons'}
              </span>
            </div>

            <div className="p-3 border border-slate-300 rounded-lg bg-slate-50">
              <span className="text-[10px] font-bold uppercase text-slate-600 block">
                {lang === 'ar' ? 'ترحيل السنة السابقة' : 'Report à Nouveau (Antérieur)'}
              </span>
              <strong
                className={`text-sm font-mono font-black mt-0.5 block ${
                  carryOverNet >= 0 ? 'text-slate-900' : 'text-amber-800'
                }`}
              >
                {carryOverNet > 0 ? `+${formatDZD(carryOverNet, lang)}` : formatDZD(carryOverNet, lang)}
              </strong>
            </div>

            <div className="p-3 border-2 border-slate-900 rounded-lg bg-slate-100">
              <span className="text-[10px] font-bold uppercase text-slate-700 block">
                {t('netGlobalBalance')}
              </span>
              <strong
                className={`text-sm font-mono font-black mt-0.5 block ${
                  globalNet >= 0 ? 'text-slate-900' : 'text-rose-700'
                }`}
              >
                {formatDZD(yearFilter === 'all' ? globalNet : scopeNetResult, lang)}
              </strong>
              <span className="text-[10px] text-slate-500 font-mono">
                Courant {formatDZD(globalCourant, lang)}
                {globalReserve !== 0 ? ` · Réserve ${formatDZD(globalReserve, lang)}` : ''}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 text-[11px] pt-0.5">
            {paymentMethodBalances.map((item) => (
              <div key={item.method} className="px-2.5 py-1 rounded border border-slate-300 bg-slate-50">
                <span className="text-slate-600">{getPaymentMethodLabel(item.method, lang)} : </span>
                <strong className="font-mono text-slate-900">{formatDZD(item.net, lang)}</strong>
              </div>
            ))}
          </div>
        </div>

        {/* Section II: Breakdown of Operating Expenses by Category */}
        <div className="space-y-2 print-avoid-break">
          <h3 className="font-bold uppercase tracking-wider text-slate-800 border-b border-slate-300 pb-1">
            {lang === 'ar'
              ? 'ثانياً: توزيع مصاريف التسيير حسب الفئة'
              : "II. Répartition des Dépenses d'Exploitation par Poste"}
          </h3>
          {sortedExpenseCategories.length === 0 ? (
            <p className="text-slate-500 italic py-2">
              {lang === 'ar' ? 'لا توجد مصاريف مسجلة.' : "Aucune dépense d'exploitation sur cette période."}
            </p>
          ) : (
            <div className="border border-slate-300 rounded-lg overflow-hidden">
              <table className="w-full text-start text-[11px]">
                <thead className="bg-slate-100 border-b border-slate-300 font-bold">
                  <tr>
                    <th className="py-1.5 px-3">{lang === 'ar' ? 'بند المصاريف' : 'Poste de dépense'}</th>
                    <th className="py-1.5 px-3 text-center">{lang === 'ar' ? 'العدد' : 'Nb. opérations'}</th>
                    <th className="py-1.5 px-3 text-end">{lang === 'ar' ? 'النسبة' : 'Part %'}</th>
                    <th className="py-1.5 px-3 text-end">{lang === 'ar' ? 'المبلغ الإجمالي' : 'Montant Total'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {sortedExpenseCategories.map(([cat, info]) => {
                    const share =
                      operatingExpensesTotal > 0
                        ? Math.round((info.total / operatingExpensesTotal) * 100)
                        : 0;
                    return (
                      <tr key={cat}>
                        <td className="py-1.5 px-3 font-semibold text-slate-900">
                          {getCategoryLabel(cat as TransactionCategory, lang)}
                        </td>
                        <td className="py-1.5 px-3 text-center font-mono">{info.count}</td>
                        <td className="py-1.5 px-3 text-end font-mono text-slate-600">{share}%</td>
                        <td className="py-1.5 px-3 text-end font-mono font-bold text-slate-900">
                          <span className="inline-flex items-center justify-end gap-2">
                            <PaidOfficialStamp label="PAYÉ" size="pill" />
                            <span>{formatDZD(info.total, lang)}</span>
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="bg-slate-100 font-bold border-t border-slate-300">
                  <tr>
                    <td className="py-2 px-3 uppercase">
                      {lang === 'ar' ? 'مجموع مصاريف التسيير' : "Total Dépenses d'Exploitation"}
                    </td>
                    <td className="py-2 px-3 text-center font-mono">{operatingExpenseList.length}</td>
                    <td className="py-2 px-3 text-end font-mono">100%</td>
                    <td className="py-2 px-3 text-end font-mono text-rose-800">
                      {formatDZD(operatingExpensesTotal, lang)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>

        {/* Optional Budget vs Actual if planned budget > 0 */}
        {totalBudgetPlanned > 0 && (
          <div className="space-y-2 print-avoid-break">
            <h3 className="font-bold uppercase tracking-wider text-slate-800 border-b border-slate-300 pb-1">
              {lang === 'ar' ? 'تنفيذ الميزانية التقديرية' : 'Suivi du Budget Prévisionnel Voté'}
            </h3>
            <div className="border border-slate-300 rounded-lg overflow-hidden">
              <table className="w-full text-start text-[11px]">
                <thead className="bg-slate-100 border-b border-slate-300 font-bold">
                  <tr>
                    <th className="py-1.5 px-3">{lang === 'ar' ? 'البند' : 'Poste budgétaire'}</th>
                    <th className="py-1.5 px-3 text-end">{lang === 'ar' ? 'المتوقع' : 'Budget prévu'}</th>
                    <th className="py-1.5 px-3 text-end">{lang === 'ar' ? 'المحقق' : 'Réalisé'}</th>
                    <th className="py-1.5 px-3 text-end">{lang === 'ar' ? 'الفارق' : 'Disponible / Écart'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {budgetPlan
                    .filter((b) => b.plannedAnnualDZD > 0 || (expenseByCategory[b.category]?.total || 0) > 0)
                    .map((item) => {
                      const actual = expenseByCategory[item.category]?.total || 0;
                      const diff = item.plannedAnnualDZD - actual;
                      return (
                        <tr key={item.category}>
                          <td className="py-1.5 px-3 font-medium">{getCategoryLabel(item.category, lang)}</td>
                          <td className="py-1.5 px-3 text-end font-mono">{formatDZD(item.plannedAnnualDZD, lang)}</td>
                          <td className="py-1.5 px-3 text-end font-mono font-bold">{formatDZD(actual, lang)}</td>
                          <td
                            className={`py-1.5 px-3 text-end font-mono ${
                              diff < 0 ? 'text-rose-700 font-bold' : 'text-emerald-700'
                            }`}
                          >
                            {diff >= 0 ? `+${formatDZD(diff, lang)}` : formatDZD(diff, lang)}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
                <tfoot className="bg-slate-100 font-bold border-t border-slate-300">
                  <tr>
                    <td className="py-1.5 px-3 uppercase">{lang === 'ar' ? 'المجموع' : 'Total Budget'}</td>
                    <td className="py-1.5 px-3 text-end font-mono">{formatDZD(totalBudgetPlanned, lang)}</td>
                    <td className="py-1.5 px-3 text-end font-mono">{formatDZD(totalBudgetActual, lang)}</td>
                    <td className="py-1.5 px-3 text-end font-mono">
                      {formatDZD(totalBudgetPlanned - totalBudgetActual, lang)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )}

        {/* Section III-A: Detailed Expenses Mode */}
        {reportMode === 'expenses_detail' && operatingExpenseList.length > 0 && (
          <div className="space-y-2">
            <h3 className="font-bold uppercase tracking-wider text-slate-800 border-b border-slate-300 pb-1">
              {lang === 'ar'
                ? `ثالثاً: القائمة المفصلة للمصاريف (${operatingExpenseList.length})`
                : `III. Détail Chronologique des Dépenses (${operatingExpenseList.length} opérations)`}
            </h3>
            <div className="border border-slate-300 rounded-lg overflow-hidden">
              <table className="w-full text-start text-[11px]">
                <thead className="bg-slate-100 border-b border-slate-300 font-bold">
                  <tr>
                    <th className="py-1.5 px-2.5">{lang === 'ar' ? 'التاريخ' : 'Date'}</th>
                    <th className="py-1.5 px-2.5">{lang === 'ar' ? 'البيان' : 'Désignation de la dépense'}</th>
                    <th className="py-1.5 px-2.5">{lang === 'ar' ? 'الفئة' : 'Catégorie'}</th>
                    <th className="py-1.5 px-2.5">{lang === 'ar' ? 'الدفع' : 'Mode'}</th>
                    <th className="py-1.5 px-2.5 text-end">{lang === 'ar' ? 'المبلغ' : 'Montant'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {operatingExpenseList.map((tx) => (
                    <tr key={tx.id}>
                      <td className="py-1.5 px-2.5 font-mono whitespace-nowrap">
                        {formatShortDate(tx.date, lang)}
                      </td>
                      <td className="py-1.5 px-2.5 font-semibold text-slate-900">
                        {tx.description}
                        {tx.referenceDoc ? (
                          <span className="font-mono text-[10px] text-slate-500 ms-1.5">
                            ({tx.referenceDoc})
                          </span>
                        ) : null}
                      </td>
                      <td className="py-1.5 px-2.5 text-slate-600">
                        {getCategoryLabel(tx.category, lang)}
                      </td>
                      <td className="py-1.5 px-2.5 whitespace-nowrap">
                        {getPaymentMethodLabel(tx.paymentMethod, lang)}
                      </td>
                      <td className="py-1.5 px-2.5 text-end font-mono font-bold text-rose-800 whitespace-nowrap">
                        <span className="inline-flex items-center justify-end gap-1.5">
                          <PaidOfficialStamp label="PAYÉ" size="pill" />
                          <span>{formatDZD(tx.amountDZD, lang)}</span>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-100 font-bold border-t border-slate-300">
                  <tr>
                    <td colSpan={4} className="py-2 px-2.5 uppercase">
                      {lang === 'ar' ? 'مجموع المصاريف' : 'Total des dépenses justifiées'}
                    </td>
                    <td className="py-2 px-2.5 text-end font-mono text-rose-800">
                      {formatDZD(operatingExpensesTotal, lang)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )}

        {/* Section III-B: Full Ledger Mode */}
        {reportMode === 'full_ledger' && (
          <div className="space-y-2">
            <h3 className="font-bold uppercase tracking-wider text-slate-800 border-b border-slate-300 pb-1">
              {lang === 'ar'
                ? `ثالثاً: السجل المحاسبي الكامل (${scopeTransactions.length})`
                : `III. Grand Livre Chronologique Complet (${scopeTransactions.length} écritures)`}
            </h3>
            <div className="border border-slate-300 rounded-lg overflow-hidden">
              <table className="w-full text-start text-[11px]">
                <thead className="bg-slate-100 border-b border-slate-300 font-bold">
                  <tr>
                    <th className="py-1.5 px-2">{lang === 'ar' ? 'التاريخ' : 'Date'}</th>
                    <th className="py-1.5 px-2">{lang === 'ar' ? 'البيان والفئة' : 'Libellé & Poste'}</th>
                    <th className="py-1.5 px-2 text-end">{lang === 'ar' ? 'مدخول' : 'Recette'}</th>
                    <th className="py-1.5 px-2 text-end">{lang === 'ar' ? 'مصروف' : 'Dépense'}</th>
                    <th className="py-1.5 px-2 text-end">{lang === 'ar' ? 'الرصيد' : 'Solde Cumulé'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {scopeTransactions.map((tx) => {
                    const cumBal = runningBalances.get(tx.id) ?? 0;
                    const displayDesc =
                      maskPrivateResidentNames && tx.type === 'recette' && tx.id.startsWith('tx-rec-')
                        ? tx.description.replace(/\s*\([^)]*\)\s*$/, '')
                        : tx.description;
                    return (
                      <tr key={tx.id}>
                        <td className="py-1.5 px-2 font-mono whitespace-nowrap">
                          {formatShortDate(tx.date, lang)}
                        </td>
                        <td className="py-1.5 px-2">
                          <div className="font-semibold text-slate-900 flex items-center gap-1.5 flex-wrap">
                            <span>{displayDesc}</span>
                            {!isCarryOverTransaction(tx) && (
                              <PaidOfficialStamp label="PAYÉ" size="pill" />
                            )}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {getCategoryLabel(tx.category, lang)} · {getPaymentMethodLabel(tx.paymentMethod, lang)}
                            {tx.referenceDoc ? ` · ${tx.referenceDoc}` : ''}
                          </div>
                        </td>
                        <td className="py-1.5 px-2 text-end font-mono font-bold text-emerald-700 whitespace-nowrap">
                          {tx.type === 'recette' ? formatDZD(tx.amountDZD, lang) : '—'}
                        </td>
                        <td className="py-1.5 px-2 text-end font-mono font-bold text-rose-700 whitespace-nowrap">
                          {tx.type === 'depense' ? formatDZD(tx.amountDZD, lang) : '—'}
                        </td>
                        <td className="py-1.5 px-2 text-end font-mono font-semibold text-slate-800 whitespace-nowrap">
                          {formatDZD(cumBal, lang)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Triple Synchronized Committee Signatures */}
        <div className="pt-4 border-t border-slate-200 space-y-3 print-avoid-break">
          <p className="text-slate-500 text-[11px]">
            {t('madeAt')} {building.wilaya}, {t('onDate')} {formatDateFr(new Date().toISOString(), lang)} — Affiché
            pour transparence auprès des copropriétaires du {building.buildingNumber}.
          </p>
          <div className="grid grid-cols-3 gap-4">
            <div className="text-center border border-dashed border-slate-300 rounded-xl p-2.5 flex flex-col items-center justify-between gap-1">
              <span className="text-[10px] font-bold uppercase text-slate-500">
                {lang === 'ar' ? 'أمين المال' : 'Le Trésorier'}
              </span>
              <SyndicOfficialStamp building={building} variant="treasurer" compact />
              <span className="font-bold text-slate-900">{lang === 'ar' ? 'أمين المال' : 'Le Trésorier'}</span>
            </div>
            <div className="text-center border border-dashed border-slate-300 rounded-xl p-2.5 flex flex-col items-center justify-between gap-1">
              <span className="text-[10px] font-bold uppercase text-slate-500">
                {lang === 'ar' ? 'المسؤول التقني' : 'Resp. Technique'}
              </span>
              <SyndicOfficialStamp building={building} variant="technical" compact />
              <span className="font-bold text-slate-900">{lang === 'ar' ? 'المسؤول التقني' : 'Resp. Technique'}</span>
            </div>
            <div className="text-center border border-dashed border-slate-300 rounded-xl p-2.5 flex flex-col items-center justify-between gap-1">
              <span className="text-[10px] font-bold uppercase text-slate-500">{t('syndicStamp')}</span>
              <SyndicOfficialStamp building={building} variant="president" compact />
              <span className="font-bold text-slate-900">{lang === 'ar' ? 'الرئيس' : 'Le Président'}</span>
            </div>
          </div>
        </div>
      </div>
    </PrintModalShell>
  );
};
