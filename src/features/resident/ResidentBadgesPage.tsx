import React, { useEffect, useState } from 'react';
import {
  Nfc,
  Send,
  Clock,
  CheckCircle2,
  PackageCheck,
  XCircle,
  Trash2,
  MessageCircle,
  ShieldCheck,
  RefreshCw,
  KeyRound,
  Info,
} from 'lucide-react';
import { BadgeRequest, BadgeRequestReason, BadgeRequestScope } from '../../types';
import { buildWhatsAppUrl, formatDateFr } from '../../utils/helpers';
import { cleanSyncPhone } from '../../utils/committeeSync';
import { useI18n } from '../../i18n';
import { useAppStore } from '../../stores/AppStore';
import { useConfirm } from '../../components/ui/ConfirmDialog';

const REASON_LABELS: Record<BadgeRequestReason, { fr: string; ar: string }> = {
  nouvelle: { fr: 'Nouvelle demande', ar: 'طلب شريحة جديدة' },
  supplementaire: { fr: 'Puce supplémentaire', ar: 'شريحة إضافية' },
  perdue: { fr: 'Puce perdue (remplacement)', ar: 'شريحة ضائعة (استبدال)' },
  defectueuse: { fr: 'Puce défectueuse', ar: 'شريحة معطلة' },
};

const SCOPE_LABELS: Record<BadgeRequestScope, { fr: string; ar: string }> = {
  entree_ascenseur: { fr: 'Entrée + Ascenseur', ar: 'المدخل + المصعد' },
  entree: { fr: "Porte d'entrée uniquement", ar: 'باب المدخل فقط' },
  ascenseur: { fr: 'Ascenseur uniquement', ar: 'المصعد فقط' },
};

