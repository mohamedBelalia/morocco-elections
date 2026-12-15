import type { Metadata } from "next";
import Providers from "@/components/Providers";
import Shell from "@/components/Shell";
import "./globals.css";

export const metadata: Metadata = {
  title: "Élections législatives au Maroc — Dashboard",
  description: "Analyse interactive des élections législatives marocaines (données Tafra).",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body>
        <Providers>
          <Shell>{children}</Shell>
        </Providers>
      </body>
    </html>
  );
}
