import React, { useMemo, useState } from 'react';
import {
  Nfc,
  CheckCircle2,
  Clock,
  PackageCheck,
  XCircle,
  Trash2,
  MessageCircle,
  Search,
  Phone,
  Plus,
  X,
} from 'lucide-react';
import {
  BadgeRequest,
  BadgeRequestReason,
  BadgeRequestScope,
  BadgeRequestStatus,
} from '../../types';
import { buildWhatsAppUrl, formatDateFr } from '../../utils/helpers';
import { useI18n } from '../../i18n';
import { useAppStore } from '../../stores/AppStore';
import { useConfirm } from '../../components/ui/ConfirmDialog';

const REASON_LABELS: Record<BadgeRequestReason, { fr: string; ar: string }> = {
  nouvelle: { fr: 'Nouvelle demande', ar: 'طلب جديد' },
  supplementaire: { fr: 'Supplémentaire', ar: 'إضافية' },
  perdue: { fr: 'Perdue (remplacement)', ar: 'ضائعة (استبدال)' },
  defectueuse: { fr: 'Défectueuse', ar: 'معطلة' },
};

const SCOPE_LABELS: Record<BadgeRequestScope, { fr: string; ar: string }> = {
  entree_ascenseur: { fr: 'Entrée + Ascenseur', ar: 'المدخل + المصعد' },
  entree: { fr: "Porte d'entrée", ar: 'باب المدخل' },
  ascenseur: { fr: 'Ascenseur', ar: 'المصعد' },
};

