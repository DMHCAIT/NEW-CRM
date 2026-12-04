import type { Metadata } from "next";
import "./globals.css";
import "./modules.css";
import { AppShell } from "@/components/app-shell";
import { getCurrentUser } from "@/lib/server/auth";

export const metadata: Metadata = {
  title: "IBMP CRM",
  description: "Role-aware lead management for admissions teams.",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const user = await getCurrentUser();
  return (
    <html lang="en">
      <body>
        <AppShell user={user}>{children}</AppShell>
      </body>
    </html>
  );
}
