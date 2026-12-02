import { cn } from "@/utils/cn";

export function GameboxLogo({ label, className }: { label?: string; className: string }) {
  return (
    <span
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={!label}
      className={cn("inline-block shrink-0 bg-(image:--gamebox-logo) bg-contain bg-center bg-no-repeat", className)}
    />
  );
}
