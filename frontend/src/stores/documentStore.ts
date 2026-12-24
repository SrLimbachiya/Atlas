/** Document store for managing document selection and bulk actions */

import { create } from 'zustand';
import type { Document } from '../lib/types';

interface DocumentState {
  selectedIds: Set<string>;
  selectAll: boolean;
  hoveredId: string | null;

  // Actions
  toggleSelect: (id: string) => void;
  selectAllDocuments: (documents: Document[]) => void;
  clearSelection: () => void;
  setHovered: (id: string | null) => void;
  isSelected: (id: string) => boolean;
  selectedCount: number;
}

export const useDocumentStore = create<DocumentState>((set, get) => ({
  selectedIds: new Set(),
  selectAll: false,
  hoveredId: null,

  toggleSelect: (id) =>
    set((state) => {
      const newSelected = new Set(state.selectedIds);
      if (newSelected.has(id)) {
        newSelected.delete(id);
      } else {
        newSelected.add(id);
      }
      return { selectedIds: newSelected, selectAll: false };
    }),

  selectAllDocuments: (documents) =>
    set({
      selectedIds: new Set(documents.map((d) => d.id)),
      selectAll: true,
    }),

  clearSelection: () => set({ selectedIds: new Set(), selectAll: false }),

  setHovered: (id) => set({ hoveredId: id }),

  isSelected: (id) => get().selectedIds.has(id),

  get selectedCount() {
    return get().selectedIds.size;
  },
}));