import React, { useEffect, useState } from 'react';
import { PlusCircle, Pencil, Trash2, X, AlertTriangle } from 'lucide-react';
import { Apartment, AppData, PaymentMethod, PaymentRecord } from '../../types';
import {
  formatDZD,
  formatMonthName,
  getAvailableFeePeriods,
  getCurrentMonthStr,
} from '../../utils/helpers';
import { useI18n } from '../../i18n';

interface RecordPaymentModalProps {
  data: AppData;
  defaultApt?: Apartment | null;
  editingPayment?: PaymentRecord | null;
  onClose: () => void;
  onSavePayment: (payment: PaymentRecord, openReceiptImmediately: boolean) => void;
  onDeletePayment?: (payment: PaymentRecord) => void;
}

export const RecordPaymentModal: React.FC<RecordPaymentModalProps> = ({
  data,
  defaultApt,
  editingPayment,
  onClose,
  onSavePayment,
  onDeletePayment,
}) => {
  const { lang, t } = useI18n();
  const currentMonth = getCurrentMonthStr();
  const initialAptId = editingPayment
    ? editingPayment.apartmentId
    : defaultApt
      ? defaultApt.id
      : data.apartments[0]?.id || '';
  const [selectedAptId, setSelectedAptId] = useState<string>(initialAptId);
  const [month, setMonth] = useState<string>(editingPayment ? editingPayment.month : currentMonth);
  const [paymentDate, setPaymentDate] = useState<string>(
    editingPayment
      ? (editingPayment.paymentDate || new Date().toISOString()).slice(0, 10)
      : new Date().toISOString().slice(0, 10)
  );
  const [customReceiptNumber, setCustomReceiptNumber] = useState<string>(
    editingPayment ? editingPayment.receiptNumber : ''
  );
  const [amount, setAmount] = useState<number>(() => {
    if (editingPayment) return editingPayment.amountDZD;
    const alreadyPaid = data.payments
      .filter((p) => p.apartmentId === initialAptId && p.month === currentMonth)
      .reduce((sum, p) => sum + p.amountDZD, 0);
    const remaining = data.building.standardMonthlyFeeDZD - alreadyPaid;
    return remaining > 0 ? remaining : data.building.standardMonthlyFeeDZD;
  });
  const [method, setMethod] = useState<PaymentMethod>(
    editingPayment ? editingPayment.paymentMethod : 'Espèces'
  );
  const [collectedBy, setCollectedBy] = useState<string>(
    editingPayment ? editingPayment.collectedBy : data.building.syndicPresident
  );
  const [notes, setNotes] = useState<string>(
    editingPayment ? editingPayment.notes || '' : 'Règlement cotisation en espèces'
  );
  const [printDirectly, setPrintDirectly] = useState<boolean>(!editingPayment);

  const selectedApt = data.apartments.find((a) => a.id === selectedAptId);
  const existingPaymentsForPeriod = data.payments.filter(
    (p) => p.id !== editingPayment?.id && p.apartmentId === selectedAptId && p.month === month
  );
  const existingTotalForPeriod = existingPaymentsForPeriod.reduce((sum, p) => sum + p.amountDZD, 0);
  const standardFee = data.building.standardMonthlyFeeDZD;
  const remainingForPeriod = Math.max(0, standardFee - existingTotalForPeriod);

  useEffect(() => {
    if (editingPayment && selectedAptId === editingPayment.apartmentId && month === editingPayment.month) {
      setAmount(editingPayment.amountDZD);
      return;
    }
    const alreadyPaid = data.payments
      .filter((p) => p.id !== editingPayment?.id && p.apartmentId === selectedAptId && p.month === month)
      .reduce((sum, p) => sum + p.amountDZD, 0);
    const remaining = data.building.standardMonthlyFeeDZD - alreadyPaid;
    setAmount(remaining > 0 ? remaining : data.building.standardMonthlyFeeDZD);
  }, [selectedAptId, month, data.payments, data.building.standardMonthlyFeeDZD, editingPayment]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedApt || amount <= 0) return;

    const isoDate = paymentDate ? `${paymentDate}T10:00:00.000Z` : new Date().toISOString();

    if (editingPayment) {
      const updatedPayment: PaymentRecord = {
        ...editingPayment,
        receiptNumber: customReceiptNumber.trim() || editingPayment.receiptNumber,
        apartmentId: selectedApt.id,
        apartmentNumber: selectedApt.number,
        residentName: selectedApt.resident.name,
        month,
        amountDZD: Number(amount),
        paymentDate: isoDate,
        paymentMethod: method,
        collectedBy: collectedBy.trim() || data.building.syndicPresident,
        notes,
      };
      onSavePayment(updatedPayment, printDirectly);
      return;
    }

    const prefix = `REC-${month}-`;
    const maxSeq = data.payments.reduce((max, p) => {
      if (p.receiptNumber.startsWith(prefix)) {
        const parsedSeq = parseInt(p.receiptNumber.slice(prefix.length), 10);
        if (!isNaN(parsedSeq) && parsedSeq > max) return parsedSeq;
      }
      return max;
    }, 0);
    const seq = String(maxSeq + 1).padStart(3, '0');
    const receiptNumber = customReceiptNumber.trim() || `${prefix}${seq}`;

    const newPayment: PaymentRecord = {
      id: `pay-${month}-${Date.now()}`,
      receiptNumber,
      apartmentId: selectedApt.id,
      apartmentNumber: selectedApt.number,
      residentName: selectedApt.resident.name,
      month,
      amountDZD: Number(amount),
      paymentDate: isoDate,
      paymentMethod: method,
      collectedBy: collectedBy.trim() || data.building.syndicPresident,
      notes,
    };

    onSavePayment(newPayment, printDirectly);
  };

  const presetMonths = getAvailableFeePeriods(
    data.building.feeFrequency || 'annuel',
    data.payments,
    data.transactions
  );
  const monthOptions = editingPayment && !presetMonths.includes(editingPayment.month)
    ? [editingPayment.month, ...presetMonths]
    : presetMonths;

  const bureauCollectors = Array.from(
    new Set(
      [
        data.building.syndicPresident,
        data.building.committee?.treasurer,
        data.building.committee?.technicalLead,
      ]
        .map((n) => (n || '').trim())
        .filter(Boolean)
    )
  );

  const dynamicPresets = Array.from(
    new Set(
      [
        ...(remainingForPeriod > 0 ? [remainingForPeriod] : []),
        ...(standardFee > 0 ? [standardFee, Math.round(standardFee / 2)] : []),
        1000,
        2000,
        3000,
        4000,
        5000,
      ].filter((v) => v > 0)
    )
  ).sort((a, b) => a - b);

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 no-print overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-6 shadow-xl space-y-4 my-6">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2 flex-wrap">
            {editingPayment ? (
              <Pencil className="w-5 h-5 text-amber-600" />
            ) : (
              <PlusCircle className="w-5 h-5 text-emerald-600" />
            )}
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {editingPayment
                ? lang === 'ar'
                  ? 'تعديل الاشتراك والوصل'
                  : 'Modifier la Cotisation & Quittance'
                : t('recordPaymentTitle')}
            </h3>
            {editingPayment && (
              <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                {editingPayment.receiptNumber}
              </span>
            )}
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
          <div>
            <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">
              {t('aptResidentLabel')}
            </label>
            <select
              value={selectedAptId}
              onChange={(e) => setSelectedAptId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold"
              required
            >
              {data.apartments.map((apt) => (
                <option key={apt.id} value={apt.id}>
                  {apt.number} ({apt.floor === 0 ? t('rdcShort') : `${t('floor')} ${apt.floor}`}) — {apt.resident.name}
                </option>
              ))}
            </select>
          </div>

          {selectedApt && (
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/60 flex items-center justify-between text-[11px]">
              <div>
                <span className="text-slate-400">{t('aadlFolder')} : </span>
                <span className="font-mono font-medium text-slate-700 dark:text-slate-300">
                  {selectedApt.resident.aadlFolderNumber || t('notProvided')}
                </span>
              </div>
              <div>
                <span className="text-slate-400">{t('phoneShort')} : </span>
                <span className="font-mono text-slate-700 dark:text-slate-300" dir="ltr">
                  {selectedApt.resident.phone}
                </span>
              </div>
            </div>
          )}

          {existingPaymentsForPeriod.length > 0 && (
            <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 flex items-start gap-2 text-[11px] text-amber-800 dark:text-amber-300">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <div>
                <strong>{t('duplicateWarningTitle')}</strong> {existingPaymentsForPeriod.length} versement(s) sur{' '}
                <strong>{formatMonthName(month, lang)}</strong> ({formatDZD(existingTotalForPeriod, lang)} —{' '}
                {existingPaymentsForPeriod.map((p) => p.receiptNumber).join(', ')}). Reste dû :{' '}
                <strong>{formatDZD(remainingForPeriod, lang)}</strong>.
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">
                {t('periodLabel')}
              </label>
              <select
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
              >
                {monthOptions.map((m) => (
                  <option key={m} value={m}>
                    {formatMonthName(m, lang)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between gap-1.5 mb-1">
                <label className="text-slate-700 dark:text-slate-300 font-medium">
                  {t('amountDzdLabel')}
                </label>
                {amount > 0 && amount % 50 !== 0 && (
                  <button
                    type="button"
                    onClick={() => setAmount(Math.max(50, Math.round(amount / 50) * 50))}
                    className="text-[10px] font-bold text-emerald-600 hover:text-emerald-700 dark:text-emerald-400 underline cursor-pointer"
                  >
                    {lang === 'ar'
                      ? `تقريب (${Math.max(50, Math.round(amount / 50) * 50)})`
                      : `Arrondir (${Math.max(50, Math.round(amount / 50) * 50)})`}
                  </button>
                )}
              </div>
              <input
                type="number"
                min="1"
                step="any"
                value={amount === 0 ? '' : amount}
                onChange={(e) => setAmount(e.target.value === '' ? 0 : Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono font-bold"
                required
              />
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {dynamicPresets.map((preset) => {
              const isRemaining = remainingForPeriod > 0 && remainingForPeriod < standardFee && preset === remainingForPeriod;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setAmount(preset)}
                  className={`px-2 py-1 rounded text-[11px] font-mono cursor-pointer transition-colors ${
                    amount === preset
                      ? 'bg-emerald-600 text-white font-bold'
                      : isRemaining
                      ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800 font-semibold'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
                  }`}
                >
                  {isRemaining ? `Solde ${formatDZD(preset, lang)}` : formatDZD(preset, lang)}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">
                {lang === 'ar' ? 'تاريخ التحصيل' : "Date d'encaissement"}
              </label>
              <input
                type="date"
                required
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">
                {lang === 'ar' ? 'رقم الوصل (تلقائي إذا تُرك فارغاً)' : 'N° Quittance (auto si vide)'}
              </label>
              <input
                type="text"
                value={customReceiptNumber}
                onChange={(e) => setCustomReceiptNumber(e.target.value)}
                placeholder={`REC-${month}-...`}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">
                {t('methodLabel')}
              </label>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value as PaymentMethod)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
              >
                <option value="Espèces">Espèces / نقداً</option>
                <option value="BaridiMob">BaridiMob</option>
                <option value="Virement CCP">Virement CCP</option>
                <option value="Chèque">Chèque / صك</option>
              </select>
            </div>

            <div>
              <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">
                {t('collectedByLabel')}
              </label>
              <input
                type="text"
                list="bureau-collectors-list"
                value={collectedBy}
                onChange={(e) => setCollectedBy(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
              />
              <datalist id="bureau-collectors-list">
                {bureauCollectors.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </div>
          </div>

          <div>
            <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">
              {t('notesRefLabel')}
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
            />
          </div>

          <div className="flex items-center gap-2 pt-1">
            <input
              type="checkbox"
              id="printNow"
              checked={printDirectly}
              onChange={(e) => setPrintDirectly(e.target.checked)}
              className="rounded text-emerald-600 focus:ring-emerald-500 w-4 h-4 cursor-pointer"
            />
            <label htmlFor="printNow" className="text-slate-700 dark:text-slate-300 font-medium cursor-pointer">
              {t('printAfterSave')}
            </label>
          </div>

          <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <div>
              {editingPayment && onDeletePayment && (
                <button
                  type="button"
                  onClick={() => onDeletePayment(editingPayment)}
                  className="flex items-center gap-1.5 px-3 py-2 font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 rounded-lg border border-rose-200 dark:border-rose-800 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'حذف' : 'Supprimer'}</span>
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-slate-600 dark:text-slate-400 cursor-pointer"
              >
                {t('cancel')}
              </button>
              <button
                type="submit"
                className={`px-4 py-2 font-semibold text-white rounded-lg shadow-sm cursor-pointer ${
                  editingPayment
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                {editingPayment ? t('save') : t('validatePayment')}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
