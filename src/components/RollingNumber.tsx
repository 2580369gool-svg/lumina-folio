import NumberFlow, { NumberFlowGroup, type Format } from '@number-flow/react';
import type { CSSProperties, ReactNode } from 'react';

const IS_TEST_ENV =
  typeof import.meta !== 'undefined' &&
  typeof (import.meta as { env?: { MODE?: string } }).env !== 'undefined' &&
  (import.meta as { env?: { MODE?: string } }).env?.MODE === 'test';

const LUMINA_TRANSFORM_TIMING: EffectTiming = {
  duration: 260,
  easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
};

const LUMINA_SPIN_TIMING: EffectTiming = {
  duration: 260,
  easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
};

const LUMINA_OPACITY_TIMING: EffectTiming = {
  duration: 160,
  easing: 'ease-out',
};

export interface RollingNumberProps {
  value: number;
  format?: Format;
  prefix?: string;
  suffix?: string;
  className?: string;
  style?: CSSProperties;
  /** Disable comma separators by default for photography EXIF / UI counters. */
  useGrouping?: boolean;
  /** Opt out of parent NumberFlowGroup synchronous layout measurements. */
  isolate?: boolean;
}

export function RollingNumber({
  value,
  format,
  prefix,
  suffix,
  className,
  style,
  useGrouping = false,
  isolate = false,
}: RollingNumberProps) {
  const safeValue = Number.isFinite(value) ? value : 0;
  const mergedFormat: Format = {
    useGrouping,
    ...format,
  };

  if (IS_TEST_ENV) {
    const formatted = new Intl.NumberFormat('en-US', mergedFormat).format(safeValue);
    return (
      <>
        {prefix ?? ''}
        {formatted}
        {suffix ?? ''}
      </>
    );
  }

  return (
    <NumberFlow
      value={safeValue}
      locales="en-US"
      format={mergedFormat}
      prefix={prefix}
      suffix={suffix}
      isolate={isolate}
      className={className ? `rolling-num ${className}` : 'rolling-num'}
      style={style}
      transformTiming={LUMINA_TRANSFORM_TIMING}
      spinTiming={LUMINA_SPIN_TIMING}
      opacityTiming={LUMINA_OPACITY_TIMING}
    />
  );
}

export function RollingNumberGroup({ children }: { children: ReactNode }) {
  if (IS_TEST_ENV) return <>{children}</>;
  return <NumberFlowGroup>{children}</NumberFlowGroup>;
}

export interface ParsedShutterToken {
  value: number;
  prefix: string;
  suffix: string;
  maxFractionDigits: number;
}

/**
 * Parses photography shutter strings (e.g. "1/125s", "1/4000s", "0.5s", "2s")
 * into rolling-number segments so the shutter denominator/seconds spin smoothly.
 */
export function parseShutterRolling(raw?: string | null): ParsedShutterToken | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const fracMatch = trimmed.match(/^1\s*\/\s*(\d+)(s)?$/i);
  if (fracMatch) {
    const denom = Number(fracMatch[1]);
    if (Number.isFinite(denom) && denom > 0) {
      return {
        value: denom,
        prefix: '1/',
        suffix: fracMatch[2] ?? '',
        maxFractionDigits: 0,
      };
    }
  }
  const secMatch = trimmed.match(/^(\d+(?:\.\d+)?)(s)?$/i);
  if (secMatch) {
    const secs = Number(secMatch[1]);
    if (Number.isFinite(secs) && secs >= 0) {
      const decPart = secMatch[1].split('.')[1];
      return {
        value: secs,
        prefix: '',
        suffix: secMatch[2] ?? '',
        maxFractionDigits: decPart ? Math.min(2, decPart.length) : 0,
      };
    }
  }
  return null;
}

/**
 * Extracts a clean integer/decimal focal length value from EXIF or formatted focal label (e.g. "23mm").
 */
export function parseFocalRolling(rawLabel?: string | null): { value: number; suffix: string } | null {
  if (!rawLabel) return null;
  const m = rawLabel.trim().match(/^(\d+(?:\.\d+)?)\s*(mm)$/i);
  if (!m) return null;
  const val = Number(m[1]);
  if (!Number.isFinite(val) || val <= 0) return null;
  return { value: val, suffix: m[2].toLowerCase() };
}

export interface FormattedSpeedParts {
  value: number;
  unit: 'MB/s' | 'KB/s';
  fractionDigits: number;
}

export function splitSpeedForRolling(bps?: number): FormattedSpeedParts | null {
  if (!bps || bps <= 0) return null;
  if (bps >= 1024 * 1024) {
    return {
      value: Number((bps / (1024 * 1024)).toFixed(1)),
      unit: 'MB/s',
      fractionDigits: 1,
    };
  }
  return {
    value: Math.max(1, Math.round(bps / 1024)),
    unit: 'KB/s',
    fractionDigits: 0,
  };
}
