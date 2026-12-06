import { Link, Outlet, createRootRoute, createRoute, createRouter, redirect } from "@tanstack/react-router";
import { AuthPage } from "./routes/auth";

function Shell() {
  return (
    <div className="shell">
      <header className="topbar"><Link to="/" className="brand">folkstead</Link></header>
      <main><Outlet /></main>
    </div>
  );
}

function nextSearch(search: Record<string, unknown>): { next?: string } {
  const next = search.next;
  return typeof next === "string" && /^\/(?:communities(?:\/new)?|invitations\/[a-zA-Z0-9_-]+)$/.test(next)
    ? { next }
    : {};
}

export const root = createRootRoute({ component: Shell });
const index = createRoute({ getParentRoute: () => root, path: "/", beforeLoad: () => { redirect({ to: "/communities", throw: true }); } });
const signIn = createRoute({
  getParentRoute: () => root,
  path: "/sign-in",
  validateSearch: nextSearch,
  component: function SignIn() {
    return <AuthPage mode="signin" next={signIn.useSearch().next} />;
  },
});
const signUp = createRoute({
  getParentRoute: () => root,
  path: "/sign-up",
  validateSearch: nextSearch,
  component: function SignUp() {
    return <AuthPage mode="signup" next={signUp.useSearch().next} />;
  },
});
const forgotPassword = createRoute({
  getParentRoute: () => root,
  path: "/forgot-password",
  component: () => <AuthPage mode="recover" />,
});
const resetPassword = createRoute({
  getParentRoute: () => root,
  path: "/reset-password",
  validateSearch: (search: Record<string, unknown>): { token?: string } => typeof search.token === "string" ? { token: search.token } : {},
  component: function ResetPassword() {
    return <AuthPage mode="reset" token={resetPassword.useSearch().token} />;
  },
});
const communities = createRoute({
  getParentRoute: () => root,
  path: "/communities",
  beforeLoad: async () => {
    const response = await fetch("/api/session");
    if (response.status === 401) redirect({ to: "/sign-in", throw: true });
    if (!response.ok) throw new Error("Folkstead is temporarily unavailable.");
  },
  component: () => <h1>Your communities</h1>,
});

export const router = createRouter({ routeTree: root.addChildren([index, signIn, signUp, forgotPassword, resetPassword, communities]) });

declare module "@tanstack/react-router" {
  interface Register { router: typeof router }
}
