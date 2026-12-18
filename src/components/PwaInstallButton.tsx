import React, { useEffect, useState } from 'react';
import { Download, Smartphone, QrCode, Copy, CheckCircle2, X } from 'lucide-react';
import { useI18n } from '../i18n';
import { useToast } from './ui/ToastProvider';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const PwaInstallButton: React.FC = () => {
  const { lang } = useI18n();
  const toast = useToast();
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isNativeAndroidApp, setIsNativeAndroidApp] = useState(false);
  const [isIosMobile, setIsIosMobile] = useState(false);
  const [openModal, setOpenModal] = useState(false);

  useEffect(() => {
    const ua = window.navigator.userAgent.toLowerCase();
    if (ua.includes('geste36android')) {
      setIsNativeAndroidApp(true);
    }
    setIsIosMobile(/iphone|ipad|ipod/.test(ua));

    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  // Hide download button when already running inside the native Gest-E36 Android APK
  if (isNativeAndroidApp) return null;

  const origin =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : 'https://gest-aadl.vercel.app';
  const apkUrl = `${origin.includes('localhost') ? 'https://gest-aadl.vercel.app' : origin}/Gest-E36.apk`;
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=8&data=${encodeURIComponent(
    apkUrl
  )}`;

  const handleTriggerWebInstall = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setDeferredPrompt(null);
        setOpenModal(false);
      }
      return;
    }
    toast.info(
      isIosMobile
        ? lang === 'ar'
          ? 'على آيفون: اضغط على زر المشاركة ثم «إضافة إلى الشاشة الرئيسية»'
          : "Sur iPhone : appuyez sur Partager puis « Sur l'écran d'accueil »"
        : lang === 'ar'
        ? 'على متصفح Chrome: افتح القائمة (⋮) ثم اختر «تثبيت التطبيق»'
        : 'Sur Chrome Android : menu (⋮) en haut à droite → « Installer l’application »'
    );
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpenModal(true)}
        title={lang === 'ar' ? 'تطبيق أندرويد Gest-E36 (APK)' : 'Application Android Gest-E36 (APK)'}
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 rounded-xl border border-emerald-200 dark:border-emerald-800 cursor-pointer"
      >
        <Smartphone className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">{lang === 'ar' ? 'تطبيق أندرويد' : 'Android'}</span>
      </button>

      {openModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 no-print">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 text-xs">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                    {lang === 'ar' ? 'تطبيق Gest-E36 لأجهزة أندرويد' : 'Version Android — Gest-E36'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {lang === 'ar'
                      ? 'حي 2000 مسكن عدل البويرة — العمارة E 36'
                      : 'Cité 2000 Logements AADL Bouira · Bâtiment E 36'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpenModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Direct APK Download */}
            <div className="p-4 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-3">
              <div className="space-y-1">
                <div className="font-extrabold text-sm text-slate-900 dark:text-white flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    {lang === 'ar' ? '1. تحميل ملف التطبيق (Gest-E36.apk)' : '1. Télécharger le fichier Android (Gest-E36.apk)'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                  {lang === 'ar'
                    ? 'تطبيق أندرويد أصلي يدعم طباعة الوصولات PDF، إرسال صور بريدي موب، والاتصال المباشر.'
                    : 'Application Android native avec impression PDF A4, envoi de reçus photo BaridiMob et appels directs.'}
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <a
                  href={apkUrl}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex items-center justify-center gap-2 shadow-xs transition-colors"
                >
                  <Download className="w-4 h-4" />
                  <span>{lang === 'ar' ? 'تحميل Gest-E36.apk' : 'Télécharger Gest-E36.apk'}</span>
                </a>

                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(apkUrl);
                    toast.success(lang === 'ar' ? 'تم نسخ رابط APK' : 'Lien APK copié');
                  }}
                  title={lang === 'ar' ? 'نسخ الرابط' : 'Copier le lien APK'}
                  className="px-3 py-2.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 border border-emerald-200 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'نسخ' : 'Lien'}</span>
                </button>
              </div>

              {/* QR Code for scanning from PC to Android phone */}
              <div className="hidden sm:flex items-center gap-3 pt-2 border-t border-emerald-200/70 dark:border-emerald-800/70">
                <img
                  src={qrUrl}
                  alt="QR Code Gest-E36 APK"
                  className="w-20 h-20 rounded-xl border border-slate-200 bg-white p-1 shrink-0"
                />
                <div className="space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                  <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1">
                    <QrCode className="w-3.5 h-3.5 text-emerald-600" />
                    <span>{lang === 'ar' ? 'امسح بهاتفك الأندرويد' : 'Scannez avec votre téléphone Android'}</span>
                  </div>
                  <p>
                    {lang === 'ar'
                      ? 'وجّه كاميرا الهاتف نحو الرمز لتحميل وتثبيت Gest-E36.apk مباشرة.'
                      : "Pointez l'appareil photo de votre smartphone pour télécharger directement Gest-E36.apk."}
                  </p>
                </div>
              </div>
            </div>

            {/* Instant Chrome WebAPK / Home screen option */}
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="font-bold text-slate-900 dark:text-white">
                  {lang === 'ar' ? '2. التثبيت المباشر بدون ملف APK' : '2. Installation directe sans APK (WebApp)'}
                </div>
                <div className="text-[11px] text-slate-500">
                  {lang === 'ar' ? 'تثبيت فوري عبر متصفح Chrome أو Safari' : 'Installation rapide via Chrome Android / iPhone'}
                </div>
              </div>
              <button
                type="button"
                onClick={handleTriggerWebInstall}
                className="px-3 py-2 rounded-xl bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 text-white font-bold shrink-0 cursor-pointer"
              >
                {lang === 'ar' ? 'تثبيت' : 'Installer'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
