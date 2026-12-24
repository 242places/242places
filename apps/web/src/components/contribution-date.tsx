"use client";

import * as Popover from "@radix-ui/react-popover";
import { CalendarDays } from "lucide-react";
import { useState } from "react";
import { DayPicker } from "react-day-picker";
import { enUS, fr } from "react-day-picker/locale";
import { text, type Locale } from "@/lib/i18n";
import { Button } from "./ui/button";

export function ContributionDate({ id, locale, value, onChange }: {
  id: string;
  locale: Locale;
  value: string;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const selected = value ? new Date(value + "T12:00:00") : undefined;

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button id={id} type="button" variant="outline" className="min-h-11 justify-start">
          <CalendarDays aria-hidden="true" />
          {selected ? new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(selected)
            : text(locale, "Choisir une date", "Choose a date")}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content aria-label={text(locale, "Calendrier", "Calendar")} align="start" sideOffset={6}
          className="contribution-calendar z-50 rounded-md border border-input bg-background p-3 shadow-md">
          <DayPicker autoFocus mode="single" selected={selected} defaultMonth={selected}
            locale={locale === "fr" ? fr : enUS} onSelect={(day) => {
              onChange(day ? [
                day.getFullYear(),
                String(day.getMonth() + 1).padStart(2, "0"),
                String(day.getDate()).padStart(2, "0"),
              ].join("-") : "");
              setOpen(false);
            }}
          />
          {selected && <Button type="button" variant="ghost" onClick={() => {
            onChange("");
            setOpen(false);
          }}>{text(locale, "Effacer la date", "Clear date")}</Button>}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
