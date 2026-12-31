"use client";
import { ThemeProvider } from "./theme-provider";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, useEffect } from "react";
import { usePathname } from "next/navigation";
export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { staleTime: 300000, retry: 1 } },
      }),
  );
  const path = usePathname();
  useEffect(() => {
    if (
      typeof matchMedia !== "function" ||
      typeof IntersectionObserver === "undefined" ||
      typeof Element.prototype.animate !== "function" ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const observer = new IntersectionObserver(
      (entries) =>
        entries.forEach((e) => {
          if (e.isIntersecting) {
            // Streamed sections may still be hydrating. Animate without changing their HTML.
            e.target.animate(
              [{opacity: 0.35, transform: "translateY(16px)"}, {opacity: 1, transform: "none"}],
              {duration: 580, easing: "cubic-bezier(0.16, 1, 0.3, 1)"},
            );
            observer.unobserve(e.target);
          }
        }),
      { threshold: 0.12 },
    );
    const registered = new WeakSet<Element>();
    const register = () => document.querySelectorAll("[data-reveal]").forEach((el) => {
      if (registered.has(el)) return;
      registered.add(el);
      observer.observe(el);
    });
    register();
    // Server-streamed sections can arrive after the route's initial effect.
    const mutations = new MutationObserver(register);
    mutations.observe(document.getElementById("main") ?? document.body, { childList: true, subtree: true });
    return () => { mutations.disconnect(); observer.disconnect(); };

  }, [path]);
  return (
    <QueryClientProvider client={client}>
      <ThemeProvider>{children}</ThemeProvider>
    </QueryClientProvider>
  );
}
