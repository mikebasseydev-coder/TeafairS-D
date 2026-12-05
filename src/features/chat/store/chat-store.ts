// useChatStore (Spec B §5; B5): the composer's drafts per room and the room
// that is open, persisted in the active tenant's encrypted MMKV instance so
// a half-written message survives a restart and never shows under another
// tenant. Messages themselves are never stored here: the server's copy is
// read live, and a message waiting to send lives in the offline queue.
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { createBindableStorage } from "@/shared/storage/bindable-storage";
import { registerReset } from "@/shared/storage/reset-registry";
import type { ChannelKind } from "../services/chat-reply";

export const chatStorage = createBindableStorage();

export type OpenRoom = { id: string; title: string; kind: ChannelKind; canPost: boolean };

type ChatState = {
  drafts: Record<string, string>;
  open: OpenRoom | null;
  boundTo: string | null;
  setDraft: (channelId: string, text: string) => void;
  clearDraft: (channelId: string) => void;
  setOpen: (room: OpenRoom | null) => void;
  markBound: (ns: string | null) => void;
};

export const useChatStore = create<ChatState>()(
  persist(
    (set) => ({
      drafts: {},
      open: null,
      boundTo: null,
      setDraft: (id, text) => set((s) => (s.drafts[id] === text ? s : { drafts: { ...s.drafts, [id]: text } })),
      clearDraft: (id) =>
        set((s) => {
          if (!(id in s.drafts)) return s;
          const { [id]: _gone, ...rest } = s.drafts;
          return { drafts: rest };
        }),
      setOpen: (open) => set({ open }),
      markBound: (boundTo) => set({ boundTo }),
    }),
    {
      name: "chat.composer",
      storage: createJSONStorage(() => chatStorage.storage),
      partialize: (s) => ({ drafts: s.drafts, open: s.open }),
      skipHydration: true,
    },
  ),
);

export const selectDraft = (channelId: string | null) => (s: ChatState) => (channelId ? (s.drafts[channelId] ?? "") : "");

// Detach first: the tenant's drafts stay in its own namespace.
registerReset("tenant", "chat.composer", () => {
  chatStorage.unbind();
  useChatStore.setState({ drafts: {}, open: null, boundTo: null });
});
