import type { Metadata } from "next";
import "./ui.css";

export const metadata: Metadata = {
  title: "Auditoria TI - Versão 1.12.1",
  description: "Auditoria de computadores — aplicativo interno.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
