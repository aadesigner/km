import { describe, expect, it } from "vitest";
import {
  ADMIN_THEMES,
  EDITOR_ADMIN_THEME_ID,
  resolveAdminThemeForRole,
  themesForRole,
} from "./admin-theme";

describe("admin theme role helpers", () => {
  it("locks editors to Bloom", () => {
    expect(EDITOR_ADMIN_THEME_ID).toBe("bloom");
    expect(resolveAdminThemeForRole("editor", "studio")).toBe("bloom");
    expect(resolveAdminThemeForRole("editor", "orbit")).toBe("bloom");
    expect(themesForRole("editor").map((t) => t.id)).toEqual(["bloom"]);
  });

  it("lets admins keep any stored theme", () => {
    expect(resolveAdminThemeForRole("admin", "orbit")).toBe("orbit");
    expect(resolveAdminThemeForRole("admin", "bloom")).toBe("bloom");
    expect(resolveAdminThemeForRole("admin", "studio")).toBe("studio");
    expect(themesForRole("admin")).toHaveLength(ADMIN_THEMES.length);
  });

  it("falls back to stored theme when role is unknown", () => {
    expect(resolveAdminThemeForRole(null, "orbit")).toBe("orbit");
    expect(themesForRole(null)).toHaveLength(ADMIN_THEMES.length);
  });
});
