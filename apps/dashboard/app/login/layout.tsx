/**
 * Login sayfası için minimal layout – Navigation ve AlertsSidebar olmadan render edilir.
 * Root layout'tan (ThirdwebProvider, QueryProvider) devralır.
 *
 * Suspense: LoginPage içinde useSearchParams() kullanıldığından gerekli.
 */
import { Suspense } from "react";
import { ThirdwebProvider } from "thirdweb/react";

export default function LoginLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense fallback={null}>
      <ThirdwebProvider>{children}</ThirdwebProvider>
    </Suspense>
  );
}
