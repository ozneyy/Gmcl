import { useState } from "react";
import { ArrowCounterClockwise, SlidersHorizontal } from "@phosphor-icons/react";
import { Button } from "@heroui/react";
import { getColorTheme } from "@/lib/themes";
import {
  getThemeOverrideKey,
  hslStringToHex,
  normalizeHex,
  resolveThemeTokens,
  rgbStringToHex,
  type CustomThemeField,
} from "@/lib/themeColorUtils";
import { useUiStore } from "@/stores/useUiStore";

interface ColorRowProps {
  label: string;
  hint: string;
  value: string;
  isModified: boolean;
  onChange: (hex: string) => void;
  onReset: () => void;
}

function ColorRow({
  label,
  hint,
  value,
  isModified,
  onChange,
  onReset,
}: ColorRowProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const displayValue = draft ?? value;

  return (
    <div className="surface-subcard rounded-xl p-2.5 flex items-center justify-between gap-2.5">
      <div className="flex items-center gap-2.5 min-w-0">
        <label className="relative w-7 h-7 rounded-lg overflow-hidden shrink-0 cursor-pointer ring-1 ring-white/15 shadow-sm">
          <input
            type="color"
            value={normalizeHex(value) ?? "#6c8db0"}
            onChange={(e) => {
              setDraft(null);
              onChange(e.target.value.toLowerCase());
            }}
            aria-label={label}
            className="absolute -inset-2 w-11 h-11 cursor-pointer border-0 p-0 bg-transparent"
          />
        </label>
        <div className="min-w-0">
          <div className="text-xs font-semibold text-foreground truncate">
            {label}
          </div>
          <div className="text-[10px] text-default-500 truncate">{hint}</div>
        </div>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <input
          type="text"
          value={displayValue}
          onChange={(e) => {
            const raw = e.target.value;
            setDraft(raw);
            const normalized = normalizeHex(raw);
            if (normalized) {
              onChange(normalized);
            }
          }}
          onBlur={() => setDraft(null)}
          spellCheck={false}
          maxLength={7}
          className="w-[70px] rounded-md bg-content2 px-1.5 py-1 text-[11px] font-mono text-foreground text-center outline-none focus:ring-1 focus:ring-primary"
        />
        {isModified && (
          <button
            type="button"
            onClick={() => {
              setDraft(null);
              onReset();
            }}
            title="Réinitialiser"
            className="w-6 h-6 rounded-md flex items-center justify-center text-default-400 hover:text-foreground hover:bg-content2 transition-colors"
          >
            <ArrowCounterClockwise size={12} weight="bold" />
          </button>
        )}
      </div>
    </div>
  );
}

export function ThemeColorEditor({ accentIconClass }: { accentIconClass: string }) {
  const [open, setOpen] = useState(false);
  const {
    theme,
    colorTheme,
    customThemeOverrides,
    setCustomThemeColor,
    resetCustomThemeColors,
    locale,
  } = useUiStore();

  const isFr = locale === "fr";
  const themeDef = getColorTheme(colorTheme);
  const key = getThemeOverrideKey(colorTheme, theme);
  const override = customThemeOverrides[key];
  const resolved = resolveThemeTokens(themeDef, theme, override);
  const hasOverrides = Boolean(override && Object.keys(override).length > 0);

  const fields: Array<{
    field: CustomThemeField;
    label: string;
    hint: string;
    value: string;
  }> = [
    {
      field: "primary",
      label: isFr ? "Action (C1)" : "Action (C1)",
      hint: isFr ? "Boutons, onglet & nav active" : "Buttons, active tab & nav",
      value: override?.primary ?? hslStringToHex(resolved.primaryHsl),
    },
    {
      field: "icon",
      label: isFr ? "Icônes (C2)" : "Icons (C2)",
      hint: isFr ? "Icônes & accents de structure" : "Icons & structural accents",
      value: override?.icon ?? resolved.iconHex,
    },
    {
      field: "tertiary",
      label: isFr ? "Signal (C3)" : "Signal (C3)",
      hint: isFr ? "Badges, scrollbar & télémétrie" : "Badges, scrollbar & telemetry",
      value: override?.tertiary ?? resolved.tertiaryHex ?? resolved.iconHex,
    },
    {
      field: "bg",
      label: isFr ? "Fond (Canvas)" : "Background",
      hint: isFr ? "Arrière-plan principal" : "Main workspace background",
      value: override?.bg ?? rgbStringToHex(resolved.bgRgb),
    },
    {
      field: "card",
      label: isFr ? "Cartes" : "Cards",
      hint: isFr ? "Surface plate des blocs" : "Flat card surface color",
      value:
        override?.card ??
        (resolved.cardBottom.startsWith("#") ? resolved.cardBottom : "#141820"),
    },
  ];

  return (
    <div className="pt-2 border-t border-divider/60 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex items-center gap-2 text-xs font-semibold text-foreground hover:opacity-85 transition-opacity"
        >
          <SlidersHorizontal weight="bold" size="1.05em" className={accentIconClass} />
          <span>
            {isFr
              ? `Personnaliser « ${themeDef.name} » (${theme === "dark" ? "Sombre" : "Clair"})`
              : `Customize "${themeDef.name}" (${theme === "dark" ? "Dark" : "Light"})`}
          </span>
          {hasOverrides && (
            <span className="w-1.5 h-1.5 rounded-full gmcl-tertiary-dot" />
          )}
        </button>

        <div className="flex items-center gap-1.5">
          {hasOverrides && (
            <Button
              size="sm"
              variant="flat"
              onPress={() => resetCustomThemeColors(colorTheme, theme)}
              startContent={<ArrowCounterClockwise size={12} weight="bold" />}
              className="h-6 min-w-0 px-2 text-[11px]"
            >
              {isFr ? "Réinitialiser" : "Reset"}
            </Button>
          )}
          <Button
            size="sm"
            variant="flat"
            onPress={() => setOpen((v) => !v)}
            className="h-6 min-w-0 px-2.5 text-[11px]"
          >
            {open ? (isFr ? "Masquer" : "Hide") : isFr ? "Modifier" : "Edit"}
          </Button>
        </div>
      </div>

      {open && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {fields.map((f) => (
            <ColorRow
              key={`${key}-${f.field}`}
              label={f.label}
              hint={f.hint}
              value={f.value}
              isModified={Boolean(override?.[f.field])}
              onChange={(hex) =>
                setCustomThemeColor(colorTheme, theme, f.field, hex)
              }
              onReset={() =>
                setCustomThemeColor(colorTheme, theme, f.field, undefined)
              }
            />
          ))}
        </div>
      )}
    </div>
  );
}
