import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  loading: boolean;
  signOut: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  session: null,
  loading: true,
  signOut: async () => {},
  refreshSession: async () => {},
});

function hasSupabaseBrowserConfig(): boolean {
  return Boolean(
    import.meta.env["VITE_SUPABASE_URL"] && import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"],
  );
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshSession = useCallback(async () => {
    if (!hasSupabaseBrowserConfig()) {
      setLoading(false);
      return;
    }
    try {
      const { data } = await supabase.auth.getSession();
      setSession(data.session ?? null);
    } catch {
      setSession(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!hasSupabaseBrowserConfig()) {
      setLoading(false);
      return;
    }

    let mounted = true;
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const authHashType = hashParams.get("type");
    const hasAccessToken = hashParams.has("access_token");

    void supabase.auth
      .getSession()
      .then(({ data }) => {
        if (mounted) {
          setSession(data.session ?? null);
          setLoading(false);
          if (hasAccessToken && data.session) {
            window.history.replaceState(
              null,
              "",
              window.location.pathname + window.location.search,
            );
            if (authHashType === "recovery" && window.location.pathname !== "/reset-password") {
              window.history.replaceState(null, "", "/reset-password");
              window.dispatchEvent(new PopStateEvent("popstate"));
            } else if (authHashType === "signup" && window.location.pathname === "/") {
              window.history.replaceState(null, "", "/dashboard");
              window.dispatchEvent(new PopStateEvent("popstate"));
            }
          }
        }
      })
      .catch(() => {
        if (mounted) {
          setSession(null);
          setLoading(false);
        }
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (mounted) {
        setSession(nextSession ?? null);
        setLoading(false);
        if (event === "PASSWORD_RECOVERY" && window.location.pathname !== "/reset-password") {
          window.history.replaceState(null, "", "/reset-password");
          window.dispatchEvent(new PopStateEvent("popstate"));
        }
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const signOut = useCallback(async () => {
    if (!hasSupabaseBrowserConfig()) return;
    await supabase.auth.signOut();
    setSession(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user: session?.user ?? null,
        session,
        loading,
        signOut,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
