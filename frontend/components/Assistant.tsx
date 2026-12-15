"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Shortcut to the assistant page, shown on every other page. */
export default function AssistantShortcut() {
  if (usePathname() === "/assistant") return null;
  return (
    <Link className="ask-fab" href="/assistant" aria-label="Poser une question à l'assistant">
      <span aria-hidden>✦</span> Une question ?
    </Link>
  );
}
