import { createContext, useContext } from "react";
import type { AdminRole } from "./admin-rbac";

export type AdminSession = { user_id: string; role: AdminRole; name: string };

export const AdminSessionContext = createContext<AdminSession | null>(null);

export function useAdminSession() {
  const session = useContext(AdminSessionContext);
  if (!session) throw new Error("Admin session is unavailable");
  return session;
}
