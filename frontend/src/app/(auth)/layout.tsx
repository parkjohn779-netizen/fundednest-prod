import { Logo } from "@/components/site/Logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden px-5 py-8 sm:py-10">
      <div className="relative mx-auto w-full max-w-6xl">
        <Logo />
      </div>
      <main className="relative flex flex-1 flex-col items-center justify-center py-10">{children}</main>
    </div>
  );
}
