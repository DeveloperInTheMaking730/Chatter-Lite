import { memo, useEffect, useId, useState } from 'react';
import {
  getPresetAvatar,
  isCustomAvatarDataUrl,
  type PresetAvatarDefinition,
} from '../lib/avatars';
import type { PresenceStatus } from '../types/chat';

export type AvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

interface UserAvatarProps {
  name: string;
  avatar?: string | null;
  size?: AvatarSize;
  presence?: PresenceStatus;
  className?: string;
}

const SIZE_CLASSES: Record<AvatarSize, string> = {
  xs: 'h-7 w-7 rounded-lg text-[10px]',
  sm: 'h-8 w-8 rounded-lg text-[11px]',
  md: 'h-10 w-10 rounded-xl text-xs',
  lg: 'h-16 w-16 rounded-2xl text-lg',
  xl: 'h-24 w-24 rounded-3xl text-2xl',
};

const DOT_CLASSES: Record<AvatarSize, string> = {
  xs: 'h-2 w-2 -bottom-0.5 -right-0.5 border',
  sm: 'h-2.5 w-2.5 -bottom-0.5 -right-0.5 border-[1.5px]',
  md: 'h-3 w-3 -bottom-0.5 -right-0.5 border-2',
  lg: 'h-3.5 w-3.5 -bottom-0.5 -right-0.5 border-2',
  xl: 'h-4 w-4 bottom-0 right-0 border-2',
};

function renderPresetPattern(preset: PresetAvatarDefinition) {
  switch (preset.variant) {
    case 'aurora':
      return (
        <>
          <circle cx="24" cy="14" r="18" fill={preset.accent} opacity="0.4" />
          <path d="M-4 34 Q16 14 44 26 L44 44 L-4 44 Z" fill={preset.highlight} opacity="0.3" />
          <circle cx="13" cy="24" r="4.5" fill={preset.highlight} opacity="0.9" />
        </>
      );
    case 'horizon':
      return (
        <>
          <circle cx="20" cy="19" r="9" fill={preset.highlight} opacity="0.92" />
          <rect x="0" y="25" width="40" height="15" fill={preset.accent} opacity="0.35" />
          <path d="M0 29 Q20 24 40 29" stroke={preset.highlight} strokeWidth="1.8" fill="none" opacity="0.7" />
        </>
      );
    case 'waves':
      return (
        <>
          <path d="M-2 22 Q10 14 20 22 T42 22 L42 42 L-2 42 Z" fill={preset.accent} opacity="0.35" />
          <path d="M-2 29 Q10 21 20 29 T42 29 L42 42 L-2 42 Z" fill={preset.highlight} opacity="0.45" />
          <circle cx="29" cy="11" r="4" fill={preset.highlight} opacity="0.88" />
        </>
      );
    case 'botanical':
      return (
        <>
          <circle cx="28" cy="12" r="12" fill={preset.accent} opacity="0.28" />
          <path d="M12 34 C12 20 24 12 32 10 C30 22 22 32 12 34 Z" fill={preset.highlight} opacity="0.85" />
          <path d="M12 34 L26 16" stroke={preset.bgFrom} strokeWidth="1.6" strokeLinecap="round" opacity="0.55" />
        </>
      );
    case 'prism':
      return (
        <>
          <polygon points="20,6 34,32 6,32" fill={preset.highlight} opacity="0.82" />
          <polygon points="20,6 34,32 20,25" fill={preset.accent} opacity="0.75" />
        </>
      );
    case 'orbit':
      return (
        <>
          <ellipse
            cx="20"
            cy="20"
            rx="15"
            ry="6.5"
            transform="rotate(-24 20 20)"
            stroke={preset.highlight}
            strokeWidth="2"
            fill="none"
            opacity="0.78"
          />
          <circle cx="20" cy="20" r="6" fill={preset.accent} opacity="0.95" />
          <circle cx="31" cy="13" r="2.5" fill={preset.highlight} />
        </>
      );
    case 'arch':
      return (
        <>
          <path d="M10 38 V20 A10 10 0 0 1 30 20 V38 Z" fill={preset.highlight} opacity="0.35" />
          <path d="M15 38 V22 A5 5 0 0 1 25 22 V38 Z" fill={preset.accent} opacity="0.9" />
        </>
      );
    case 'grid':
      return (
        <>
          <rect x="7" y="7" width="11" height="11" rx="3" fill={preset.accent} opacity="0.65" />
          <rect x="22" y="7" width="11" height="11" rx="3" fill={preset.highlight} opacity="0.9" />
          <rect x="7" y="22" width="11" height="11" rx="3" fill={preset.highlight} opacity="0.45" />
          <rect x="22" y="22" width="11" height="11" rx="3" fill={preset.accent} opacity="0.8" />
        </>
      );
    case 'rings':
      return (
        <>
          <circle cx="20" cy="20" r="13" stroke={preset.highlight} strokeWidth="2" fill="none" opacity="0.55" />
          <circle cx="20" cy="20" r="8" stroke={preset.accent} strokeWidth="2.5" fill="none" opacity="0.9" />
          <circle cx="20" cy="20" r="3" fill={preset.highlight} />
        </>
      );
    case 'crest':
      return (
        <>
          <path d="M0 32 L13 16 L22 25 L30 14 L40 30 L40 40 L0 40 Z" fill={preset.highlight} opacity="0.45" />
          <circle cx="11" cy="10" r="3.5" fill={preset.accent} opacity="0.92" />
        </>
      );
    case 'facets':
      return (
        <>
          <polygon points="8,12 20,6 32,12 28,28 12,28" fill={preset.accent} opacity="0.42" />
          <polygon points="20,6 32,12 20,22 8,12" fill={preset.highlight} opacity="0.82" />
        </>
      );
    case 'spark':
    default:
      return (
        <>
          <circle cx="20" cy="20" r="11" fill={preset.accent} opacity="0.35" />
          <path
            d="M20 7 L23.5 16.5 L33 20 L23.5 23.5 L20 33 L16.5 23.5 L7 20 L16.5 16.5 Z"
            fill={preset.highlight}
            opacity="0.92"
          />
        </>
      );
  }
}

