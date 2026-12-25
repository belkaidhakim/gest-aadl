import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  KeyRound,
  Phone,
  Siren,
  Lock,
  MessageSquare,
  MessageCircle,
  ShieldCheck,
  Building2,
} from 'lucide-react';
import { Incident } from '../../types';
import { buildWhatsAppUrl } from '../../utils/helpers';
import { cleanSyncPhone } from '../../utils/committeeSync';
import { useI18n } from '../../i18n';
import { useAppStore } from '../../stores/AppStore';
import { useToast } from '../../components/ui/ToastProvider';
import { ReportIncidentModal } from './ReportIncidentModal';
import { IncidentChatDrawer } from '../../components/IncidentChatDrawer';
import residenceHeroImg from '../../assets/images/cite_aadl_2000_bouira.jpg';

export const ResidentLandingGate: React.FC = () => {
  const { lang, t } = useI18n();
  const { data, fetchMyApartmentByPin, reportResidentIncident, hasIncidentChatAccess } = useAppStore();
  const toast = useToast();

  const [apartmentId, setApartmentId] = useState<string>(data.apartments[0]?.id || '');
  const [pin, setPin] = useState<string>('');
  const [unlocking, setUnlocking] = useState<boolean>(false);
  const [isReportModalOpen, setIsReportModalOpen] = useState<boolean>(false);
  const [chatIncident, setChatIncident] = useState<Incident | null>(null);

  useEffect(() => {
    if (data.apartments.length > 0 && !data.apartments.some((a) => a.id === apartmentId)) {
      setApartmentId(data.apartments[0].id);
    }
  }, [data.apartments, apartmentId]);

  const syndicPhoneClean = cleanSyncPhone(data.building.syndicPhone);
  const syndicWaUrl = buildWhatsAppUrl(
    syndicPhoneClean,
    lang === 'ar'
      ? `السلام عليكم، بخصوص ${data.building.buildingNumber} (${data.building.residenceName})`
      : `Bonjour, concernant le ${data.building.buildingNumber} (${data.building.residenceName}) :`
  );

  const myActiveReportedIncidents = data.incidents.filter(
    (inc) => inc.status !== 'resolu' && hasIncidentChatAccess(inc.id)
  );

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apartmentId || pin.trim().length < 4 || unlocking) return;
    setUnlocking(true);
    try {
      const res = await fetchMyApartmentByPin(apartmentId, pin.trim());
      if (res) {
        toast.success(
          lang === 'ar'
            ? `مرحباً بك (${res.apartment.number}) — تم فتح الواجهة الكاملة`
            : `Bienvenue (${res.apartment.number}) — Interface complète déverrouillée`
        );
      }
    } finally {
      setUnlocking(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 py-2">
      {/* Panoramic Building Welcome Banner — Cité AADL 2000 Logements Bouira */}
      <div className="relative overflow-hidden rounded-3xl bg-slate-900 border border-slate-800 text-white shadow-lg min-h-[230px] sm:min-h-[280px] flex flex-col justify-end">
        <div className="absolute inset-0 z-0">
          <img
            src={residenceHeroImg}
            alt="Cité AADL 2000 Logements Bouira"
            className="w-full h-full object-cover object-center opacity-90"
            referrerPolicy="no-referrer"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/95 via-slate-950/45 to-slate-900/10" />
        </div>

        <div className="relative z-10 p-6 sm:p-8 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-2 drop-shadow-xs">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-950/65 backdrop-blur-md border border-white/20 text-emerald-300 text-xs font-bold">
              <Building2 className="w-3.5 h-3.5" />
              {lang === 'ar' ? 'منصة Gest-E36 — البويرة' : 'Plateforme Gest-E36 · Bouira'}
            </span>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
              {data.building.buildingNumber} — {data.building.residenceName}
            </h1>
            <p className="text-xs sm:text-sm text-slate-200 font-medium">
              {data.building.wilaya} · {data.building.ilot}
            </p>
          </div>

          <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-slate-950/70 backdrop-blur-md border border-white/20 text-xs text-emerald-200 shrink-0 self-start sm:self-end">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>
              {lang === 'ar'
                ? 'أدخل الرمز السري لشقتك لعرض كامل الواجهة'
                : "Saisissez votre code PIN pour afficher toute l'interface"}
            </span>
          </div>
        </div>
      </div>

      {/* Strictly the 4 Requested Sections: 1. Mon Logement (PIN) | 2. Signaler une panne | 3. Contacter le Comité | 4. Urgences */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* 1. MON LOGEMENT (CODE PIN -> UNLOCKS FULL INTERFACE) */}
        <div className="bg-white dark:bg-slate-900 border-2 border-emerald-500/70 dark:border-emerald-600/60 rounded-2xl p-6 shadow-sm flex flex-col justify-between space-y-5">
          <div className="space-y-2">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <KeyRound className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  {lang === 'ar' ? 'شقتي (دخول المنخرط)' : 'Mon Logement (Accès Adhérent)'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {lang === 'ar'
                    ? 'أدخل رقم الشقة والرمز السري لعرض كامل المنصة'
                    : "Entrez votre code PIN à 4 chiffres pour ouvrir toute l'application"}
                </p>
              </div>
            </div>
          </div>

          <form onSubmit={handleUnlock} className="space-y-3.5 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {lang === 'ar' ? 'الشقة' : 'Porte / Logement'}
                </label>
                <select
                  value={apartmentId}
                  onChange={(e) => setApartmentId(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-bold"
                >
                  {data.apartments.map((apt) => (
                    <option key={apt.id} value={apt.id}>
                      {apt.number} ({apt.floor === 0 ? 'RDC' : `${t('floor')} ${apt.floor}`})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {lang === 'ar' ? 'الرمز السري (PIN)' : 'Code PIN (4 chiffres)'}
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  required
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="••••"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-mono text-center text-base tracking-[0.5em]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={unlocking || pin.length < 4}
              className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer"
            >
              <Lock className="w-4 h-4" />
              <span>
                {unlocking
                  ? lang === 'ar'
                    ? 'جاري التحقق...'
                    : 'Vérification...'
                  : lang === 'ar'
                  ? 'دخول وعرض الواجهة الكاملة'
                  : "Valider mon code & afficher l'interface"}
              </span>
            </button>
          </form>
        </div>

        {/* 2. SIGNALER UNE PANNE */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm flex flex-col justify-between space-y-5">
          <div className="space-y-2">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-amber-50 dark:bg-amber-950/70 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  {lang === 'ar' ? 'الإبلاغ عن عطل' : 'Signaler une panne'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {lang === 'ar'
                    ? 'مصعد، مياه، كهرباء أو أجزاء مشتركة مع محادثة سرية مع السانديك'
                    : 'Ascenseur, eau, éclairage, interphone ou parties communes'}
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => setIsReportModalOpen(true)}
              className="w-full py-3.5 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer"
            >
              <AlertTriangle className="w-4 h-4" />
              <span>{lang === 'ar' ? 'الإبلاغ عن عطل الآن' : 'Signaler une panne'}</span>
            </button>

            {myActiveReportedIncidents.length > 0 && (
              <div className="pt-1 space-y-1.5">
                {myActiveReportedIncidents.slice(0, 2).map((inc) => (
                  <button
                    key={inc.id}
                    type="button"
                    onClick={() => setChatIncident(inc)}
                    className="w-full py-2 px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className="truncate">{inc.title}</span>
                    <span className="inline-flex items-center gap-1 shrink-0 font-bold">
                      <MessageSquare className="w-3.5 h-3.5" />
                      {lang === 'ar' ? 'محادثتي السرية' : 'Discussion Comité'}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* 3. CONTACTER LE COMITÉ */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm flex flex-col justify-between space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-sky-50 dark:bg-sky-950/70 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
              <Phone className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                {lang === 'ar' ? 'الاتصال باللجنة' : 'Contacter le Comité'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {lang === 'ar' ? 'رئيس اللجنة' : 'Président du Comité'}
                {syndicPhoneClean ? ` · ${syndicPhoneClean}` : ''}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <a
              href={syndicPhoneClean ? `tel:${syndicPhoneClean}` : '#'}
              className="py-3 px-4 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors"
            >
              <Phone className="w-4 h-4 text-emerald-400" />
              <span>{lang === 'ar' ? 'اتصال هاتفي' : 'Appeler le Comité'}</span>
            </a>

            {syndicWaUrl && (
              <a
                href={syndicWaUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="py-3 px-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors"
              >
                <MessageCircle className="w-4 h-4" />
                <span>WhatsApp</span>
              </a>
            )}
          </div>
        </div>

        {/* 4. URGENCES */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm flex flex-col justify-between space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-rose-50 dark:bg-rose-950/70 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
              <Siren className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                {lang === 'ar' ? 'الطوارئ (24س/7أ)' : 'Urgences (24h/7j)'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {lang === 'ar' ? 'اتصال مباشر بمصالح النجدة والطوارئ' : 'Numéros d’appel direct de secours'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-center">
            <a
              href="tel:14"
              className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900/60 hover:bg-rose-100 transition-colors"
            >
              <span className="block text-sm font-black font-mono text-rose-700 dark:text-rose-300" dir="ltr">
                14 / 1021
              </span>
              <span className="text-[11px] text-rose-700 dark:text-rose-400 font-semibold">
                {t('civilProtection')}
              </span>
            </a>

            <a
              href="tel:3303"
              className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900/60 hover:bg-amber-100 transition-colors"
            >
              <span className="block text-sm font-black font-mono text-amber-700 dark:text-amber-300" dir="ltr">
                3303
              </span>
              <span className="text-[11px] text-amber-700 dark:text-amber-400 font-semibold">
                Sonelgaz
              </span>
            </a>

            <a
              href="tel:17"
              className="p-2.5 rounded-xl bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-900/60 hover:bg-sky-100 transition-colors"
            >
              <span className="block text-sm font-black font-mono text-sky-700 dark:text-sky-300" dir="ltr">
                17 / 1548
              </span>
              <span className="text-[11px] text-sky-700 dark:text-sky-400 font-semibold">
                {t('policeSecurity')}
              </span>
            </a>

            <a
              href="tel:1594"
              className="p-2.5 rounded-xl bg-cyan-50 dark:bg-cyan-950/50 border border-cyan-200 dark:border-cyan-900/60 hover:bg-cyan-100 transition-colors"
            >
              <span className="block text-sm font-black font-mono text-cyan-700 dark:text-cyan-300" dir="ltr">
                1594
              </span>
              <span className="text-[11px] text-cyan-700 dark:text-cyan-400 font-semibold">
                {lang === 'ar' ? 'المياه (SEAAL)' : 'Eau (SEAAL)'}
              </span>
            </a>
          </div>
        </div>
      </div>

      <div className="text-center pt-1">
        <a
          href="/privacy"
          target="_blank"
          rel="noopener noreferrer"
          className="text-[11px] font-medium text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 hover:underline"
        >
          {lang === 'ar'
            ? 'سياسة الخصوصية وحماية المعطيات الشخصية — Gest-E36'
            : 'Politique de confidentialité & protection des données — Gest-E36'}
        </a>
      </div>

      {isReportModalOpen && (
        <ReportIncidentModal
          apartments={data.apartments}
          totalFloors={data.building.totalFloors}
          syndicPhone={data.building.syndicPhone}
          onClose={() => setIsReportModalOpen(false)}
          onSubmit={reportResidentIncident}
          onIncidentCreated={(inc) => setChatIncident(inc)}
        />
      )}

      <IncidentChatDrawer
        incident={chatIncident}
        apartments={data.apartments}
        syndicPresident={data.building.syndicPresident}
        syndicPhone={data.building.syndicPhone}
        onClose={() => setChatIncident(null)}
      />
    </div>
  );
};
