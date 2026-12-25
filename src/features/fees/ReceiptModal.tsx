import React, { useState } from 'react';
import { Printer, Pencil, Trash2, X, CheckCircle2, Share2, Scissors, FileText } from 'lucide-react';
import { Apartment, BuildingInfo, PaymentRecord } from '../../types';
import {
  buildWhatsAppUrl,
  formatDZD,
  formatDateFr,
  formatMonthName,
  generateReceiptWhatsAppText,
  numberToFrenchWords,
} from '../../utils/helpers';
import { useI18n } from '../../i18n';
import { useToast } from '../../components/ui/ToastProvider';
import { PrintModalShell, triggerPrintWithTitle } from '../../components/ui/PrintModalShell';
import { PaidOfficialStamp, SyndicOfficialStamp } from '../../components/ui/OfficialStamps';

interface ReceiptModalProps {
  payment: PaymentRecord | null;
  building: BuildingInfo;
  apartments?: Apartment[];
  allPayments?: PaymentRecord[];
  onEdit?: (payment: PaymentRecord) => void;
  onDelete?: (payment: PaymentRecord) => void;
  onClose: () => void;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({
  payment,
  building,
  apartments,
  allPayments,
  onEdit,
  onDelete,
  onClose,
}) => {
  const { lang, t } = useI18n();
  const toast = useToast();
  const [printLayout, setPrintLayout] = useState<'single' | 'dual_stub'>('single');

  if (!payment) return null;

  const apt = apartments?.find((a) => a.id === payment.apartmentId);
  const periodPayments = (allPayments || [payment]).filter(
    (p) => p.apartmentId === payment.apartmentId && p.month === payment.month
  );
  const paidForPeriod = periodPayments.reduce((sum, p) => sum + p.amountDZD, 0);
  const standardFee = building.standardMonthlyFeeDZD || 0;
  const remaining = Math.max(0, standardFee - paidForPeriod);
  const isSettled = remaining === 0;

  const handlePrint = () => {
    triggerPrintWithTitle(`Quittance_${payment.receiptNumber}_${payment.apartmentNumber}`);
  };

  const handleShareWhatsApp = () => {
    const text = generateReceiptWhatsAppText(payment, building, remaining, lang);
    navigator.clipboard.writeText(text).catch(() => {});
    const directUrl = buildWhatsAppUrl(apt?.resident.phone, text);
    const targetUrl = directUrl || `https://wa.me/?text=${encodeURIComponent(text)}`;
    toast.success(
      lang === 'ar' ? 'تم تجهيز وصل الدفع عبر واتساب' : 'Quittance copiée et prête pour WhatsApp'
    );
    window.open(targetUrl, '_blank', 'noopener,noreferrer');
  };

  const includedItems =
    lang === 'ar'
      ? [
          '1. صيانة وإصلاح المصعدين والأجزاء الميكانيكية',
          '2. فاتورة كهرباء سونلغاز (إنارة السلالم والمضخات)',
          '3. صيانة وتنظيف خزان المياه ومجموعة الضغط (الطابق السفلي)',
          '4. النظافة الدورية للطوابق ومدخل العمارة والمستلزمات',
        ]
      : [
          '1. Entretien et maintenance des ascenseurs et équipements communs',
          "2. Factures d'électricité Sonelgaz (éclairage cages d'escalier et pompes)",
          "3. Entretien du groupe de surpression d'eau & bâche à eau (sous-sol)",
          "4. Nettoyage régulier des paliers, hall d'entrée et fournitures d'entretien",
        ];

  const renderReceiptCopy = (copyLabel?: string, compact = false) => (
    <div
      className={`bg-white text-slate-900 border border-slate-300 rounded-xl print-card print-avoid-break ${
        compact ? 'p-4 space-y-3 text-[11px]' : 'p-6 sm:p-8 space-y-5 text-xs sm:text-sm'
      } font-sans`}
    >
      <div className="border-b-2 border-slate-900 pb-3 flex justify-between items-start gap-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              {t('republicHeader')}
            </p>
            {copyLabel && (
              <span className="px-2 py-0.5 rounded bg-slate-900 text-white text-[9px] font-bold uppercase tracking-wider">
                {copyLabel}
              </span>
            )}
          </div>
          <h2 className={`${compact ? 'text-sm' : 'text-lg'} font-black tracking-tight text-slate-900 mt-0.5`}>
            {t('syndicOfficialHeader')}
          </h2>
          <p className="text-xs text-slate-700 font-semibold">
            {building.residenceName} — {building.buildingNumber}
          </p>
          <p className="text-[11px] text-slate-500">
            {building.wilaya} · {building.gestImmoAgency}
          </p>
        </div>

        <div className="text-end shrink-0">
          <span className="inline-block px-3 py-1 bg-slate-100 text-slate-900 font-mono font-bold text-xs rounded border border-slate-300">
            {payment.receiptNumber}
          </span>
          <p className="text-[11px] text-slate-500 mt-1">
            {t('collectionDate')}{' '}
            <strong className="text-slate-800">{formatDateFr(payment.paymentDate, lang)}</strong>
          </p>
        </div>
      </div>

      <div className="bg-slate-100 p-2.5 rounded-lg text-center border border-slate-200">
        <h3 className={`${compact ? 'text-xs' : 'text-sm'} font-black uppercase tracking-widest text-slate-900`}>
          {t('receiptDocTitle')}
        </h3>
        <p className="text-xs text-slate-600 font-medium mt-0.5">
          {t('period')} <strong>{formatMonthName(payment.month, lang)}</strong>
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4 py-2 border-b border-slate-200">
        <div className="space-y-0.5">
          <span className="text-[10px] text-slate-500 uppercase tracking-wider block">
            {t('residentCol')} :
          </span>
          <p className="font-bold text-sm text-slate-900">{payment.residentName}</p>
          <p className="text-xs text-slate-700">
            <strong>{payment.apartmentNumber}</strong>
            {apt ? ` · ${apt.floor === 0 ? 'RDC' : `Étage ${apt.floor}`}` : ''}
          </p>
          {apt?.resident.aadlFolderNumber && (
            <p className="text-[11px] font-mono text-slate-500">
              Dossier AADL : {apt.resident.aadlFolderNumber}
            </p>
          )}
        </div>

        <div className="space-y-0.5 text-end">
          <span className="text-[10px] text-slate-500 uppercase tracking-wider block">
            {t('paymentMethodLabel')}
          </span>
          <p className="font-bold text-slate-900 flex items-center justify-end gap-1.5">
            <span>{payment.paymentMethod}</span>
            {payment.paymentMethod === 'Espèces' && (
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 border border-emerald-300">
                {t('inCashLabel')}
              </span>
            )}
          </p>
          <p className="text-xs text-slate-600">
            {t('collectedByLabel')} <strong>{lang === 'ar' ? 'اللجنة' : 'Bureau du Comité'}</strong>
          </p>
          {payment.notes && (
            <p className="text-[11px] text-slate-500 italic truncate max-w-[240px] ms-auto">
              {payment.notes}
            </p>
          )}
        </div>
      </div>

      {!compact && (
        <div className="space-y-1">
          {includedItems.map((line, i) => (
            <div key={i} className="flex justify-between items-center py-0.5 text-xs">
              <span className="text-slate-600">{line}</span>
              <span className="font-mono text-slate-800 font-semibold">{lang === 'ar' ? 'مدرج' : 'Inclus'}</span>
            </div>
          ))}
        </div>
      )}

      {/* Amount & Account Balance Situation */}
      <div className="space-y-2.5">
        <div className="pt-2.5 border-t-2 border-slate-900 flex flex-wrap justify-between items-center gap-3">
          <div>
            <span className={`${compact ? 'text-xs' : 'text-sm'} font-extrabold uppercase tracking-wider text-slate-900 block`}>
              {t('amountReceivedLabel')} {payment.paymentMethod === 'Espèces' ? t('inCashLabel') : ''} :
            </span>
            <span className={`${compact ? 'text-lg' : 'text-2xl'} font-black font-mono tracking-tight text-slate-900`}>
              {formatDZD(payment.amountDZD, lang)}
            </span>
          </div>

          <PaidOfficialStamp
            label={isSettled ? 'PAYÉ' : 'PAYÉ · ACOMPTE'}
            subLabel={`${formatDateFr(payment.paymentDate, 'fr')} · ${payment.paymentMethod}`}
            variant={isSettled ? 'paid' : 'partial'}
            size={compact ? 'md' : 'lg'}
          />
        </div>

        {standardFee > 0 && (
          <div className="grid grid-cols-3 gap-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px]">
            <div>
              <span className="text-slate-500 block">
                {lang === 'ar' ? 'واجب الفترة' : 'Cotisation période'}
              </span>
              <strong className="font-mono text-slate-900">{formatDZD(standardFee, lang)}</strong>
            </div>
            <div>
              <span className="text-slate-500 block">
                {lang === 'ar' ? 'مجموع المدفوع' : 'Cumul versé'}
              </span>
              <strong className="font-mono text-emerald-700">{formatDZD(paidForPeriod, lang)}</strong>
            </div>
            <div className="text-end">
              <span className="text-slate-500 block">
                {lang === 'ar' ? 'الباقي للدفع' : 'Reste à payer'}
              </span>
              <strong className={`font-mono ${isSettled ? 'text-emerald-700' : 'text-amber-700'}`}>
                {isSettled
                  ? lang === 'ar'
                    ? '0 دج (مسدد بالكامل)'
                    : '0 DZD (Soldé ✓)'
                  : formatDZD(remaining, lang)}
              </strong>
            </div>
          </div>
        )}

        <div className="p-2.5 bg-slate-50 rounded border border-slate-200 text-[11px] italic text-slate-700">
          {t('stoppedAtAmount')}{' '}
          <strong>
            {lang === 'ar'
              ? `${formatDZD(payment.amountDZD, 'ar')} (${numberToFrenchWords(payment.amountDZD)})`
              : numberToFrenchWords(payment.amountDZD)}
          </strong>
          .
        </div>
      </div>

      <div className={`${compact ? 'pt-2' : 'pt-4'} grid grid-cols-2 gap-6 items-end text-xs`}>
        <div>
          <p className="text-slate-500 text-[10px] leading-snug">{t('receiptLegalNote')}</p>
          <p className="text-[10px] text-slate-400 mt-1.5 font-mono">
            Réf : {payment.receiptNumber} · Tél Syndic : {building.syndicPhone || '—'}
          </p>
        </div>

        <div className="text-center border border-dashed border-slate-300 rounded-xl p-2.5 flex flex-col items-center justify-between gap-1">
          <span className="text-[10px] font-bold uppercase text-slate-500">{t('stampAndSignature')}</span>
          <SyndicOfficialStamp building={building} compact={compact} />
          <div className="text-[11px] font-bold text-slate-800 leading-tight">
            {lang === 'ar' ? 'الرئيس' : 'Le Président'}
            <span className="block text-[9px] font-normal text-slate-500">{t('syndicPresidentRole')}</span>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <PrintModalShell open={Boolean(payment)} onClose={onClose} maxWidthClass="max-w-3xl">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800 no-print">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="w-5 h-5 text-emerald-600" />
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            {t('receiptModalTitle')}
          </h3>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Print Format Switcher */}
          <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setPrintLayout('single')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md cursor-pointer ${
                printLayout === 'single'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                  : 'text-slate-500'
              }`}
            >
              <FileText className="w-3 h-3" />
              <span>{lang === 'ar' ? 'نسخة واحدة' : '1 Exemplaire'}</span>
            </button>
            <button
              type="button"
              onClick={() => setPrintLayout('dual_stub')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md cursor-pointer ${
                printLayout === 'dual_stub'
                  ? 'bg-white dark:bg-slate-700 text-emerald-700 dark:text-emerald-300 shadow-2xs'
                  : 'text-slate-500'
              }`}
            >
              <Scissors className="w-3 h-3" />
              <span>{lang === 'ar' ? 'وصل + جذر (A4)' : 'Souche + Reçu A4'}</span>
            </button>
          </div>