export const ResidentBadgesPage: React.FC = () => {
  const { lang } = useI18n();
  const {
    data,
    residentSession,
    fetchMyApartmentByPin,
    submitBadgeRequest,
    deleteBadgeRequest,
  } = useAppStore();
  const { confirm } = useConfirm();

  const [badgeType, setBadgeType] = useState<BadgeRequestScope>('entree_ascenseur');
  const [reason, setReason] = useState<BadgeRequestReason>('supplementaire');
  const [quantity, setQuantity] = useState<number>(1);
  const [phone, setPhone] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [refreshing, setRefreshing] = useState<boolean>(false);

  const requests: BadgeRequest[] = residentSession?.summary.badgeRequests || [];
  const apt = residentSession?.summary.apartment;
  const currentBadgesCount = apt?.badgesCount ?? 2;

  const syndicPhoneClean = cleanSyncPhone(data.building.syndicPhone);

  const handleRefresh = async () => {
    if (!residentSession || refreshing) return;
    setRefreshing(true);
    try {
      await fetchMyApartmentByPin(residentSession.apartmentId, residentSession.pin);
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (residentSession?.apartmentId && residentSession?.pin) {
      fetchMyApartmentByPin(residentSession.apartmentId, residentSession.pin);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!residentSession || submitting) return;
    setSubmitting(true);
    try {
      const created = await submitBadgeRequest({
        apartmentId: residentSession.apartmentId,
        pin: residentSession.pin,
        badgeType,
        reason,
        quantity,
        phone: phone.trim() || undefined,
        notes: notes.trim() || undefined,
      });
      if (created) {
        setNotes('');
        setQuantity(1);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async (req: BadgeRequest) => {
    if (!residentSession) return;
    const ok = await confirm({
      title: lang === 'ar' ? 'إلغاء طلب الشريحة؟' : 'Annuler la demande de puce ?',
      message:
        lang === 'ar'
          ? `هل تريد إلغاء الطلب رقم ${req.requestNumber}؟`
          : `Voulez-vous annuler la demande ${req.requestNumber} ?`,
      confirmLabel: lang === 'ar' ? 'إلغاء الطلب' : 'Annuler la demande',
      danger: true,
    });
    if (!ok) return;
    await deleteBadgeRequest(req.id, {
      apartmentId: residentSession.apartmentId,
      pin: residentSession.pin,
    });
  };

  const getStatusBadge = (status: BadgeRequest['status']) => {
    switch (status) {
      case 'pending':
        return {
          cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-800',
          icon: <Clock className="w-3.5 h-3.5" />,
          label: lang === 'ar' ? 'قيد الانتظار' : 'En attente',
          step: 1,
        };
      case 'approved':
        return {
          cls: 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300 border-sky-200 dark:border-sky-800',
          icon: <CheckCircle2 className="w-3.5 h-3.5" />,
          label: lang === 'ar' ? 'مقبول / قيد التحضير' : 'Validée',
          step: 2,
        };
      case 'ready':
        return {
          cls: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800',
          icon: <PackageCheck className="w-3.5 h-3.5" />,
          label: lang === 'ar' ? 'جاهزة للاستلام' : 'Prête à récupérer',
          step: 3,
        };
      case 'delivered':
        return {
          cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
          icon: <CheckCircle2 className="w-3.5 h-3.5" />,
          label: lang === 'ar' ? 'تم التسليم' : 'Remise',
          step: 4,
        };
      default:
        return {
          cls: 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border-rose-200 dark:border-rose-800',
          icon: <XCircle className="w-3.5 h-3.5" />,
          label: lang === 'ar' ? 'مرفوض' : 'Refusée',
          step: 0,
        };
    }
  };

  const pendingCount = requests.filter((r) => r.status === 'pending').length;
  const readyCount = requests.filter((r) => r.status === 'ready').length;
  const deliveredCount = requests.filter((r) => r.status === 'delivered').length;

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Nfc className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
                {lang === 'ar' ? 'طلب شريحة / بطاقة الدخول' : 'Demande de puce & badge d’accès'}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {apt
                  ? lang === 'ar'
                    ? `${apt.number} — ${apt.residentName} · يمكنك طلب شريحة دخول جديدة أو استبدال شريحة ضائعة.`
                    : `${apt.number} — ${apt.residentName} · Demandez une puce neuve, supplémentaire ou un remplacement.`
                  : ''}
              </p>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={handleRefresh}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer self-start sm:self-center"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          <span>{lang === 'ar' ? 'تحديث الحالة' : 'Actualiser'}</span>
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs">
          <span className="text-[11px] font-bold uppercase text-slate-400 block">
            {lang === 'ar' ? 'الشرائح الحالية' : 'Puces détenues'}
          </span>
          <div className="text-2xl font-black font-mono text-slate-900 dark:text-white mt-1 flex items-center gap-1.5">
            <KeyRound className="w-4 h-4 text-emerald-600" />
            <span>{currentBadgesCount}</span>
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-amber-900/50 rounded-2xl p-4 shadow-xs">
          <span className="text-[11px] font-bold uppercase text-amber-600 dark:text-amber-400 block">
            {lang === 'ar' ? 'قيد الانتظار' : 'En attente'}
          </span>
          <div className="text-2xl font-black font-mono text-amber-700 dark:text-amber-300 mt-1">
            {pendingCount}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-indigo-200/80 dark:border-indigo-900/50 rounded-2xl p-4 shadow-xs">
          <span className="text-[11px] font-bold uppercase text-indigo-600 dark:text-indigo-400 block">
            {lang === 'ar' ? 'جاهزة للاستلام' : 'Prêtes'}
          </span>
          <div className="text-2xl font-black font-mono text-indigo-700 dark:text-indigo-300 mt-1">
            {readyCount}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-emerald-200/80 dark:border-emerald-900/50 rounded-2xl p-4 shadow-xs">
          <span className="text-[11px] font-bold uppercase text-emerald-600 dark:text-emerald-400 block">
            {lang === 'ar' ? 'تم التسليم' : 'Remises'}
          </span>
          <div className="text-2xl font-black font-mono text-emerald-700 dark:text-emerald-300 mt-1">
            {deliveredCount}
          </div>
        </div>
      </div>

      {/* Main Grid: Form + History */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* New Chip Request Form */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4 text-xs self-start"
        >
          <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Nfc className="w-4 h-4 text-emerald-600" />
              <span>{lang === 'ar' ? 'تقديم طلب شريحة جديد' : 'Nouvelle demande de puce'}</span>
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {lang === 'ar'
                ? 'سيتم إرسال طلبك مباشرة إلى مكتب السانديك.'
                : 'Votre demande est transmise immédiatement au Bureau du Syndic.'}
            </p>
          </div>

          <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-800/60 flex items-center gap-2 text-emerald-800 dark:text-emerald-300">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>
              {lang === 'ar' ? 'طلب موثق خاص بالشقة ' : 'Demande privée rattachée à '}
              <strong>{apt?.number}</strong>
            </span>
          </div>

          <div>
            <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1.5">
              {lang === 'ar' ? 'نوع الشريحة' : 'Type de puce / accès'}
            </label>
            <select
              value={badgeType}
              onChange={(e) => setBadgeType(e.target.value as BadgeRequestScope)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-semibold"
            >
              {(Object.keys(SCOPE_LABELS) as BadgeRequestScope[]).map((k) => (
                <option key={k} value={k}>
                  {SCOPE_LABELS[k][lang]}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                {lang === 'ar' ? 'سبب الطلب' : 'Motif de la demande'}
              </label>
              <select
                value={reason}
                onChange={(e) => setReason(e.target.value as BadgeRequestReason)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-semibold"
              >
                {(Object.keys(REASON_LABELS) as BadgeRequestReason[]).map((k) => (
                  <option key={k} value={k}>
                    {REASON_LABELS[k][lang]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                {lang === 'ar' ? 'العدد' : 'Quantité'}
              </label>
              <input
                type="number"
                min={1}
                max={5}
                value={quantity}
                onChange={(e) => setQuantity(Math.max(1, Math.min(5, Number(e.target.value) || 1)))}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-mono font-bold text-center"
              />
            </div>
          </div>

          <div>
            <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1.5">
              {lang === 'ar' ? 'رقم الهاتف للتواصل (اختياري)' : 'Téléphone de contact (optionnel)'}
            </label>
            <input
              type="tel"
              dir="ltr"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="05XX XX XX XX / 06XX..."
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-mono"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1.5">
              {lang === 'ar' ? 'ملاحظات إضافية (اختياري)' : 'Précisions / motif (optionnel)'}
            </label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={
                lang === 'ar'
                  ? 'مثال: الشريحة القديمة لا تفتح باب المدخل أو ضاعت...'
                  : 'Ex: Puce perdue, besoin d’une puce supplémentaire pour un membre de la famille...'
              }
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white resize-none"
            />
          </div>

          <button
            type="submit"
            disabled={submitting || !residentSession}
            className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold flex items-center justify-center gap-2 shadow-xs cursor-pointer"
          >
            <Send className="w-4 h-4" />
            <span>
              {submitting
                ? lang === 'ar'
                  ? 'جاري الإرسال...'
                  : 'Envoi en cours...'
                : lang === 'ar'
                ? 'إرسال طلب الشريحة'
                : 'Envoyer ma demande de puce'}
            </span>
          </button>

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 flex items-start gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-sky-500" />
            <span>
              {lang === 'ar'
                ? 'يمكنك متابعة حالة طلبك هنا، وسيتم إعلامك فور جاهزية الشريحة للاستلام من السانديك.'
                : 'Suivez l’avancement ci-contre. En cas de perte, pensez à signaler afin de désactiver l’ancienne puce.'}
            </span>
          </div>
        </form>

        {/* Personal Requests History */}
        <div className="lg:col-span-3 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white uppercase tracking-wider">
              {lang === 'ar'
                ? `طلباتي المسجلة (${requests.length})`
                : `Mes demandes de puces (${requests.length})`}
            </h2>
          </div>

          {requests.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-2">
              <Nfc className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
              <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
                {lang === 'ar' ? 'لا توجد أي طلبات شريحة بعد' : 'Aucune demande de puce enregistrée'}
              </p>
              <p className="text-xs text-slate-400">
                {lang === 'ar'
                  ? 'استعمل النموذج المقابل لتقديم أول طلب شريحة لشقتك.'
                  : 'Utilisez le formulaire ci-contre pour soumettre une demande auprès du Syndic.'}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {requests.map((req) => {
                const st = getStatusBadge(req.status);
                const waFollowUrl = buildWhatsAppUrl(
                  syndicPhoneClean,
                  lang === 'ar'
                    ? `السلام عليكم، بخصوص طلب الشريحة رقم ${req.requestNumber} (${req.apartmentNumber} — ${REASON_LABELS[req.reason].ar} ×${req.quantity}).`
                    : `Bonjour, concernant ma demande de puce ${req.requestNumber} (${req.apartmentNumber} — ${REASON_LABELS[req.reason].fr} x${req.quantity}).`
                );

                return (
                  <div
                    key={req.id}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3 text-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-extrabold text-emerald-700 dark:text-emerald-400">
                            {req.requestNumber}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${st.cls}`}
                          >
                            {st.icon}
                            <span>{st.label}</span>
                          </span>
                        </div>
                        <div className="font-bold text-sm text-slate-900 dark:text-white">
                          {SCOPE_LABELS[req.badgeType]?.[lang] || req.badgeType} · ×{req.quantity}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {REASON_LABELS[req.reason]?.[lang] || req.reason} ·{' '}
                          {formatDateFr(req.submittedAt, lang)}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {waFollowUrl && (
                          <a
                            href={waFollowUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-semibold"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>WhatsApp</span>
                          </a>
                        )}
                        {req.status === 'pending' && (
                          <button
                            type="button"
                            onClick={() => handleCancel(req)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-rose-200 dark:border-rose-800 font-semibold cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>{lang === 'ar' ? 'إلغاء' : 'Annuler'}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Visual Progress Stepper */}
                    {req.status !== 'rejected' && (
                      <div className="grid grid-cols-4 gap-1.5 text-[10px] font-semibold">
                        {[
                          { idx: 1, label: lang === 'ar' ? 'مرسل' : 'Envoyée' },
                          { idx: 2, label: lang === 'ar' ? 'مقبول' : 'Validée' },
                          { idx: 3, label: lang === 'ar' ? 'جاهزة' : 'Prête' },
                          { idx: 4, label: lang === 'ar' ? 'مسلمة' : 'Remise' },
                        ].map((s) => (
                          <div key={s.idx} className="space-y-1">
                            <div
                              className={`h-1.5 rounded-full ${
                                st.step >= s.idx ? 'bg-emerald-500' : 'bg-slate-200 dark:bg-slate-700'
                              }`}
                            />
                            <span
                              className={
                                st.step >= s.idx
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-slate-400'
                              }
                            >
                              {s.label}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {req.notes && (
                      <p className="text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/50 rounded-xl p-2.5 italic">
                        « {req.notes} »
                      </p>
                    )}

                    {(req.adminNotes || req.assignedCode) && (
                      <div className="p-3 rounded-xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 space-y-1">
                        <div className="text-[11px] font-bold text-sky-800 dark:text-sky-300">
                          {lang === 'ar' ? 'رد مكتب السانديك :' : 'Réponse du Bureau Syndic :'}
                        </div>
                        {req.assignedCode && (
                          <div className="font-mono font-bold text-slate-900 dark:text-white">
                            {lang === 'ar' ? 'رقم/رمز الشريحة : ' : 'Code / N° Puce : '}
                            {req.assignedCode}
                          </div>
                        )}
                        {req.adminNotes && (
                          <div className="text-slate-700 dark:text-slate-200">{req.adminNotes}</div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
