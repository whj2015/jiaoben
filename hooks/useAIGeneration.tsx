import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { AIGenerationStatus } from '../types';
import { getAIGenerationStatus } from '../services/backgroundAI';

interface AIGenerationContextType {
  status: AIGenerationStatus;
  setStatus: (status: AIGenerationStatus | ((prev: AIGenerationStatus) => AIGenerationStatus)) => void;
  generatedCode: string;
  setGeneratedCode: (code: string) => void;
}

const AIGenerationContext = createContext<AIGenerationContextType | null>(null);

export const useAIGeneration = () => {
  const context = useContext(AIGenerationContext);
  if (!context) {
    throw new Error('useAIGeneration must be used within AIGenerationProvider');
  }
  return context;
};

/**
 * AI 生成状态与轮询。放在独立模块里，避免 ScriptEditor 反向依赖 App 造成循环依赖。
 */
export const AIGenerationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [status, setStatus] = useState<AIGenerationStatus>({
    isGenerating: false,
    scriptId: null,
    scriptName: '',
    progress: ''
  });
  const [generatedCode, setGeneratedCode] = useState('');
  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    getAIGenerationStatus().then(bgStatus => {
      if (bgStatus.isGenerating || bgStatus.generatedCode) {
        setStatus({
          isGenerating: bgStatus.isGenerating,
          scriptId: bgStatus.scriptId,
          scriptName: bgStatus.scriptName,
          progress: bgStatus.progress,
          progressKey: bgStatus.progressKey,
          progressMeta: bgStatus.progressMeta
        });
        if (bgStatus.generatedCode) {
          setGeneratedCode(bgStatus.generatedCode);
        }
      }
    });
  }, []);

  useEffect(() => {
    if (status.isGenerating && !pollIntervalRef.current) {
      pollIntervalRef.current = setInterval(async () => {
        try {
          const bgStatus = await getAIGenerationStatus();
          setStatus(prev => ({
            ...prev,
            isGenerating: bgStatus.isGenerating,
            progress: bgStatus.progress,
            progressKey: bgStatus.progressKey,
            progressMeta: bgStatus.progressMeta
          }));
          if (bgStatus.generatedCode) {
            setGeneratedCode(bgStatus.generatedCode);
          }
        } catch (e) {
          console.error('[AIGenerationProvider] Poll error:', e);
        }
      }, 1000);
    } else if (!status.isGenerating && pollIntervalRef.current) {
      clearInterval(pollIntervalRef.current);
      pollIntervalRef.current = null;
    }

    return () => {
      if (pollIntervalRef.current) {
        clearInterval(pollIntervalRef.current);
        pollIntervalRef.current = null;
      }
    };
  }, [status.isGenerating]);

  return (
    <AIGenerationContext.Provider value={{ status, setStatus, generatedCode, setGeneratedCode }}>
      {children}
    </AIGenerationContext.Provider>
  );
};