export const UserAvatar = memo(function UserAvatar({
  name,
  avatar,
  size = 'md',
  presence,
  className = '',
}: UserAvatarProps) {
  const [imageFailed, setImageFailed] = useState(false);
  const gradId = useId();

  useEffect(() => {
    setImageFailed(false);
  }, [avatar]);

  const preset = getPresetAvatar(avatar);
  const customImage = !imageFailed && isCustomAvatarDataUrl(avatar) ? avatar : null;
  const initials = (name.trim() || '?').slice(0, 2).toUpperCase();

  return (
    <div
      className={`relative inline-flex shrink-0 items-center justify-center font-semibold select-none ${SIZE_CLASSES[size]} ${
        customImage || preset
          ? 'bg-slate-200 dark:bg-slate-800'
          : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
      } ${className}`}
    >
      <div className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-[inherit] leading-none">
        {customImage ? (
          <img
            src={customImage}
            alt={`${name} profile picture`}
            className="block h-full w-full object-cover object-center"
            onError={() => setImageFailed(true)}
          />
        ) : preset ? (
          <svg
            viewBox="0 0 40 40"
            preserveAspectRatio="xMidYMid slice"
            className="block h-full w-full"
            aria-hidden="true"
          >
            <defs>
              <linearGradient
                id={gradId}
                x1="0%"
                y1="0%"
                x2="100%"
                y2="100%"
              >
                <stop offset="0%" stopColor={preset.bgFrom} />
                <stop offset="100%" stopColor={preset.bgTo} />
              </linearGradient>
            </defs>
            <rect width="40" height="40" fill={`url(#${gradId})`} />
            {renderPresetPattern(preset)}
          </svg>
        ) : (
          <span>{initials}</span>
        )}
      </div>

      {presence && (
        <span
          className={`absolute rounded-full border-white dark:border-slate-900 ${DOT_CLASSES[size]} ${
            presence === 'online'
              ? 'bg-emerald-600 dark:bg-emerald-500'
              : presence === 'away'
              ? 'bg-amber-500'
              : 'bg-slate-300 dark:bg-slate-600'
          }`}
          title={
            presence === 'online'
              ? 'Online'
              : presence === 'away'
              ? 'Away'
              : 'Offline'
          }
        />
      )}
    </div>
  );
});
