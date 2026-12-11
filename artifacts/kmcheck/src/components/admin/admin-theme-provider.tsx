import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useAuth } from "@/lib/auth-context";
import { staffRoleFromUser, type StaffRole } from "@/lib/admin-staff";
import {
  ADMIN_THEMES,
  ensureAdminThemeFonts,
  isAdminThemeId,
  readStoredAdminTheme,
  resolveAdminThemeForRole,
  themesForRole,
  writeStoredAdminTheme,
  type AdminThemeId,
  type AdminThemeMeta,
} from "@/lib/admin-theme";

type AdminThemeContextValue = {
  themeId: AdminThemeId;
  theme: AdminThemeMeta;
  themes: AdminThemeMeta[];
  role: StaffRole | null;
  canChangeTheme: boolean;
  setThemeId: (id: AdminThemeId) => void;
};

const AdminThemeContext = createContext<AdminThemeContextValue | null>(null);

export function AdminThemeProvider({ children }: { children: ReactNode }) {
  const { user, isLoaded } = useAuth();
  const role = staffRoleFromUser(user);
  const [storedThemeId, setStoredThemeId] = useState<AdminThemeId>(() => readStoredAdminTheme());

  const themeId = useMemo(
    () => resolveAdminThemeForRole(isLoaded ? role : null, storedThemeId),
    [isLoaded, role, storedThemeId],
  );

  useEffect(() => {
    ensureAdminThemeFonts(themeId);
  }, [themeId]);

  const setThemeId = useCallback((id: AdminThemeId) => {
    if (!isAdminThemeId(id)) return;
    // Editors are locked to Bloom — do not persist or switch.
    if (staffRoleFromUser(user) === "editor") return;
    setStoredThemeId(id);
    writeStoredAdminTheme(id);
    ensureAdminThemeFonts(id);
  }, [user]);

  const value = useMemo<AdminThemeContextValue>(() => {
    const theme = ADMIN_THEMES.find((t) => t.id === themeId) ?? ADMIN_THEMES[0]!;
    const canChangeTheme = role === "admin";
    return {
      themeId,
      theme,
      themes: themesForRole(role),
      role,
      canChangeTheme,
      setThemeId,
    };
  }, [themeId, role, setThemeId]);

  return (
    <AdminThemeContext.Provider value={value}>
      {children}
    </AdminThemeContext.Provider>
  );
}

/** Apply admin theme flag on <html> while the admin shell is mounted.
 *  Design tokens live on `.admin-shell` only — never rewrite global page colors.
 */
export function useAdminThemeDocumentSync(enabled: boolean) {
  const { themeId } = useAdminTheme();

  // Keep class/attribute in sync without remove→add flash when themeId changes.
  useEffect(() => {
    const root = document.documentElement;
    if (!enabled) {
      root.classList.remove("admin-theme-active");
      root.removeAttribute("data-admin-theme");
      return;
    }
    root.classList.add("admin-theme-active");
    root.setAttribute("data-admin-theme", themeId);
  }, [enabled, themeId]);

  // Cleanup only when leaving admin (enabled flips false / unmount).
  useEffect(() => {
    if (!enabled) return;
    const root = document.documentElement;
    return () => {
      root.classList.remove("admin-theme-active");
      root.removeAttribute("data-admin-theme");
    };
  }, [enabled]);
}

export function useAdminTheme(): AdminThemeContextValue {
  const ctx = useContext(AdminThemeContext);
  if (!ctx) {
    throw new Error("useAdminTheme must be used within AdminThemeProvider");
  }
  return ctx;
}
