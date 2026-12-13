import { useHostedDemo } from "./hosted-demo";

/** Whether the debug links exist in this build, and whether the demo page is one of them. */
export function useDebugLinks() {
  const hosted = useHostedDemo();
  return {
    shown: import.meta.env.DEV || hosted,
    hasDemo: (import.meta.env.DEV && import.meta.env.VITE_FOLKSTEAD_DEMO === true) || hosted,
  };
}

export function DebugLinks({ hasDemo, onSelect }: { hasDemo: boolean; onSelect: () => void }) {
  return (
    <>
      {hasDemo && <a href="/dev/demo" onClick={onSelect}>Local Demo</a>}
      <a href="/dev/inbox" target="_blank" rel="noreferrer" onClick={onSelect}>Local Test Inbox</a>
    </>
  );
}
