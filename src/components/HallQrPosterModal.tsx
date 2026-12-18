import React from 'react';
import { QrCode, Printer, Copy, X, Smartphone, MessageSquare, CreditCard, ShieldCheck } from 'lucide-react';
import { BuildingInfo } from '../types';
import { useI18n } from '../i18n';
import { useToast } from './ui/ToastProvider';
import { PrintModalShell, triggerPrintWithTitle } from './ui/PrintModalShell';
import { PaidOfficialStamp, SyndicOfficialStamp } from './ui/OfficialStamps';

interface HallQrPosterModalProps {
  building: BuildingInfo;
  onClose: () => void;
}

export const HallQrPosterModal: React.FC<HallQrPosterModalProps> = ({ building, onClose }) => {
  const { lang, t } = useI18n();
  const toast = useToast();

  const portalUrl =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : 'https://gest-aadl.vercel.app';
  const qrImageUrl = `https://api.qrserver.com/v1/create-qr-code/?size=320x320&margin=10&data=${encodeURIComponent(
    portalUrl
  )}`;

  const handleCopyUrl = () => {
    navigator.clipboard.writeText(portalUrl);
    toast.success(lang === 'ar' ? 'تم نسخ رابط المنصة' : 'Lien du portail copié');
  };

  const handlePrint = () => {
    triggerPrintWithTitle(`Affiche_QR_Hall_${building.buildingNumber}`);
  };

  return (
    <PrintModalShell open={true} onClose={onClose} maxWidthClass="max-w-2xl">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800 no-print">
        <div className="flex items-center gap-2">
          <QrCode className="w-5 h-5 text-emerald-600" />
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            {lang === 'ar' ? 'ملصق رمز QR لبهو العمارة (A4)' : 'Affiche Hall A4 — QR Code Portail Résidents'}
          </h3>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopyUrl}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded-lg cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'نسخ الرابط' : 'Copier le lien'}</span>
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-xs cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>{t('printA4')} / PDF</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Printable A4 Poster */}
      <div className="p-7 sm:p-8 bg-white text-slate-900 border-2 border-slate-900 rounded-2xl print-card space-y-5 text-center font-sans">
        <div className="space-y-1 border-b-2 border-emerald-600 pb-4">
          <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">
            COMITÉ SYNDICAL DES COPROPRIÉTAIRES · مكتب نقابة الملاك
          </p>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-slate-900">
            {building.buildingNumber} — {building.residenceName}
          </h1>
          <p className="text-xs text-slate-600 font-semibold">
            {building.wilaya} · {building.ilot}
          </p>
        </div>

        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3.5 space-y-1">
          <h2 className="text-base sm:text-lg font-extrabold text-emerald-950">
            📱 PORTAIL NUMÉRIQUE GEST-E36 — RÉSIDENTS
          </h2>
          <p className="text-sm font-bold text-emerald-800" dir="rtl">
            البوابة الرقمية لسكان العمارة — امسح رمز QR بهاتفك
          </p>
        </div>

        {/* QR Code Centerpiece */}
        <div className="flex flex-col items-center justify-center space-y-3 py-1">
          <div className="p-3.5 bg-white border-4 border-slate-900 rounded-3xl shadow-sm inline-block">
            <img
              src={qrImageUrl}
              alt="QR Code Portail Gest-E36"
              className="w-48 h-48 sm:w-56 sm:h-56 object-contain"
            />
          </div>
          <div className="px-4 py-1.5 rounded-full bg-slate-100 border border-slate-300 font-mono font-bold text-sm text-slate-900">
            {portalUrl}
          </div>
        </div>

        {/* 4 Features Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-start text-xs">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-start gap-2.5">
            <MessageSquare className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <strong className="block text-slate-900">Signalement Pannes & Canal Privé</strong>
              <span className="text-slate-600">
                Signalez une panne avec photo et échangez sur un canal confidentiel réservé au demandeur et au Syndic.
              </span>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-start gap-2.5">
            <CreditCard className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <strong className="block text-slate-900">Paiement BaridiMob / CCP</strong>
              <span className="text-slate-600">
                Transmettez votre reçu de virement depuis votre téléphone et recevez votre quittance officielle.
              </span>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-start gap-2.5">
            <ShieldCheck className="w-5 h-5 text-sky-600 shrink-0 mt-0.5" />
            <div>
              <strong className="block text-slate-900">Espace « Mon Logement » (Code PIN)</strong>
              <span className="text-slate-600">
                Consultez vos cotisations, imprimez vos reçus et votez aux consultations AG en toute confidentialité.
              </span>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-start gap-2.5">
            <Smartphone className="w-5 h-5 text-purple-600 shrink-0 mt-0.5" />
            <div>
              <strong className="block text-slate-900">Installation sur téléphone (PWA)</strong>
              <span className="text-slate-600">
                Ouvrez le lien puis cliquez sur « Installer l’application » pour un accès direct en 1 clic.
              </span>
            </div>
          </div>
        </div>

        {/* Synchronized Committee Contacts */}
        <div className="pt-3.5 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-slate-700">
          <div className="p-2 rounded-lg bg-slate-50 border border-slate-200">
            <span className="text-[10px] font-bold uppercase text-emerald-700 block">Président</span>
            <strong className="block text-slate-900 truncate">{building.syndicPresident}</strong>
            {building.syndicPhone && (
              <span className="font-mono" dir="ltr">
                📞 {building.syndicPhone}
              </span>
            )}
          </div>
          <div className="p-2 rounded-lg bg-slate-50 border border-slate-200">
            <span className="text-[10px] font-bold uppercase text-slate-500 block">Trésorier</span>
            <strong className="block text-slate-900 truncate">{building.committee?.treasurer || '—'}</strong>
            {building.committee?.treasurerPhone && (
              <span className="font-mono" dir="ltr">
                📞 {building.committee.treasurerPhone}
              </span>
            )}
          </div>
          <div className="p-2 rounded-lg bg-slate-50 border border-slate-200">
            <span className="text-[10px] font-bold uppercase text-slate-500 block">Resp. Technique</span>
            <strong className="block text-slate-900 truncate">{building.committee?.technicalLead || '—'}</strong>
            {building.committee?.technicalLeadPhone && (
              <span className="font-mono" dir="ltr">
                📞 {building.committee.technicalLeadPhone}
              </span>
            )}
          </div>
        </div>

        {/* Official Stamp & Certification Footer */}
        <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <PaidOfficialStamp label="PAYÉ & CERTIFIÉ" subLabel="PORTAIL OFFICIEL SYNDIC" size="md" />
          <div className="flex items-center gap-2">
            <SyndicOfficialStamp building={building} compact />
          </div>
        </div>
      </div>
    </PrintModalShell>
  );
};
