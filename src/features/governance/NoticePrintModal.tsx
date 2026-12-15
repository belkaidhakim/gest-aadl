import React, { useState } from 'react';
import { Printer, X, Megaphone, Eye, EyeOff, ListChecks, AlertCircle } from 'lucide-react';
import {
  BuildingInfo,
  Notice,
  Apartment,
  Vendor,
  AssemblyMinutes,
  HouseRuleSection,
  PaymentRecord,
} from '../../types';
import { formatDateFr, formatMonthName, formatDZD } from '../../utils/helpers';
import { useI18n } from '../../i18n';
import { PrintModalShell, triggerPrintWithTitle } from '../../components/ui/PrintModalShell';
import { PaidOfficialStamp, SyndicOfficialStamp } from '../../components/ui/OfficialStamps';

interface NoticePrintModalProps {
  notice?: Notice | null;
  unpaidNotice?: {
    month: string;
    unpaidApts: Apartment[];
  } | null;
  minutes?: AssemblyMinutes | null;
  houseRules?: HouseRuleSection[] | null;
  apartments?: Apartment[];
  payments?: PaymentRecord[];
  building: BuildingInfo;
  vendors?: Vendor[];
  onClose: () => void;
}

export const NoticePrintModal: React.FC<NoticePrintModalProps> = ({
  notice,
  unpaidNotice,
  minutes,
  houseRules,
  apartments = [],
  payments = [],
  building,
  vendors = [],
  onClose,
}) => {
  const { lang, t } = useI18n();
  const [feeScope, setFeeScope] = useState<'due_only' | 'all_apartments'>('due_only');
  const [hideNamesForHall, setHideNamesForHall] = useState<boolean>(false);

  const isOpen = Boolean(notice || unpaidNotice || minutes || houseRules);
  if (!isOpen) return null;

  const elevatorVendor = vendors.find(
    (v) => v.specialty.toLowerCase().includes('ascenseur') || v.name.toLowerCase().includes('ascenseur')
  );
  const isAnnual = (building.feeFrequency || 'annuel') === 'annuel';
  const standardFee = building.standardMonthlyFeeDZD || 0;

  const modalTitle = minutes
    ? lang === 'ar'
      ? 'محضر الجمعية العامة وقائمة الحضور'
      : "Procès-Verbal d'Assemblée Générale & Feuille de Présence"
    : houseRules
    ? lang === 'ar'
      ? 'النظام الداخلي الرسمي (للعرض في البهو)'
      : 'Règlement Intérieur Officiel (Affichage Hall)'
    : unpaidNotice
    ? feeScope === 'all_apartments'
      ? lang === 'ar'
        ? 'الوضعية الكاملة لاشتراكات الشقق'
        : 'État Général des Cotisations par Logement (A4)'
      : lang === 'ar'
      ? 'قائمة الاشتراكات غير المسددة والجزئية'
      : 'État des Cotisations Restant à Régulariser (Hall A4)'
    : lang === 'ar'
    ? 'إعلان رسمي للعرض في البهو'
    : 'Avis Officiel pour Affichage dans le Hall';

  const handlePrint = () => {
    if (minutes) {
      triggerPrintWithTitle(`PV_AG_${building.buildingNumber}_${minutes.date}`);
    } else if (houseRules) {
      triggerPrintWithTitle(`Reglement_Interieur_${building.buildingNumber}`);
    } else if (unpaidNotice) {
      triggerPrintWithTitle(
        `Etat_Cotisations_${building.buildingNumber}_${unpaidNotice.month}_${
          feeScope === 'all_apartments' ? 'Complet' : 'Impayes'
        }`
      );
    } else if (notice) {
      triggerPrintWithTitle(`Avis_Hall_${building.buildingNumber}_${notice.date}`);
    }
  };

  // Compute full fee status rows when unpaidNotice is open
  const periodMonth = unpaidNotice?.month || '';
  const periodPayments = payments.filter((p) => p.month === periodMonth);
  const aptFeeRows = apartments.map((apt) => {
    const matched = periodPayments.filter((p) => p.apartmentId === apt.id);
    const paid = matched.reduce((s, p) => s + p.amountDZD, 0);
    const isVacant = apt.occupancy === 'vacant';
    const remaining = isVacant ? 0 : Math.max(0, standardFee - paid);
    const status: 'paid' | 'partial' | 'unpaid' | 'vacant' = isVacant
      ? 'vacant'
      : remaining === 0 && (standardFee > 0 || paid > 0)
      ? 'paid'
      : paid > 0
      ? 'partial'
      : 'unpaid';
    return {
      apt,
      paid,
      remaining,
      status,
      receipts: matched.map((m) => m.receiptNumber).join(' / '),
    };
  });

  const dueRows = aptFeeRows.filter((r) => r.status === 'unpaid' || r.status === 'partial');
  const displayedFeeRows = feeScope === 'all_apartments' ? aptFeeRows : dueRows;
  const totalPaidPeriod = aptFeeRows.reduce((s, r) => s + r.paid, 0);
  const totalRemainingPeriod = aptFeeRows.reduce((s, r) => s + r.remaining, 0);

  const occupiedCount = apartments.filter((a) => a.occupancy !== 'vacant').length || apartments.length;
  const quorumPct =
    minutes && occupiedCount > 0
      ? Math.round((minutes.presentApartmentIds.length / occupiedCount) * 100)
      : 0;

  return (
    <PrintModalShell open={isOpen} onClose={onClose} maxWidthClass="max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800 no-print">
        <div className="flex items-center gap-2">
          <Megaphone className="w-5 h-5 text-emerald-600" />
          <h3 className="text-base font-bold text-slate-900 dark:text-white">{modalTitle}</h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {unpaidNotice && (
            <>
              <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setFeeScope('due_only')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md cursor-pointer ${
                    feeScope === 'due_only'
                      ? 'bg-white dark:bg-slate-700 text-rose-700 dark:text-rose-300 shadow-2xs'
                      : 'text-slate-500'
                  }`}
                >
                  <AlertCircle className="w-3 h-3" />
                  <span>{lang === 'ar' ? 'المتأخرات والجزئي' : 'Impayés & Partiels'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFeeScope('all_apartments')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md cursor-pointer ${
                    feeScope === 'all_apartments'
                      ? 'bg-white dark:bg-slate-700 text-emerald-700 dark:text-emerald-300 shadow-2xs'
                      : 'text-slate-500'
                  }`}
                >
                  <ListChecks className="w-3 h-3" />
                  <span>{lang === 'ar' ? 'كشف جميع الشقق' : 'État Complet (37)'}</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setHideNamesForHall((p) => !p)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                  hideNamesForHall
                    ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
                title="Masquer les noms de famille pour un affichage discret dans le hall"
              >
                {hideNamesForHall ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{hideNamesForHall ? 'Noms masqués (Hall)' : 'Noms affichés'}</span>
              </button>
            </>
          )}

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

      {/* Printable Paper Canvas */}
      <div className="p-6 sm:p-8 bg-white text-slate-900 border border-slate-300 rounded-xl print-card space-y-5">
        <div className="border-b-2 border-slate-900 pb-4 text-center space-y-1">
          <p className="text-[11px] font-bold uppercase tracking-widest text-slate-500">
            {t('republicHeader')}
          </p>
          <h1 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900">
            {t('syndicOfficialHeader')}
          </h1>
          <p className="text-sm font-bold text-slate-700">
            {building.residenceName} — {building.buildingNumber}
          </p>
          <p className="text-xs text-slate-500">
            {building.wilaya} · {building.gestImmoAgency}
          </p>
        </div>

        {/* 1. OFFICIAL NOTICE */}
        {notice && (
          <div className="space-y-6">
            <div className="text-center bg-slate-100 p-4 rounded-lg border border-slate-200">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500 block mb-1">
                {lang === 'ar' ? 'بلاغ رسمي' : 'COMMUNICATION OFFICIELLE'}
              </span>
              <h2 className="text-xl font-black text-slate-900 uppercase">{notice.title}</h2>
              <p className="text-xs text-slate-600 mt-1">
                {lang === 'ar' ? 'موجه إلى:' : "À l'attention de :"} <strong>{notice.targetAudience}</strong> ·{' '}
                {formatDateFr(notice.date, lang)}
              </p>
            </div>

            <div className="text-sm sm:text-base leading-relaxed text-slate-800 whitespace-pre-line px-2">
              {notice.message}
            </div>

            <div className="p-4 bg-slate-50 border-s-4 border-slate-900 text-xs text-slate-700 space-y-1 print-avoid-break">
              <p>
                <strong>{lang === 'ar' ? 'للاستفسار أو الطوارئ:' : 'Contacts du Bureau Syndic :'}</strong>
              </p>
              <p>
                Président : <strong>{building.syndicPresident}</strong>
                {building.syndicPhone ? (
                  <>
                    {' '}
                    — <span dir="ltr">{building.syndicPhone}</span>
                  </>
                ) : null}
              </p>
              {building.committee?.treasurer && (
                <p>
                  Trésorier : <strong>{building.committee.treasurer}</strong>
                  {building.committee.treasurerPhone ? ` — ${building.committee.treasurerPhone}` : ''}
                </p>
              )}
              {building.committee?.technicalLead && (
                <p>
                  Resp. Technique : <strong>{building.committee.technicalLead}</strong>
                  {building.committee.technicalLeadPhone ? ` — ${building.committee.technicalLeadPhone}` : ''}
                </p>
              )}
              {elevatorVendor && (
                <p>
                  {elevatorVendor.name} : <span dir="ltr">{elevatorVendor.phone}</span>
                  {elevatorVendor.secondaryPhone ? ` / ${elevatorVendor.secondaryPhone}` : ''}
                </p>
              )}
            </div>
          </div>
        )}

        {/* 2. FEES & UNPAID / PARTIAL STATEMENT */}
        {unpaidNotice && (
          <div className="space-y-4 text-xs">
            <div className="bg-slate-100 p-3 rounded-lg border border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="text-center sm:text-start">
                <h2 className="text-sm sm:text-base font-black text-slate-900 uppercase">
                  {feeScope === 'all_apartments'
                    ? lang === 'ar'
                      ? `كشف اشتراكات العمارة — ${formatMonthName(unpaidNotice.month, lang)}`
                      : `ÉTAT GÉNÉRAL DE RECOUVREMENT DES COTISATIONS — ${formatMonthName(unpaidNotice.month, lang)}`
                    : lang === 'ar'
                    ? `وضعية الاشتراكات المتبقية للتسوية — ${formatMonthName(unpaidNotice.month, lang)}`
                    : `ÉTAT DES COTISATIONS RESTANT À RÉGULARISER — ${formatMonthName(unpaidNotice.month, lang)}`}
                </h2>
                <p className="text-xs text-slate-600 mt-1">
                  {isAnnual ? 'Cotisation annuelle votée :' : 'Cotisation mensuelle votée :'}{' '}
                  <strong>{formatDZD(standardFee, lang)}</strong> · Encaissé :{' '}
                  <strong className="text-emerald-800">{formatDZD(totalPaidPeriod, lang)}</strong> · Reste à recouvrer :{' '}
                  <strong className="text-rose-800">{formatDZD(totalRemainingPeriod, lang)}</strong>
                </p>
              </div>
              <PaidOfficialStamp
                label="PAYÉ"
                subLabel={`${formatDZD(totalPaidPeriod, 'fr')} ENCAISSÉS`}
                size="md"
              />
            </div>

            <div className="border border-slate-300 rounded-lg overflow-hidden">
              <table className="w-full text-start text-[11px]">
                <thead className="bg-slate-100 border-b border-slate-300 font-bold">
                  <tr>
                    <th className="py-2 px-2.5">{lang === 'ar' ? 'الشقة' : 'Porte'}</th>
                    <th className="py-2 px-2.5">{lang === 'ar' ? 'الطابق' : 'Étage / Type'}</th>
                    {!hideNamesForHall && <th className="py-2 px-2.5">{t('residentCol')}</th>}
                    <th className="py-2 px-2.5">{lang === 'ar' ? 'الوضعية' : 'Statut'}</th>
                    {feeScope === 'all_apartments' && (
                      <th className="py-2 px-2.5">{lang === 'ar' ? 'الوصل' : 'N° Quittance'}</th>
                    )}
                    <th className="py-2 px-2.5 text-end">{lang === 'ar' ? 'المدفوع' : 'Versé'}</th>
                    <th className="py-2 px-2.5 text-end">{lang === 'ar' ? 'الباقي' : 'Reste Dû'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {displayedFeeRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-4 text-center text-emerald-700 font-bold">
                        Tous les logements occupés sont à jour sur cette période (0 DZD d'impayé).
                      </td>
                    </tr>
                  ) : (
                    displayedFeeRows.map(({ apt, paid, remaining, status, receipts }) => (
                      <tr key={apt.id}>
                        <td className="py-1.5 px-2.5 font-bold whitespace-nowrap">{apt.number}</td>
                        <td className="py-1.5 px-2.5 whitespace-nowrap">
                          {apt.floor === 0 ? 'RDC' : `Étage ${apt.floor}`} ·{' '}
                          <span className="font-mono">{apt.type}</span>
                        </td>
                        {!hideNamesForHall && <td className="py-1.5 px-2.5">{apt.resident.name}</td>}
                        <td className="py-1.5 px-2.5 font-semibold whitespace-nowrap">
                          {status === 'paid' ? (
                            <PaidOfficialStamp label="PAYÉ" size="pill" />
                          ) : status === 'partial' ? (
                            <PaidOfficialStamp label="PAYÉ · PARTIEL" variant="partial" size="pill" />
                          ) : status === 'vacant' ? (
                            <span className="text-slate-400">Vacant</span>
                          ) : (
                            <PaidOfficialStamp label="IMPAYÉ" variant="unpaid" size="pill" />
                          )}
                        </td>
                        {feeScope === 'all_apartments' && (
                          <td className="py-1.5 px-2.5 font-mono text-[10px]">{receipts || '—'}</td>
                        )}
                        <td className="py-1.5 px-2.5 text-end font-mono text-emerald-800 whitespace-nowrap">
                          {formatDZD(paid, lang)}
                        </td>
                        <td
                          className={`py-1.5 px-2.5 text-end font-mono font-bold whitespace-nowrap ${
                            remaining > 0 ? 'text-rose-800' : 'text-slate-500'
                          }`}
                        >
                          {formatDZD(remaining, lang)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                {displayedFeeRows.length > 0 && (
                  <tfoot className="bg-slate-100 border-t border-slate-300 font-bold">
                    <tr>
                      <td
                        colSpan={
                          2 + (!hideNamesForHall ? 1 : 0) + 1 + (feeScope === 'all_apartments' ? 1 : 0)
                        }
                        className="py-2 px-2.5 uppercase"
                      >
                        Total ({displayedFeeRows.length} logements listés)
                      </td>
                      <td className="py-2 px-2.5 text-end font-mono text-emerald-800">
                        {formatDZD(
                          displayedFeeRows.reduce((s, r) => s + r.paid, 0),
                          lang
                        )}
                      </td>
                      <td className="py-2 px-2.5 text-end font-mono text-rose-800">
                        {formatDZD(
                          displayedFeeRows.reduce((s, r) => s + r.remaining, 0),
                          lang
                        )}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>

            <p className="text-xs text-slate-700 text-center font-medium bg-slate-50 p-2.5 rounded border border-slate-200">
              Règlement auprès du Président ({building.syndicPresident} — <span dir="ltr">{building.syndicPhone}</span>)
              {building.committee?.treasurer
                ? ` ou du Trésorier (${building.committee.treasurer}${
                    building.committee.treasurerPhone ? ` — ${building.committee.treasurerPhone}` : ''
                  })`
                : ''}{' '}
              contre quittance officielle, ou déclaration de virement BaridiMob / CCP sur le portail.
            </p>
          </div>
        )}

        {/* 3. ASSEMBLY MINUTES & ATTENDANCE SHEET */}
        {minutes && (
          <div className="space-y-5 text-xs">
            <div className="text-center bg-slate-100 p-3.5 rounded-lg border border-slate-200">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                ASSEMBLÉE GÉNÉRALE {minutes.type.toUpperCase()}
              </span>
              <h2 className="text-lg font-black text-slate-900 mt-0.5">{minutes.title}</h2>
              <p className="text-xs text-slate-600 mt-1">
                <strong>{formatDateFr(minutes.date, lang)}</strong> · <strong dir="ltr">{minutes.time}</strong> —{' '}
                {minutes.location} · Quorum :{' '}
                <strong>
                  {minutes.presentApartmentIds.length}/{occupiedCount} logements ({quorumPct}%)
                </strong>
              </p>
            </div>

            <div className="print-avoid-break">
              <h3 className="font-bold uppercase tracking-wider text-slate-800 border-b border-slate-300 pb-1 mb-2">
                {lang === 'ar' ? 'أولاً: جدول الأعمال' : 'I. Ordre du Jour'}
              </h3>
              <ol className="list-decimal list-inside space-y-1 text-slate-800">
                {minutes.agenda.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ol>
            </div>

            <div className="print-avoid-break">
              <h3 className="font-bold uppercase tracking-wider text-slate-800 border-b border-slate-300 pb-1 mb-2">
                {lang === 'ar' ? 'ثانياً: القرارات المتخذة' : 'II. Résolutions et Décisions Adoptées'}
              </h3>
              <ul className="list-disc list-inside space-y-1.5 text-slate-800">
                {minutes.decisions.map((dec, idx) => (
                  <li key={idx}>{dec}</li>
                ))}
              </ul>
            </div>

            {minutes.notes && (
              <p className="italic text-slate-600 bg-slate-50 p-2.5 rounded border border-slate-200">
                {minutes.notes}
              </p>
            )}

            <div>
              <h3 className="font-bold uppercase tracking-wider text-slate-800 border-b border-slate-300 pb-1 mb-2">
                {lang === 'ar'
                  ? `ثالثاً: ورقة الحضور والإمضاء (${minutes.presentApartmentIds.length} شقة حاضرة)`
                  : `III. Feuille de Présence & Émargement (${minutes.presentApartmentIds.length} présents / ${apartments.length} logements)`}
              </h3>
              <div className="border border-slate-300 rounded-lg overflow-hidden">
                <table className="w-full text-start text-[11px]">
                  <thead className="bg-slate-100 border-b border-slate-300 font-bold">
                    <tr>
                      <th className="py-1.5 px-2">{lang === 'ar' ? 'الباب' : 'Porte'}</th>
                      <th className="py-1.5 px-2">{t('residentCol')}</th>
                      <th className="py-1.5 px-2 text-center">{lang === 'ar' ? 'حاضر' : 'Présent'}</th>
                      <th className="py-1.5 px-2">{lang === 'ar' ? 'الإمضاء' : 'Signature'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {apartments.map((apt) => {
                      const isPresent = minutes.presentApartmentIds.includes(apt.id);
                      return (
                        <tr key={apt.id}>
                          <td className="py-1 px-2 font-bold">{apt.number}</td>
                          <td className="py-1 px-2">{apt.resident.name}</td>
                          <td className="py-1 px-2 text-center font-bold">{isPresent ? '✓' : '—'}</td>
                          <td className="py-1 px-2 text-slate-400">__________________</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-6 pt-4 print-avoid-break">
              <div className="text-center border border-dashed border-slate-300 rounded-xl p-3 flex flex-col items-center justify-between gap-1">
                <span className="text-[10px] font-bold uppercase text-slate-500">
                  {lang === 'ar' ? 'رئيس الجلسة' : 'Président de Séance'}
                </span>
                <SyndicOfficialStamp building={building} signatoryName={minutes.presidentName} compact />
                <span className="font-bold text-slate-900">{minutes.presidentName}</span>
              </div>
              <div className="text-center border border-dashed border-slate-300 rounded-xl p-3 flex flex-col items-center justify-between gap-1">
                <span className="text-[10px] font-bold uppercase text-slate-500">
                  {lang === 'ar' ? 'أمين الجلسة' : 'Secrétaire de Séance'}
                </span>
                <PaidOfficialStamp label="PAYÉ & VALIDÉ" subLabel="PV CERTIFIÉ AG" size="md" />
                <span className="font-bold text-slate-900">{minutes.secretaryName}</span>
              </div>
            </div>
          </div>
        )}

        {/* 4. HOUSE RULES */}
        {houseRules && (
          <div className="space-y-4 text-xs">
            <div className="text-center bg-slate-100 p-3.5 rounded-lg border border-slate-200">
              <h2 className="text-lg font-black text-slate-900 uppercase">{t('houseRulesHeader')}</h2>
              <p className="text-xs text-slate-600 mt-0.5">{t('houseRulesSub')}</p>
            </div>

            {houseRules.map((section) => (
              <div key={section.id} className="space-y-1.5 print-avoid-break">
                <h3 className="font-bold text-sm text-slate-900 border-b border-slate-300 pb-0.5">
                  {section.title}
                </h3>
                <ul className="list-disc list-inside space-y-1 text-slate-800 leading-relaxed">
                  {section.items.filter(Boolean).map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}

        {!minutes && (
          <div className="pt-5 border-t border-slate-200 flex flex-wrap justify-between items-end gap-4 text-xs print-avoid-break">
            <div className="space-y-2">
              <PaidOfficialStamp
                label="PAYÉ & CERTIFIÉ"
                subLabel={`ÉDITION OFFICIELLE · ${building.buildingNumber}`}
                size="md"
              />
              <p className="text-slate-500">
                {t('madeAt')} {building.wilaya}, {t('onDate')} {formatDateFr(new Date().toISOString(), lang)}
              </p>
              <p className="text-[10px] text-slate-400">{t('displayedInHall')}</p>
            </div>

            <div className="text-center border border-dashed border-slate-300 rounded-xl p-3 w-56 flex flex-col items-center justify-between gap-1">
              <span className="text-[10px] font-bold uppercase text-slate-500">{t('syndicStamp')}</span>
              <SyndicOfficialStamp building={building} compact />
              <span className="text-xs font-bold text-slate-900">{building.syndicPresident}</span>
            </div>
          </div>
        )}
      </div>
    </PrintModalShell>
  );
};
