import { SignUp } from "@clerk/nextjs";

import { LanguageSelector } from "@/components/language-selector";

export default function SignUpPage() {
  return (
    <div className="relative flex min-h-screen items-center justify-center px-4 pt-16 pb-4">
      <LanguageSelector className="absolute top-4 right-4" />
      <SignUp />
    </div>
  );
}
