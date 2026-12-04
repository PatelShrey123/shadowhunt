import React, { useEffect, useState } from 'react';
import { Compass } from 'lucide-react';
import { Coordinates } from '../../shared/types';
import { bearingDegrees, compassCardinal, distanceMeters, formatDistance } from '../lib/format';

export interface CompassTarget {
  coords: Coordinates;
  label: string;
  isLive: boolean;
  timestamp: number;
}

interface HunterCompassProps {
  from: Coordinates | null | undefined;
  target: CompassTarget | null;
  now: number;
}

interface OrientationWithWebkit extends DeviceOrientationEvent {
  webkitCompassHeading?: number;
}

export const HunterCompass: React.FC<HunterCompassProps> = ({ from, target, now }) => {
  const [heading, setHeading] = useState<number | null>(null);
  const [needsPermission, setNeedsPermission] = useState<boolean>(() => {
    const DOE = typeof DeviceOrientationEvent !== 'undefined' ? (DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> }) : null;
    return Boolean(DOE?.requestPermission);
  });

  useEffect(() => {
    const onOrientation = (e: Event) => {
      const evt = e as OrientationWithWebkit;
      if (typeof evt.webkitCompassHeading === 'number' && !Number.isNaN(evt.webkitCompassHeading)) {
        setHeading(evt.webkitCompassHeading);
        setNeedsPermission(false);
      } else if (typeof evt.alpha === 'number' && evt.alpha !== null) {
        setHeading((360 - evt.alpha) % 360);
      }
    };

    window.addEventListener('deviceorientationabsolute', onOrientation, true);
    window.addEventListener('deviceorientation', onOrientation, true);
    return () => {
      window.removeEventListener('deviceorientationabsolute', onOrientation, true);
      window.removeEventListener('deviceorientation', onOrientation, true);
    };
  }, []);

  const requestCompassPermission = async () => {
    const DOE = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> };
    if (!DOE?.requestPermission) return;
    try {
      const res = await DOE.requestPermission();
      if (res === 'granted') setNeedsPermission(false);
    } catch {
      // ignore
    }
  };

  if (!target || !from) {
    return (
      <div className="sh-cut border border-[#B39DFF]/25 bg-[#0B0914]/90 px-3.5 py-2.5 backdrop-blur-xl flex items-center gap-2.5 text-xs text-[#BDB3E6]">
        <Compass className="h-4 w-4 text-[#B39DFF]" />
        <span className="font-mono-num text-[11px]">Awaiting first GPS ping...</span>
      </div>
    );
  }

  const dist = distanceMeters(from, target.coords);
  const bearing = bearingDegrees(from, target.coords);
  const cardinal = compassCardinal(bearing);
  const relativeAngle = heading !== null ? (bearing - heading + 360) % 360 : bearing;
  const ageSec = Math.max(0, Math.floor((now - target.timestamp) / 1000));

  return (
    <div className="sh-cut border border-[#B39DFF]/35 bg-[#0B0914]/92 px-3.5 py-2.5 shadow-2xl backdrop-blur-xl flex items-center gap-3">
      {/* Rotating Compass Dial */}
      <div className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#7C4DFF] bg-[#140E26]">
        <span className="absolute top-0.5 font-mono-num text-[8px] font-bold text-[#BDB3E6]">
          {heading !== null ? '▲' : 'N'}
        </span>
        <div
          className="transition-transform duration-150"
          style={{ transform: `rotate(${relativeAngle}deg)` }}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
            <path d="M12 2L17 19L12 15.5L7 19L12 2Z" fill="#FFFFFF" />
          </svg>
        </div>
      </div>

      {/* Telemetry */}
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <span
            className={`font-mono-num text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 sh-cut-sm ${
              target.isLive ? 'bg-[#7C4DFF] text-white' : 'bg-[#1D1438] text-[#BDB3E6]'
            }`}
          >
            {target.isLive ? 'LIVE PING' : `LAST ${ageSec}s AGO`}
          </span>
          <span className="truncate text-xs font-semibold text-white">{target.label}</span>
        </div>
        <div className="mt-0.5 flex items-baseline gap-2">
          <span className="font-mono-num text-base font-bold text-white">
            {formatDistance(dist)}
          </span>
          <span className="font-mono-num text-[11px] font-bold text-[#B39DFF]">
            {Math.round(bearing)}° {cardinal}
          </span>
        </div>
        {needsPermission && (
          <button
            type="button"
            onClick={requestCompassPermission}
            className="mt-0.5 text-[10px] underline text-[#E9E2FF] cursor-pointer"
          >
            Enable Phone Compass
          </button>
        )}
      </div>
    </div>
  );
};
