import { create } from "zustand";

import type { Sub2ApiUser } from "./sub2api";

export type UserSession = {
    token: string;
    userId: number;
};

type UserStore = {
    user: Sub2ApiUser | null;
    session: UserSession | null;
    setSession: (session: UserSession, user: Sub2ApiUser) => void;
};

export const useUserStore = create<UserStore>()((set) => ({
    user: null,
    session: null,
    setSession: (session, user) => set({ session, user }),
}));
