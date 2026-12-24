/** Chat store for managing messages and streaming state */

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { Message, Citation } from '../lib/types';
import { generateId } from '../lib/utils';

interface ChatState {
  messages: Message[];
  isStreaming: boolean;
  currentStreamingContent: string;
  currentCitations: Citation[];
  streamingError: string | null;

  // Actions
  addMessage: (message: Omit<Message, 'id' | 'createdAt'>) => Message;
  updateMessage: (id: string, updates: Partial<Message>) => void;
  deleteMessage: (id: string) => void;
  clearMessages: () => void;
  setStreaming: (isStreaming: boolean) => void;
  appendStreamingContent: (content: string) => void;
  setStreamingContent: (content: string) => void;
  setCitations: (citations: Citation[]) => void;
  setStreamingError: (error: string | null) => void;
  retryLastMessage: () => void;
}

const MAX_MESSAGES = 50;

export const useChatStore = create<ChatState>()(
  persist(
    (set, get) => ({
      messages: [],
      isStreaming: false,
      currentStreamingContent: '',
      currentCitations: [],
      streamingError: null,

      addMessage: (message) => {
        const newMessage: Message = {
          ...message,
          id: generateId(),
          createdAt: new Date().toISOString(),
        };
        set((state) => ({
          messages: [...state.messages.slice(-MAX_MESSAGES + 1), newMessage],
        }));
        return newMessage;
      },

      updateMessage: (id, updates) => {
        set((state) => ({
          messages: state.messages.map((msg) =>
            msg.id === id ? { ...msg, ...updates } : msg
          ),
        }));
      },

      deleteMessage: (id) => {
        set((state) => ({
          messages: state.messages.filter((msg) => msg.id !== id),
        }));
      },

      clearMessages: () => {
        set({ messages: [] });
      },

      setStreaming: (isStreaming) => {
        set({ isStreaming });
        if (!isStreaming) {
          set({ currentStreamingContent: '', currentCitations: [], streamingError: null });
        }
      },

      appendStreamingContent: (content) => {
        set((state) => ({
          currentStreamingContent: state.currentStreamingContent + content,
        }));
      },

      setStreamingContent: (content) => {
        set({ currentStreamingContent: content });
      },

      setCitations: (citations) => {
        set({ currentCitations: citations });
      },

      setStreamingError: (error) => {
        set({ streamingError: error });
      },

      retryLastMessage: () => {
        const { messages } = get();
        const lastUserMessage = [...messages].reverse().find((m) => m.role === 'user');
        if (lastUserMessage) {
          // Remove any assistant messages after the last user message
          const lastUserIndex = messages.findIndex((m) => m.id === lastUserMessage.id);
          set({
            messages: messages.slice(0, lastUserIndex + 1),
          });
        }
      },
    }),
    {
      name: 'rag-chat-store',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        messages: state.messages,
      }),
    }
  )
);