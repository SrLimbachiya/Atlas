/** Config store for managing model & RAG-Anything parameters */

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { Config } from '../lib/types';

interface ConfigState {
  config: Config;
  setConfig: (config: Partial<Config>) => void;
  resetConfig: () => void;
}

const defaultConfig: Config = {
  embeddingModel: 'text-embedding-3-small',
  generationModel: 'gpt-4o-mini',
  rerankerModel: 'cross-encoder/ms-marco-MiniLM-L-6-v2',
  topK: 10,
  rerankTopK: 5,
  similarityThreshold: 0.0,
  temperature: 0.1,
  maxTokens: 1000,
  streamEnabled: true,
  parserType: 'mineru',
  parseMethod: 'auto',
  enableImageProcessing: true,
  enableTableProcessing: true,
  enableEquationProcessing: true,
  enableAudioProcessing: false,
  enableVideoProcessing: false,
  mergeContinuedTables: false,
  enableKnowledgeGraph: true,
  contextWindow: 1,
  maxContextTokens: 2000,
};

export const useConfigStore = create<ConfigState>()(
  persist(
    (set) => ({
      config: defaultConfig,
      setConfig: (updates) =>
        set((state) => ({
          config: { ...state.config, ...updates },
        })),
      resetConfig: () => set({ config: defaultConfig }),
    }),
    {
      name: 'atlas-config-store',
      storage: createJSONStorage(() => localStorage),
    }
  )
);
