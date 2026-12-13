import { useRouter } from "@tanstack/react-router";
import { useContext } from "react";
import { Button, InlineError } from "@folkstead/ui/controls";
import { forgetAccount } from "./account";
import { auth } from "./auth-client";
import { forgetLastCommunity } from "./last-community";
import { clearListMemory } from "./list-memory";
import { flushSession } from "./native";
import { NoticeContext, useAction } from "./state";

/** Signs out of the platform and returns to Sign in, keeping `next` as the destination after the next sign-in. */
export function useSignOut(next?: string) {
  const { pending, status, run } = useAction();
  const router = useRouter();
  const setNotice = useContext(NoticeContext);
  return {
    pending,
    error: status.message,
    signOut: () => void run(async () => {
      const result = await auth.signOut();
      if (result.error) throw new Error("Sign-out failed");
      forgetAccount();
      forgetLastCommunity();
      await flushSession();
      setNotice("");
      clearListMemory();
      router.clearCache();
      await router.navigate({ to: "/sign-in", search: next ? { next } : {}, replace: true });
    }, "We couldn't sign you out. Please try again."),
  };
}

export function SignOut({ next, label = "Sign out", variant = "quiet" }: { next?: string; label?: string; variant?: "quiet" | "secondary" }) {
  const { pending, error, signOut } = useSignOut(next);
  return (
    <div className="stack-tight">
      <Button type="button" variant={variant} pending={pending} onClick={signOut}>{label}</Button>
      <InlineError>{error}</InlineError>
    </div>
  );
}