          {onEdit && (
            <button
              onClick={() => onEdit(payment)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 rounded-lg border border-amber-200 dark:border-amber-800 cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>{t('edit')}</span>
            </button>
          )}
          {onDelete && (
            <button
              onClick={() => onDelete(payment)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 rounded-lg border border-rose-200 dark:border-rose-800 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'حذف' : 'Supprimer'}</span>
            </button>
          )}
          <button
            onClick={handleShareWhatsApp}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 rounded-lg border border-emerald-200 dark:border-emerald-800 cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>WhatsApp</span>
          </button>
          <button
            onClick={handlePrint}
            className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-sm cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>{t('printReceiptBtn')} / PDF</span>
          </button>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {printLayout === 'single' ? (
        renderReceiptCopy(lang === 'ar' ? 'نسخة أصلية' : 'Exemplaire Officiel', false)
      ) : (
        <div className="space-y-3">
          {renderReceiptCopy(
            lang === 'ar' ? 'جذر الأرشيف — مكتب السانديك' : 'SOUCHE SYNDIC (À conserver au registre)',
            true
          )}
          <div className="flex items-center gap-2 py-1 text-[10px] font-mono text-slate-400 select-none">
            <Scissors className="w-3.5 h-3.5 shrink-0" />
            <div className="w-full border-t border-dashed border-slate-400" />
            <span className="shrink-0 uppercase">
              {lang === 'ar' ? 'خط القص' : 'Découper ici'}
            </span>
            <div className="w-full border-t border-dashed border-slate-400" />
          </div>
          {renderReceiptCopy(
            lang === 'ar' ? 'نسخة المالك / الساكن' : 'EXEMPLAIRE COPROPRIÉTAIRE (À remettre)',
            true
          )}
        </div>
      )}
    </PrintModalShell>
  );
};
