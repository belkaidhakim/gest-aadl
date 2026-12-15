import React, { useId } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { BuildingInfo } from '../../types';

interface SyndicOfficialStampProps {
  building: BuildingInfo;
  roleTitle?: string;
  signatoryName?: string;
  compact?: boolean;
  variant?: 'president' | 'treasurer' | 'technical';
}

/**
 * Vector SVG official circular wet-ink stamp of the Syndic Committee.
 * Crisp on screen, A4 paper print, and PDF export.
 */
export const SyndicOfficialStamp: React.FC<SyndicOfficialStampProps> = ({
  building,
  roleTitle,
  signatoryName,
  compact = false,
  variant = 'president',
}) => {
  const uid = useId().replace(/:/g, '');
  const topArcId = `stamp-top-${uid}`;
  const bottomArcId = `stamp-bot-${uid}`;

  const colorHex =
    variant === 'treasurer'
      ? '#0369a1' // sky-700 administrative blue
      : variant === 'technical'
      ? '#334155' // slate-700
      : '#1d4ed8'; // official cobalt blue ink (#1d4ed8)

  const nameToShow = (
    signatoryName ||
    (variant === 'treasurer'
      ? building.committee?.treasurer
      : variant === 'technical'
      ? building.committee?.technicalLead
      : building.syndicPresident) ||
    building.syndicPresident ||
    'BUREAU SYNDIC'
  ).toUpperCase();

  const roleToShow = (
    roleTitle ||
    (variant === 'treasurer'
      ? 'TRÉSORIER'
      : variant === 'technical'
      ? 'RESP. TECHNIQUE'
      : 'LE PRÉSIDENT')
  ).toUpperCase();

  const bldgShort = (building.buildingNumber || 'BÂTIMENT AADL').toUpperCase();
  const wilayaShort = (building.wilaya || 'ALGÉRIE').toUpperCase();
  const sizePx = compact ? 88 : 114;

  return (
    <div
      className="inline-flex flex-col items-center justify-center select-none print-avoid-break"
      style={{ transform: 'rotate(-5deg)' }}
    >
      <svg
        width={sizePx}
        height={sizePx}
        viewBox="0 0 160 160"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-label={`Cachet officiel ${bldgShort}`}
      >
        <defs>
          <path id={topArcId} d="M 22,80 A 58,58 0 1,1 138,80" />
          <path id={bottomArcId} d="M 138,80 A 58,58 0 1,1 22,80" />
        </defs>

        {/* Outer double ring */}
        <circle cx="80" cy="80" r="74" stroke={colorHex} strokeWidth="3.5" strokeOpacity="0.9" />
        <circle cx="80" cy="80" r="69" stroke={colorHex} strokeWidth="1.2" strokeOpacity="0.85" />
        <circle
          cx="80"
          cy="80"
          r="46"
          stroke={colorHex}
          strokeWidth="1.5"
          strokeDasharray="3 2"
          strokeOpacity="0.85"
        />

        {/* Curved top text */}
        <text
          fill={colorHex}
          fontSize="9.2"
          fontWeight="800"
          letterSpacing="1.1"
          fontFamily="ui-sans-serif, system-ui, sans-serif"
        >
          <textPath href={`#${topArcId}`} startOffset="50%" textAnchor="middle">
            ★ SYNDIC DE COPROPRIÉTÉ · AADL ★
          </textPath>
        </text>

        {/* Curved bottom text */}
        <text
          fill={colorHex}
          fontSize="9"
          fontWeight="800"
          letterSpacing="1.2"
          fontFamily="ui-sans-serif, system-ui, sans-serif"
        >
          <textPath href={`#${bottomArcId}`} startOffset="50%" textAnchor="middle">
            {`${bldgShort} · ${wilayaShort}`}
          </textPath>
        </text>

        {/* Center banner */}
        <rect
          x="16"
          y="64"
          width="128"
          height="32"
          rx="4"
          fill="#ffffff"
          fillOpacity="0.94"
          stroke={colorHex}
          strokeWidth="1.8"
        />

        <text
          x="80"
          y="56"
          textAnchor="middle"
          fill={colorHex}
          fontSize="7.5"
          fontWeight="800"
          letterSpacing="0.8"
          fontFamily="ui-monospace, monospace"
        >
          {roleToShow}
        </text>

        <text
          x="80"
          y="78"
          textAnchor="middle"
          fill={colorHex}
          fontSize="9.5"
          fontWeight="900"
          letterSpacing="0.6"
          fontFamily="ui-sans-serif, system-ui, sans-serif"
        >
          {bldgShort.slice(0, 18)}
        </text>

        <text
          x="80"
          y="90"
          textAnchor="middle"
          fill={colorHex}
          fontSize="7.3"
          fontWeight="700"
          fontFamily="ui-sans-serif, system-ui, sans-serif"
        >
          {nameToShow.slice(0, 22)}
        </text>

        {/* Stylized signature stroke */}
        <path
          d="M 48 108 Q 68 97 82 107 T 115 101"
          stroke={colorHex}
          strokeWidth="1.8"
          strokeLinecap="round"
          fill="none"
          strokeOpacity="0.85"
        />
      </svg>
    </div>
  );
};

interface PaidOfficialStampProps {
  label?: string;
  subLabel?: string;
  variant?: 'paid' | 'partial' | 'unpaid';
  size?: 'pill' | 'md' | 'lg';
}

/**
 * Official "PAYÉ" ink stamp (large rectangular double-border stamp or compact table pill).
 */
export const PaidOfficialStamp: React.FC<PaidOfficialStampProps> = ({
  label = 'PAYÉ',
  subLabel,
  variant = 'paid',
  size = 'md',
}) => {
  const palette =
    variant === 'partial'
      ? {
          border: 'border-amber-600',
          text: 'text-amber-700',
          bg: 'bg-amber-50/80',
        }
      : variant === 'unpaid'
      ? {
          border: 'border-rose-600',
          text: 'text-rose-700',
          bg: 'bg-rose-50/80',
        }
      : {
          border: 'border-emerald-700',
          text: 'text-emerald-700',
          bg: 'bg-emerald-50/80',
        };

  if (size === 'pill') {
    return (
      <span
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border-[1.5px] ${palette.border} ${palette.bg} ${palette.text} font-mono font-black text-[10px] uppercase tracking-wider whitespace-nowrap select-none`}
      >
        <CheckCircle2 className="w-2.5 h-2.5 shrink-0" />
        <span>{label}</span>
      </span>
    );
  }

  return (
    <div
      className={`inline-flex flex-col items-center justify-center rounded-lg border-[2.5px] ${palette.border} ${palette.bg} ${palette.text} ${
        size === 'lg' ? 'px-4 py-1.5' : 'px-3 py-1'
      } select-none shadow-2xs print-avoid-break`}
      style={{ transform: 'rotate(-5deg)' }}
    >
      <div
        className={`border border-dashed ${palette.border} rounded px-2.5 py-0.5 text-center`}
      >
        <span
          className={`block font-mono font-black uppercase tracking-[0.2em] leading-tight ${
            size === 'lg' ? 'text-base sm:text-lg' : 'text-xs sm:text-sm'
          }`}
        >
          ✓ {label}
        </span>
        {subLabel && (
          <span className="block font-mono font-bold text-[9px] uppercase tracking-wider opacity-90 mt-0.5">
            {subLabel}
          </span>
        )}
      </div>
    </div>
  );
};
