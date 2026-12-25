import { describe, it, expect } from 'vitest';
import { formatTimestamp } from '../utils/helpers';
import { Language } from '../types';

const OPTIONS: Intl.DateTimeFormatOptions = {
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit'
};

describe('formatTimestamp', () => {
  it('returns placeholder for empty timestamp', () => {
    expect(formatTimestamp(0, Language.EN)).toBe('--/--');
  });

  it('formats timestamp according to the selected language locale', () => {
    const timestamp = new Date(2025, 0, 2, 15, 4).getTime();
    expect(formatTimestamp(timestamp, Language.EN)).toBe(new Date(timestamp).toLocaleString('en-US', OPTIONS));
    expect(formatTimestamp(timestamp, Language.ZH_CN)).toBe(new Date(timestamp).toLocaleString('zh-CN', OPTIONS));
    expect(formatTimestamp(timestamp, Language.JA)).toBe(new Date(timestamp).toLocaleString('ja-JP', OPTIONS));
    expect(formatTimestamp(timestamp, Language.ES)).toBe(new Date(timestamp).toLocaleString('es-ES', OPTIONS));
  });
});
