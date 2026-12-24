"use client";

import * as Primitive from "@radix-ui/react-checkbox";
import { Check } from "lucide-react";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export function Checkbox({ className, ...props }: ComponentProps<typeof Primitive.Root>) {
  return (
    <Primitive.Root className={cn(
      "mt-0.5 size-6 shrink-0 rounded-md border border-input bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground",
      className,
    )} {...props}>
      <Primitive.Indicator className="flex items-center justify-center">
        <Check className="size-4" />
      </Primitive.Indicator>
    </Primitive.Root>
  );
}
