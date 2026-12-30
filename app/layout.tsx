import type { Metadata } from "next";
import { Providers } from "./providers";
import "./style.css";
export const metadata: Metadata = {
  title: "LendLoop · Borrow nearby",
  description: "Borrow what you need. Lend what you don’t.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