export const BureauBadgesPage: React.FC = () => {
  const { lang } = useI18n();
  const { data, submitBadgeRequest, updateBadgeRequestStatus, deleteBadgeRequest } = useAppStore();
  const { confirm } = useConfirm();

  const [statusFilter, setStatusFilter] = useState<'all' | BadgeRequestStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isNewOpen, setIsNewOpen] = useState(false);
  const [editingReq, setEditingReq] = useState<BadgeRequest | null>(null);
  const [actionTargetStatus, setActionTargetStatus] = useState<BadgeRequestStatus>('ready');
  const [adminNotes, setAdminNotes] = useState('');
  const [assignedCode, setAssignedCode] = useState('');

  const [newForm, setNewForm] = useState({
    apartmentId: data.apartments[0]?.id || '',
    badgeType: 'entree_ascenseur' as BadgeRequestScope,
    reason: 'supplementaire' as BadgeRequestReason,
    quantity: 1,
    notes: '',
  });

  const allRequests = data.badgeRequests || [];

  const filteredRequests = useMemo(() => {
    return allRequests.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hit =
          r.requestNumber.toLowerCase().includes(q) ||
          r.apartmentNumber.toLowerCase().includes(q) ||
          r.residentName.toLowerCase().includes(q) ||
          (r.phone || '').toLowerCase().includes(q) ||
          (r.assignedCode || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [allRequests, statusFilter, searchQuery]);

  const counts = {
    all: allRequests.length,
    pending: allRequests.filter((r) => r.status === 'pending').length,
    approved: allRequests.filter((r) => r.status === 'approved').length,
    ready: allRequests.filter((r) => r.status === 'ready').length,
    delivered: allRequests.filter((r) => r.status === 'delivered').length,
    rejected: allRequests.filter((r) => r.status === 'rejected').length,
  };

  const openActionModal = (req: BadgeRequest, nextStatus: BadgeRequestStatus) => {
    setEditingReq(req);
    setActionTargetStatus(nextStatus);
    setAdminNotes(req.adminNotes || '');
    setAssignedCode(req.assignedCode || '');
  };

  const handleConfirmStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingReq) return;
    await updateBadgeRequestStatus(editingReq.id, {
      status: actionTargetStatus,
      adminNotes: adminNotes.trim() || undefined,
      assignedCode: assignedCode.trim() || undefined,
    });
    setEditingReq(null);
  };

  const handleCreateManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newForm.apartmentId) return;
    const apt = data.apartments.find((a) => a.id === newForm.apartmentId);
    const created = await submitBadgeRequest({
      apartmentId: newForm.apartmentId,
      badgeType: newForm.badgeType,
      reason: newForm.reason,
      quantity: newForm.quantity,
      phone: apt?.resident.phone !== '-' ? apt?.resident.phone : undefined,
      notes: newForm.notes,
    });
    if (created) {
      setIsNewOpen(false);
      setNewForm({ ...newForm, quantity: 1, notes: '' });
    }
  };

  const handleDelete = async (req: BadgeRequest) => {
    const ok = await confirm({
      title: lang === 'ar' ? 'حذف طلب الشريحة؟' : 'Supprimer cette demande ?',
      message: `Supprimer définitivement la demande ${req.requestNumber} (${req.apartmentNumber} — ${req.residentName}) ?`,
      confirmLabel: lang === 'ar' ? 'حذف' : 'Supprimer',
      danger: true,
    });
    if (ok) {
      await deleteBadgeRequest(req.id);
    }
  };

  const getBadgeStyle = (status: BadgeRequestStatus) => {
    switch (status) {
      case 'pending':
        return { cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300', label: lang === 'ar' ? 'قيد الانتظار' : 'En attente' };
      case 'approved':
        return { cls: 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300', label: lang === 'ar' ? 'مقبول' : 'Validée' };
      case 'ready':
        return { cls: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300', label: lang === 'ar' ? 'جاهزة' : 'Prête' };
      case 'delivered':
        return { cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300', label: lang === 'ar' ? 'تم التسليم' : 'Remise' };
      default:
        return { cls: 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300', label: lang === 'ar' ? 'مرفوض' : 'Refusée' };
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Nfc className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
              {lang === 'ar' ? 'إدارة طلبات الشرائح (Puces)' : 'Demandes de puces & badges'}
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {lang === 'ar'
              ? 'معالجة طلبات سكان العمارة وتحديث عدد الشرائح تلقائياً عند التسليم.'
              : "Traitez les demandes des résidents. Le compteur de badges du logement est mis à jour automatiquement lors de la remise d'une nouvelle puce."}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsNewOpen(true)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 shadow-xs cursor-pointer self-start sm:self-center"
        >
          <Plus className="w-4 h-4" />
          <span>{lang === 'ar' ? 'إضافة طلب' : 'Nouvelle demande'}</span>
        </button>
      </div>

      {/* Filters & Search */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl text-xs font-semibold">
          {(
            [
              { id: 'all', label: `${lang === 'ar' ? 'الكل' : 'Toutes'} (${counts.all})` },
              { id: 'pending', label: `${lang === 'ar' ? 'انتظار' : 'En attente'} (${counts.pending})` },
              { id: 'approved', label: `${lang === 'ar' ? 'مقبولة' : 'Validées'} (${counts.approved})` },
              { id: 'ready', label: `${lang === 'ar' ? 'جاهزة' : 'Prêtes'} (${counts.ready})` },
              { id: 'delivered', label: `${lang === 'ar' ? 'مسلمة' : 'Remises'} (${counts.delivered})` },
              { id: 'rejected', label: `${lang === 'ar' ? 'مرفوضة' : 'Refusées'} (${counts.rejected})` },
            ] as Array<{ id: 'all' | BadgeRequestStatus; label: string }>
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`px-3 py-1.5 rounded-lg cursor-pointer ${
                statusFilter === f.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute start-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={lang === 'ar' ? 'بحث بالشقة أو الاسم...' : 'Rechercher porte, nom, code...'}
            className="text-xs ps-8 pe-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white w-56"
          />
        </div>
      </div>

      {/* List */}
      {filteredRequests.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-2">
          <Nfc className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
          <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
            {lang === 'ar' ? 'لا توجد طلبات شريحة حالياً' : 'Aucune demande de puce dans ce filtre'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredRequests.map((req) => {
            const st = getBadgeStyle(req.status);
            const waText =
              req.status === 'ready'
                ? `Bonjour ${req.residentName} (${req.apartmentNumber}),\nVotre puce d'accès (${req.requestNumber} · ${SCOPE_LABELS[req.badgeType].fr} x${req.quantity}) est prête ! Vous pouvez passer la récupérer auprès du Syndic (${data.building.syndicPresident}).`
                : `Bonjour ${req.residentName} (${req.apartmentNumber}),\nConcernant votre demande de puce ${req.requestNumber} (${REASON_LABELS[req.reason].fr} x${req.quantity}) — statut : ${st.label}.`;
            const waUrl = buildWhatsAppUrl(req.phone || '', waText);

            return (
              <div
                key={req.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3 text-xs"
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-extrabold text-emerald-700 dark:text-emerald-400">
                        {req.requestNumber}
                      </span>
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${st.cls}`}>
                        {st.label}
                      </span>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {req.apartmentNumber} — {req.residentName}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                      <span>
                        <strong>{SCOPE_LABELS[req.badgeType]?.[lang]}</strong> ×{req.quantity}
                      </span>
                      <span>· {REASON_LABELS[req.reason]?.[lang]}</span>
                      <span>· {formatDateFr(req.submittedAt, lang)}</span>
                      {req.phone && req.phone !== '-' && (
                        <a href={`tel:${req.phone}`} dir="ltr" className="inline-flex items-center gap-1 text-emerald-600 font-mono font-semibold hover:underline">
                          <Phone className="w-3 h-3" />
                          {req.phone}
                        </a>
                      )}
                      {req.assignedCode && (
                        <span className="font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                          Code: {req.assignedCode}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {req.status === 'pending' && (
                      <button
                        type="button"
                        onClick={() => openActionModal(req, 'approved')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-semibold cursor-pointer"
                      >
                        <Clock className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'قبول' : 'Valider'}</span>
                      </button>
                    )}
                    {(req.status === 'pending' || req.status === 'approved') && (
                      <button
                        type="button"
                        onClick={() => openActionModal(req, 'ready')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold cursor-pointer"
                      >
                        <PackageCheck className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'جاهزة' : 'Marquer prête'}</span>
                      </button>
                    )}
                    {req.status !== 'delivered' && req.status !== 'rejected' && (
                      <button
                        type="button"
                        onClick={() => openActionModal(req, 'delivered')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'تم التسليم' : 'Remise'}</span>
                      </button>
                    )}
                    {req.status !== 'delivered' && req.status !== 'rejected' && (
                      <button
                        type="button"
                        onClick={() => openActionModal(req, 'rejected')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'رفض' : 'Refuser'}</span>
                      </button>
                    )}
                    {waUrl && (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-semibold"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>WhatsApp</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDelete(req)}
                      title="Supprimer"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {(req.notes || req.adminNotes) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    {req.notes && (
                      <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 text-slate-600 dark:text-slate-300">
                        <strong className="text-[10px] uppercase text-slate-400 block mb-0.5">
                          Note résident
                        </strong>
                        {req.notes}
                      </div>
                    )}
                    {req.adminNotes && (
                      <div className="p-2.5 rounded-xl bg-sky-50/70 dark:bg-sky-950/30 text-sky-900 dark:text-sky-200">
                        <strong className="text-[10px] uppercase text-sky-600 block mb-0.5">
                          Réponse Syndic {req.handledBy ? `(${req.handledBy})` : ''}
                        </strong>
                        {req.adminNotes}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Update Status Modal */}
      {editingReq && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 no-print">
          <form
            onSubmit={handleConfirmStatus}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 text-xs"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                {editingReq.requestNumber} → {getBadgeStyle(actionTargetStatus).label}
              </h3>
              <button
                type="button"
                onClick={() => setEditingReq(null)}
                className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {actionTargetStatus !== 'rejected' && (
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  N° / Code de la puce (optionnel)
                </label>
                <input
                  type="text"
                  value={assignedCode}
                  onChange={(e) => setAssignedCode(e.target.value)}
                  placeholder="Ex: P-036-042"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-mono"
                />
              </div>
            )}

            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                Message / Note visible par le résident (optionnel)
              </label>
              <textarea
                rows={3}
                value={adminNotes}
                onChange={(e) => setAdminNotes(e.target.value)}
                placeholder="Ex: Disponible au bureau du Syndic entre 18h et 20h."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white resize-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingReq(null)}
                className="px-4 py-2 text-slate-500 cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
              >
                Confirmer
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create Manual Request Modal */}
      {isNewOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 no-print">
          <form
            onSubmit={handleCreateManual}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 text-xs"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                Enregistrer une demande de puce
              </h3>
              <button
                type="button"
                onClick={() => setIsNewOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">Logement</label>
              <select
                value={newForm.apartmentId}
                onChange={(e) => setNewForm({ ...newForm, apartmentId: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-semibold"
              >
                {data.apartments.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.number} — {a.resident.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">Type</label>
                <select
                  value={newForm.badgeType}
                  onChange={(e) => setNewForm({ ...newForm, badgeType: e.target.value as BadgeRequestScope })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                >
                  {(Object.keys(SCOPE_LABELS) as BadgeRequestScope[]).map((k) => (
                    <option key={k} value={k}>{SCOPE_LABELS[k].fr}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">Motif</label>
                <select
                  value={newForm.reason}
                  onChange={(e) => setNewForm({ ...newForm, reason: e.target.value as BadgeRequestReason })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                >
                  {(Object.keys(REASON_LABELS) as BadgeRequestReason[]).map((k) => (
                    <option key={k} value={k}>{REASON_LABELS[k].fr}</option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">Quantité</label>
              <input
                type="number"
                min={1}
                max={5}
                value={newForm.quantity}
                onChange={(e) => setNewForm({ ...newForm, quantity: Math.max(1, Math.min(5, Number(e.target.value) || 1)) })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-mono"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">Note</label>
              <textarea
                rows={2}
                value={newForm.notes}
                onChange={(e) => setNewForm({ ...newForm, notes: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white resize-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setIsNewOpen(false)} className="px-4 py-2 text-slate-500 cursor-pointer">
                Annuler
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer">
                Enregistrer
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
