import { AnvilRoot } from "anvilui";
import "anvilui/styles.css";
import "@/styles/globals.css";
import type { AppProps } from "next/app";
import { AppShell } from "@/components/AppShell";
import type { PublicUser } from "@/lib/users";
import { darkTheme, lightTheme } from "@/theme";

export default function App({ Component, pageProps }: AppProps<{ user?: PublicUser }>) {
  const page = <Component {...pageProps} />;
  return (
    <AnvilRoot
      defaultColorMode="system"
      storageKey="color-mode"
      className="app-root"
      lightTheme={lightTheme}
      darkTheme={darkTheme}
    >
      {/* Logged-in pages get their user from requireUser. Rendered here rather
          than in each page so the sidebar stays mounted between them. */}
      {pageProps.user ? <AppShell user={pageProps.user}>{page}</AppShell> : page}
    </AnvilRoot>
  );
}
