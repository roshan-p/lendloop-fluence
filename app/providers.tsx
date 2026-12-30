"use client";
import { ClerkProvider, useAuth } from "@clerk/nextjs";
import { ConvexReactClient } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import { useState } from "react";
export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(() =>
    process.env.NEXT_PUBLIC_CONVEX_URL
      ? new ConvexReactClient(process.env.NEXT_PUBLIC_CONVEX_URL)
      : null,
  );
  if (!client || !process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY)
    return (
      <main className="setup">
        <h1>LendLoop</h1>
        <p>Borrow what you need. Lend what you don’t.</p>
        <h2>Connect your development services</h2>
        <p>
          Follow the README to configure Clerk and Convex. No demo account or
          sample personal information is exposed.
        </p>
      </main>
    );
  return (
    <ClerkProvider>
      <ConvexProviderWithClerk client={client} useAuth={useAuth}>
        {children}
      </ConvexProviderWithClerk>
    </ClerkProvider>
  );
}
