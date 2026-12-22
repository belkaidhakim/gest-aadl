import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Apartment, AssemblyMinutes, HouseRuleSection, Notice, PaymentRecord } from './types';
import { ToastProvider } from './components/ui/ToastProvider';
import { ConfirmProvider, useConfirm } from './components/ui/ConfirmDialog';
import { AppStoreProvider, useAppStore } from './stores/AppStore';
import { useAppRoute } from './app/useRoute';
import { BureauLayout } from './app/layouts/BureauLayout';
import { ResidentLayout } from './app/layouts/ResidentLayout';
import { CommandPalette } from './app/CommandPalette';
import { AuthModal } from './components/AuthModal';
import { RecordPaymentModal } from './features/fees/RecordPaymentModal';
import { ReceiptModal } from './features/fees/ReceiptModal';
import { QuitusModal } from './features/fees/QuitusModal';
import { NoticePrintModal } from './features/governance/NoticePrintModal';
import { MyApartmentModal } from './features/resident/MyApartmentModal';
import { DeclarePaymentModal } from './features/resident/DeclarePaymentModal';
import { canManageFinance, canManageSettings } from './utils/permissions';

const AdminDashboard = lazy(() =>
  import('./features/dashboard/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
);
const ResidentLandingGate = lazy(() =>
  import('./features/resident/ResidentLandingGate').then((m) => ({ default: m.ResidentLandingGate }))
);
const ResidentEssentialPage = lazy(() =>
  import('./features/resident/ResidentEssentialPage').then((m) => ({ default: m.ResidentEssentialPage }))
);
const ResidentTreasuryPage = lazy(() =>
  import('./features/resident/ResidentTreasuryPage').then((m) => ({ default: m.ResidentTreasuryPage }))
);
const ResidentIncidentsPage = lazy(() =>
  import('./features/resident/ResidentIncidentsPage').then((m) => ({ default: m.ResidentIncidentsPage }))
);
const ResidentBadgesPage = lazy(() =>
  import('./features/resident/ResidentBadgesPage').then((m) => ({ default: m.ResidentBadgesPage }))
);
const BureauBadgesPage = lazy(() =>
  import('./features/badges/BureauBadgesPage').then((m) => ({ default: m.BureauBadgesPage }))
);
const ResidentNoticesPage = lazy(() =>
  import('./features/resident/ResidentNoticesPage').then((m) => ({ default: m.ResidentNoticesPage }))
);
const ResidentEmergenciesPage = lazy(() =>
  import('./features/resident/ResidentEmergenciesPage').then((m) => ({ default: m.ResidentEmergenciesPage }))
);
const BuildingMatrixPage = lazy(() =>
  import('./features/building/BuildingMatrixPage').then((m) => ({ default: m.BuildingMatrixPage }))
);
const FeesPage = lazy(() =>
  import('./features/fees/FeesPage').then((m) => ({ default: m.FeesPage }))
);
const MaintenancePage = lazy(() =>
  import('./features/maintenance/MaintenancePage').then((m) => ({ default: m.MaintenancePage }))
);
const TreasuryPage = lazy(() =>
  import('./features/treasury/TreasuryPage').then((m) => ({ default: m.TreasuryPage }))
);
const GovernancePage = lazy(() =>
  import('./features/governance/GovernancePage').then((m) => ({ default: m.GovernancePage }))
);
const DirectoryPage = lazy(() =>
  import('./features/directory/DirectoryPage').then((m) => ({ default: m.DirectoryPage }))
);
const AuditLogPage = lazy(() =>
  import('./features/settings/AuditLogPage').then((m) => ({ default: m.AuditLogPage }))
);
const SettingsPage = lazy(() =>
  import('./features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);

const PageLoader: React.FC = () => (
  <div className="min-h-[45vh] flex items-center justify-center">
    <Loader2 className="w-7 h-7 text-emerald-600 animate-spin" />
  </div>
);

const AppShell: React.FC = () => {
  const {
    data,
    role,
    isBureau,
    isResidentUnlocked,
    isDefaultPassword,
    loading,
    refreshFromServer,
    savePayment,
    updatePayment,
    deletePayment,
  } = useAppStore();
  const { confirm } = useConfirm();

  const { portal, currentTab, navigate } = useAppRoute(role);

  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('gest_aadl_theme') === 'dark';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem('gest_aadl_theme', isDark ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [isDark]);

  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [isPayModalOpen, setIsPayModalOpen] = useState(false);
  const [payDefaultApt, setPayDefaultApt] = useState<Apartment | null>(null);
  const [editingPayment, setEditingPayment] = useState<PaymentRecord | null>(null);
  const [receiptPayment, setReceiptPayment] = useState<PaymentRecord | null>(null);
  const [quitusApt, setQuitusApt] = useState<Apartment | null>(null);
  const [printNotice, setPrintNotice] = useState<Notice | null>(null);
  const [printUnpaid, setPrintUnpaid] = useState<{ month: string; unpaidApts: Apartment[] } | null>(null);
  const [printMinutes, setPrintMinutes] = useState<AssemblyMinutes | null>(null);
  const [printRules, setPrintRules] = useState<HouseRuleSection[] | null>(null);
  const [isHeaderMyAptOpen, setIsHeaderMyAptOpen] = useState(false);
  const [headerDeclareAptId, setHeaderDeclareAptId] = useState<string | null>(null);

  const canUseGlobalSearch = (portal === 'bureau' && isBureau) || isResidentUnlocked;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        if (!canUseGlobalSearch) return;
        e.preventDefault();
        setIsSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canUseGlobalSearch]);

  const handleOpenNewPayment = useCallback(
    (apt?: Apartment) => {
      if (!canManageFinance(role)) return;
      setEditingPayment(null);
      setPayDefaultApt(apt || null);
      setIsPayModalOpen(true);
    },
    [role]
  );

  const handleOpenEditPayment = useCallback(
    (payment: PaymentRecord) => {
      if (!canManageFinance(role)) return;
      setReceiptPayment(null);
      setPayDefaultApt(null);
      setEditingPayment(payment);
      setIsPayModalOpen(true);
    },
    [role]
  );

  const handleDeletePayment = useCallback(
    async (payment: PaymentRecord) => {
      if (!canManageFinance(role)) return;
      const ok = await confirm({
        title: 'Supprimer la cotisation',
        message: `Voulez-vous vraiment supprimer la quittance ${payment.receiptNumber} (${payment.apartmentNumber} — ${payment.residentName}) ? L'écriture comptable associée sera également supprimée de la trésorerie.`,
        confirmLabel: 'Supprimer',
        danger: true,
      });
      if (!ok) return;
      await deletePayment(payment.id);
      setReceiptPayment((prev) => (prev?.id === payment.id ? null : prev));
      if (editingPayment?.id === payment.id) {
        setIsPayModalOpen(false);
        setEditingPayment(null);
      }
    },
    [role, confirm, deletePayment, editingPayment]
  );

  const handleSavePayment = async (payment: PaymentRecord, openReceipt: boolean) => {
    if (editingPayment) {
      await updatePayment(payment);
    } else {
      await savePayment(payment);
    }
    setIsPayModalOpen(false);
    setPayDefaultApt(null);
    setEditingPayment(null);
    if (openReceipt) {
      setReceiptPayment(payment);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <Loader2 className="w-8 h-8 text-emerald-600 animate-spin" />
      </div>
    );
  }

  const renderPage = () => {
    if (portal !== 'bureau' || !isBureau) {
      if (!isResidentUnlocked) {
        return <ResidentLandingGate />;
      }
      switch (currentTab) {
        case 'treasury':
          return <ResidentTreasuryPage />;
        case 'incidents':
          return <ResidentIncidentsPage onNavigateTab={(tab) => navigate(tab, 'resident')} />;
        case 'badges':
          return <ResidentBadgesPage />;
        case 'notices':
          return (
            <ResidentNoticesPage
              onPrintNotice={(n) => setPrintNotice(n)}
              onPrintMinutes={(pv) => setPrintMinutes(pv)}
              onPrintHouseRules={() => setPrintRules(data.houseRules || [])}
            />
          );
        case 'directory':
          return <ResidentEmergenciesPage />;
        default:
          return (
            <ResidentEssentialPage
              onNavigateTab={(tab) => navigate(tab, 'resident')}
              onViewReceipt={(p) => setReceiptPayment(p)}
            />
          );
      }
    }

    switch (currentTab) {
      case 'dashboard':
        return (
          <AdminDashboard
            onNavigateTab={(tab) => navigate(tab)}
            onOpenNewPayment={() => handleOpenNewPayment()}
            onSelectReceipt={(p) => setReceiptPayment(p)}
          />
        );
      case 'matrix':
        return (
          <BuildingMatrixPage
            onRecordPaymentForApt={(apt) => handleOpenNewPayment(apt)}
            onViewReceipt={(p) => setReceiptPayment(p)}
            onEditPayment={canManageFinance(role) ? handleOpenEditPayment : undefined}
            onDeletePayment={canManageFinance(role) ? handleDeletePayment : undefined}
            onOpenQuitus={(apt) => setQuitusApt(apt)}
          />
        );
      case 'fees':
        return (
          <FeesPage
            onOpenNewPayment={(apt) => handleOpenNewPayment(apt)}
            onEditPayment={handleOpenEditPayment}
            onDeletePayment={handleDeletePayment}
            onViewReceipt={(p) => setReceiptPayment(p)}
            onOpenQuitus={(apt) => setQuitusApt(apt)}
            onPrintUnpaidNotice={(month, unpaidApts) => setPrintUnpaid({ month, unpaidApts })}
          />
        );
      case 'incidents':
        return <MaintenancePage />;
      case 'badges':
        return <BureauBadgesPage />;
      case 'treasury':
        return <TreasuryPage />;
      case 'notices':
        return (
          <GovernancePage
            onPrintNotice={(n) => setPrintNotice(n)}
            onPrintMinutes={(pv) => setPrintMinutes(pv)}
            onPrintHouseRules={() => setPrintRules(data.houseRules || [])}
          />
        );
      case 'directory':
        return <DirectoryPage />;
      case 'audit':
        return <AuditLogPage />;
      case 'settings':
        return canManageSettings(role) ? (
          <SettingsPage />
        ) : (
          <AdminDashboard
            onNavigateTab={(tab) => navigate(tab)}
            onOpenNewPayment={() => handleOpenNewPayment()}
            onSelectReceipt={(p) => setReceiptPayment(p)}
          />
        );
      default:
        return (
          <AdminDashboard
            onNavigateTab={(tab) => navigate(tab)}
            onOpenNewPayment={() => handleOpenNewPayment()}
            onSelectReceipt={(p) => setReceiptPayment(p)}
          />
        );
    }
  };

  return (
    <>
      {portal === 'bureau' && isBureau ? (
        <BureauLayout
          currentTab={currentTab}
          onNavigate={navigate}
          isDark={isDark}
          onToggleTheme={() => setIsDark((p) => !p)}
          onOpenNewPayment={() => handleOpenNewPayment()}
          onOpenSearch={() => setIsSearchOpen(true)}
        >
          <Suspense fallback={<PageLoader />}>{renderPage()}</Suspense>
        </BureauLayout>
      ) : (
        <ResidentLayout
          currentTab={currentTab}
          onNavigate={navigate}
          isDark={isDark}
          onToggleTheme={() => setIsDark((p) => !p)}
          onOpenAuthModal={() => setIsAuthOpen(true)}
          onOpenSearch={() => {
            if (canUseGlobalSearch) setIsSearchOpen(true);
          }}
          onOpenMyApartment={() => setIsHeaderMyAptOpen(true)}
        >
          <Suspense fallback={<PageLoader />}>{renderPage()}</Suspense>
        </ResidentLayout>
      )}

      {isHeaderMyAptOpen && (
        <MyApartmentModal
          onClose={() => setIsHeaderMyAptOpen(false)}
          onViewReceipt={(p) => setReceiptPayment(p)}
          onOpenDeclarePayment={(aptId) => setHeaderDeclareAptId(aptId)}
        />
      )}

      {headerDeclareAptId !== null && (
        <DeclarePaymentModal
          defaultApartmentId={headerDeclareAptId || undefined}
          onClose={() => setHeaderDeclareAptId(null)}
        />
      )}

      <CommandPalette
        open={isSearchOpen}
        onClose={() => setIsSearchOpen(false)}
        onNavigate={(tab) => navigate(tab)}
        onSelectReceipt={(p) => setReceiptPayment(p)}
      />

      {isAuthOpen && (
        <AuthModal
          isDefaultPassword={isDefaultPassword}
          onClose={() => setIsAuthOpen(false)}
          onAuthenticated={async () => {
            await refreshFromServer();
            navigate('dashboard', 'bureau');
          }}
        />
      )}

      {isPayModalOpen && canManageFinance(role) && (
        <RecordPaymentModal
          data={data}
          defaultApt={payDefaultApt}
          editingPayment={editingPayment}
          onClose={() => {
            setIsPayModalOpen(false);
            setPayDefaultApt(null);
            setEditingPayment(null);
          }}
          onSavePayment={handleSavePayment}
          onDeletePayment={handleDeletePayment}
        />
      )}

      <ReceiptModal
        payment={receiptPayment}
        building={data.building}
        apartments={data.apartments}
        allPayments={data.payments}
        onEdit={canManageFinance(role) ? handleOpenEditPayment : undefined}
        onDelete={canManageFinance(role) ? handleDeletePayment : undefined}
        onClose={() => setReceiptPayment(null)}
      />

      <QuitusModal
        apartment={quitusApt}
        building={data.building}
        payments={data.payments}
        onClose={() => setQuitusApt(null)}
      />

      <NoticePrintModal
        notice={printNotice}
        unpaidNotice={printUnpaid}
        minutes={printMinutes}
        houseRules={printRules}
        apartments={data.apartments}
        payments={data.payments}
        building={data.building}
        vendors={data.vendors}
        onClose={() => {
          setPrintNotice(null);
          setPrintUnpaid(null);
          setPrintMinutes(null);
          setPrintRules(null);
        }}
      />
    </>
  );
};

export function App() {
  return (
    <ToastProvider>
      <ConfirmProvider>
        <AppStoreProvider>
          <AppShell />
        </AppStoreProvider>
      </ConfirmProvider>
    </ToastProvider>
  );
}

export default App;
