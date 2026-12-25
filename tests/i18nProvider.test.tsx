import { describe, it, expect } from 'vitest';
import React, { useState } from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { LanguageProvider, useTranslation } from '../utils/i18n';
import { Language } from '../types';

type ContextValue = ReturnType<typeof useTranslation>;

const Consumer: React.FC<{ onContext: (value: ContextValue) => void }> = ({ onContext }) => {
  const context = useTranslation();
  onContext(context);
  return <span>{context.language}</span>;
};

const Harness: React.FC<{ onContext: (value: ContextValue) => void }> = ({ onContext }) => {
  const [count, setCount] = useState(0);
  return (
    <div>
      <button onClick={() => setCount((value) => value + 1)}>rerender-{count}</button>
      <LanguageProvider>
        <Consumer onContext={onContext} />
      </LanguageProvider>
    </div>
  );
};

describe('LanguageProvider stability', () => {
  it('keeps t and provider value stable across unrelated parent re-renders', async () => {
    const contexts: ContextValue[] = [];
    render(<Harness onContext={(value) => contexts.push(value)} />);
    await act(async () => {
      await Promise.resolve();
    });

    const first = contexts[contexts.length - 1];
    fireEvent.click(screen.getByText(/rerender-/));
    const second = contexts[contexts.length - 1];

    expect(second.t).toBe(first.t);
    expect(second).toBe(first);

    await act(async () => {
      first.setLanguage(Language.EN);
    });
    const third = contexts[contexts.length - 1];
    expect(third).not.toBe(first);
    expect(third.t).not.toBe(first.t);
    expect(third.language).toBe(Language.EN);
  });
});
