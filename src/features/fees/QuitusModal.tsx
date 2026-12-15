import React from 'react';
import { Award, CheckCircle2, AlertTriangle, Printer, Share2, X } from 'lucide-react';
import { Apartment, BuildingInfo, PaymentRecord } from '../../types';
import {
  buildWhatsAppUrl,
  formatDZD,
  formatDateFr,
  formatMonthName,
  getDynamicYears,
} from '../../utils/helpers';
import { useI18n } from '../../i18n';
import { useToast } from '../../components/ui/ToastProvider';
import { PrintModalShell, triggerPrintWithTitle } from '../../components/ui/PrintModalShell';
import { PaidOfficialStamp, SyndicOfficialStamp } from '../../components/ui/OfficialStamps';

interface QuitusModalProps {
  apartment: Apartment | null;
  building: BuildingInfo;
  payments: PaymentRecord[];
  onClose: () => void;
}

export const QuitusModal: React.FC<QuitusModalProps> = ({
  apartment,
  building,
  payments,
  onClose,
}) => {
  const { lang, t } = useI18n();
  const toast = useToast();

  if (!apartment) return null;

  const aptPayments = [...payments]
    .filter((p) => p.apartmentId === apartment.id)
    .sort((a, b) => new Date(b.paymentDate).getTime() - new Date(a.paymentDate).getTime());

  const activeYears = getDynamicYears(payments).filter(
    (y) => Number(y) >= 2025 && Number(y) <= new Date().getFullYear()
  );
  const standardFee = building.standardMonthlyFeeDZD;

  const yearBalances = activeYears.map((yr) => {
    const paid = aptPayments
      .filter((p) => p.month === yr || p.month.startsWith(`${yr}-`))
      .reduce((s, p) => s + p.amountDZD, 0);
    const remaining = apartment.occupancy === 'vacant' ? 0 : Math.max(0, standardFee - paid);
    return { year: yr, paid, remaining };
  });

  const totalRemaining = yearBalances.reduce((s, b) => s + b.remaining, 0);
  const totalPaidAllTime = aptPayments.reduce((s, p) => s + p.amountDZD, 0);
  const isClear = totalRemaining === 0;
  const todayIso = new Date().toISOString().slice(0, 10);
  const docNumber = `QTS-${new Date().getFullYear()}-${apartment.number.replace(/\s+/g, '')}`;

  const handlePrint = () => {
    triggerPrintWithTitle(`Quitus_${apartment.number}_${building.buildingNumber}_${todayIso}`);
  };

  const handleShareWhatsApp = () => {
    const text = [
      `🏅 *ATTESTATION DE QUITUS SYNDIC — ${building.buildingNumber}* (${building.residenceName})`,
      `📄 Réf : *${docNumber}* · Date : ${formatDateFr(todayIso, lang)}`,
      `🏠 Logement : *${apartment.number}* (${apartment.type} — Étage ${apartment.floor})`,
      `👤 Copropriétaire : *${apartment.resident.name}*`,
      isClear
        ? `✅ Situation : *LIBRE DE TOUTE DETTE DE COPROPRIÉTÉ (0 DZD restant)*`
        : `⚠️ Solde restant à apurer : *${formatDZD(totalRemaining, lang)}*`,
      `💰 Total cotisations réglées : ${formatDZD(totalPaidAllTime, lang)}`,
      '',
      `Délivré par le Président du Syndic — ${building.syndicPresident}`,
    ].join('\n');

    navigator.clipboard.writeText(text).catch(() => {});
    const direct = buildWhatsAppUrl(apartment.resident.phone, text);
    toast.success('Attestation copiée et prête pour WhatsApp');
    window.open(direct || `https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <PrintModalShell open={Boolean(apartment)} onClose={onClose} maxWidthClass="max-w-3xl">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800 no-print">
        <div className="flex items-center gap-2">
          <Award className="w-5 h-5 text-emerald-600" />
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            {lang === 'ar' ? 'شهادة براءة الذمة (Quitus A4)' : 'Attestation de Quitus Syndic (A4)'}
          </h3>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleShareWhatsApp}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 rounded-lg border border-emerald-200 dark:border-emerald-800 cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>WhatsApp</span>
          </button>
          <button
            onClick={handlePrint}
            className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-xs cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>{t('printA4')} / PDF</span>
          </button>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <div className="p-6 sm:p-8 bg-white text-slate-900 border border-slate-300 rounded-xl print-card space-y-5 text-xs sm:text-sm font-sans">
        {/* Official Header */}
        <div className="border-b-2 border-slate-900 pb-4 flex justify-between items-start gap-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              {t('republicHeader')}
            </p>
            <h2 className="text-lg font-black tracking-tight text-slate-900 mt-1">
              {t('syndicOfficialHeader')}
            </h2>
            <p className="text-xs text-slate-700 font-semibold">
              {building.residenceName} — {building.buildingNumber} ({building.wilaya})
            </p>
            <p className="text-[11px] text-slate-500">{building.gestImmoAgency}</p>
          </div>
          <div className="text-end">
            <span className="inline-block px-3 py-1 bg-slate-100 text-slate-900 font-mono font-bold text-xs rounded border border-slate-300">
              {docNumber}
            </span>
            <p className="text-[11px] text-slate-500 mt-1">
              Délivré le <strong>{formatDateFr(todayIso, lang)}</strong>
            </p>
          </div>
        </div>

        <div
          className={`p-3.5 rounded-xl border flex flex-col sm:flex-row items-center justify-between gap-3 ${
            isClear ? 'bg-emerald-50 border-emerald-200' : 'bg-amber-50 border-amber-200'
          }`}
        >
          <div className="text-center sm:text-start">
            <h3
              className={`text-sm sm:text-base font-black uppercase tracking-widest ${
                isClear ? 'text-emerald-950' : 'text-amber-950'
              }`}
            >
              {isClear
                ? 'ATTESTATION DE QUITUS DE CHARGES DE COPROPRIÉTÉ'
                : 'RELEVÉ DE SITUATION DE CHARGES DE COPROPRIÉTÉ'}
            </h3>
            <p className="text-[11px] text-slate-600 mt-0.5">
              Document officiel valable pour dossier de cession, location ou régularisation AADL / Gest-Immo
            </p>
          </div>
          <PaidOfficialStamp
            label={isClear ? 'PAYÉ' : 'PAYÉ · PARTIEL'}
            subLabel={isClear ? 'QUITUS À JOUR ✓' : `RESTE ${formatDZD(totalRemaining, 'fr')}`}
            variant={isClear ? 'paid' : 'partial'}
            size="md"
          />
        </div>

        <div className="space-y-3 leading-relaxed text-slate-800">
          <p>
            Je soussigné, <strong>{building.syndicPresident}</strong>, agissant en qualité de Président du Comité
            Syndical des Copropriétaires du bâtiment <strong>{building.buildingNumber}</strong> ({building.residenceName},{' '}
            {building.wilaya}), atteste par la présente que le logement désigné ci-dessous :
          </p>

          <div className="grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
            <div>
              <span className="text-slate-500 block">Désignation du logement :</span>
              <strong className="text-sm text-slate-900">
                Porte {apartment.number} ({apartment.type} · {apartment.surfaceM2} m² ·{' '}
                {apartment.floor === 0 ? 'RDC' : `Étage ${apartment.floor}`})
              </strong>
            </div>
            <div>
              <span className="text-slate-500 block">Copropriétaire titulaire :</span>
              <strong className="text-sm text-slate-900">{apartment.resident.name}</strong>
              {apartment.resident.aadlFolderNumber && (
                <span className="block font-mono text-[11px] text-slate-600">
                  Dossier AADL : {apartment.resident.aadlFolderNumber}
                </span>
              )}
            </div>
          </div>

          {isClear ? (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-300 flex items-center gap-2.5 text-emerald-950 font-semibold text-xs">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <span>
                Est entièrement <strong>À JOUR (LIBRE DE TOUTE DETTE DE COPROPRIÉTÉ)</strong> vis-à-vis de la
                trésorerie du Syndic à la date du {formatDateFr(todayIso, lang)}.
              </span>
            </div>
          ) : (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 flex items-center gap-2.5 text-amber-950 font-semibold text-xs">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
              <span>
                Présente un solde restant à régulariser de <strong>{formatDZD(totalRemaining, lang)}</strong> sur les
                exercices arrêtés à ce jour.
              </span>
            </div>
          )}
        </div>

        {/* Summary by Exercise */}
        {yearBalances.length > 0 && (
          <div className="space-y-1.5">
            <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              I. Situation par exercice
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
              {yearBalances.map((yb) => (
                <div key={yb.year} className="p-2.5 rounded-lg border border-slate-200 bg-slate-50 flex justify-between items-center">
                  <div>
                    <span className="font-bold text-slate-900 block">Exercice {yb.year}</span>
                    <span className="text-[11px] text-slate-500 font-mono">
                      Versé : {formatDZD(yb.paid, lang)}
                    </span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold font-mono ${
                      yb.remaining === 0
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {yb.remaining === 0 ? 'Soldé ✓' : `Dû : ${formatDZD(yb.remaining, lang)}`}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Complete Receipts Table */}
        <div className="space-y-1.5">
          <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
            II. Historique intégral des quittances délivrées ({aptPayments.length})
          </h4>
          <div className="border border-slate-300 rounded-lg overflow-hidden">
            <table className="w-full text-xs">
              <thead className="bg-slate-100 text-slate-700 border-b border-slate-300">
                <tr>
                  <th className="py-2 px-3 text-start">N° Quittance</th>
                  <th className="py-2 px-3 text-start">Exercice / Période</th>
                  <th className="py-2 px-3 text-start">Date & Mode</th>
                  <th className="py-2 px-3 text-end">Montant réglé</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {aptPayments.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-3 px-3 text-center text-slate-400">
                      Aucun versement enregistré
                    </td>
                  </tr>
                ) : (
                  aptPayments.map((p) => (
                    <tr key={p.id}>
                      <td className="py-1.5 px-3 font-mono font-bold">{p.receiptNumber}</td>
                      <td className="py-1.5 px-3">{formatMonthName(p.month, lang)}</td>
                      <td className="py-1.5 px-3 text-slate-600">
                        {formatDateFr(p.paymentDate.slice(0, 10), lang)} ({p.paymentMethod})
                      </td>
                      <td className="py-1.5 px-3 text-end font-mono font-bold">
                        <span className="inline-flex items-center justify-end gap-2">
                          <PaidOfficialStamp label="PAYÉ" size="pill" />
                          <span>{formatDZD(p.amountDZD, lang)}</span>
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {aptPayments.length > 0 && (
                <tfoot className="bg-slate-100 border-t border-slate-300 font-bold">
                  <tr>
                    <td colSpan={3} className="py-2 px-3 uppercase text-[11px]">
                      Total cumulé versé par le logement
                    </td>
                    <td className="py-2 px-3 text-end font-mono text-emerald-800">
                      {formatDZD(totalPaidAllTime, lang)}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>

        {/* Dual Official Stamped Signatures */}
        <div className="pt-4 grid grid-cols-2 gap-6 items-end text-xs print-avoid-break">
          <div className="text-center border border-dashed border-slate-300 rounded-xl p-3 flex flex-col items-center justify-between gap-1">
            <span className="text-[10px] font-bold uppercase text-slate-500">
              Visa Trésorier du Syndic
            </span>
            <SyndicOfficialStamp building={building} variant="treasurer" compact />
            <span className="font-bold text-slate-900">{building.committee?.treasurer || '—'}</span>
          </div>

          <div className="text-center border border-dashed border-slate-300 rounded-xl p-3 flex flex-col items-center justify-between gap-1">
            <span className="text-[10px] font-bold uppercase text-slate-500">{t('stampAndSignature')}</span>
            <SyndicOfficialStamp building={building} variant="president" compact />
            <div className="text-xs font-bold text-slate-900">
              {building.syndicPresident}
              <span className="block text-[10px] font-normal text-slate-500">{t('syndicPresidentRole')}</span>
            </div>
          </div>
        </div>

        <p className="text-[10px] text-slate-400 text-center font-mono pt-1">
          {t('madeAt')} {building.wilaya}, {t('onDate')} {formatDateFr(todayIso, lang)} · Réf : {docNumber} · Tél Syndic :{' '}
          {building.syndicPhone || '—'}
        </p>
      </div>
    </PrintModalShell>
  );
};
