import { useEffect, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CaretDown } from "@phosphor-icons/react";
import { EASE_OUT } from "@/lib/motion";
import { useUiStore } from "@/stores/useUiStore";

/**
 * En-tête homogène pour chaque section de paramètres.
 */
export function SettingsSectionHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 pb-1">
      <div className="min-w-0">
        <h2 className="text-base font-bold tracking-tight text-foreground">{title}</h2>
        {description && (
          <p className="text-xs text-default-500 mt-0.5 leading-relaxed">{description}</p>
        )}
      </div>
      {action && <div className="flex items-center gap-2 shrink-0">{action}</div>}
    </div>
  );
}

/**
 * Gère le scroll doux et le halo temporaire lorsqu'un réglage est ciblé
 * via la recherche interne ou la Command Palette (Ctrl+K).
 */
export function useSettingHighlight(settingId?: string): boolean {
  const highlightedSettingId = useUiStore((s) => s.highlightedSettingId);
  const clearHighlightedSetting = useUiStore((s) => s.clearHighlightedSetting);
  const isTarget = Boolean(settingId && highlightedSettingId === settingId);

  useEffect(() => {
    if (!isTarget || !settingId) return;
    const el = document.querySelector(`[data-setting-id="${settingId}"]`);
    if (el instanceof HTMLElement) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    const timer = window.setTimeout(() => {
      clearHighlightedSetting();
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [isTarget, settingId, clearHighlightedSetting]);

  return isTarget;
}

/**
 * Ligne de réglage standard (surface-subcard) avec titre, description et contrôle aligné à droite.
 */
export function SettingsRow({
  settingId,
  icon,
  title,
  description,
  control,
  className = "",
}: {
  settingId?: string;
  icon?: ReactNode;
  title: string;
  description?: string;
  control: ReactNode;
  className?: string;
}) {
  const highlighted = useSettingHighlight(settingId);

  return (
    <div
      data-setting-id={settingId}
      className={`surface-subcard rounded-xl px-3.5 py-3 flex items-center justify-between gap-4 transition-shadow duration-300 ${
        highlighted ? "ring-2 ring-primary/70" : ""
      } ${className}`}
    >
      <div className="min-w-0">
        <div className="text-xs font-semibold flex items-center gap-1.5 text-foreground">
          {icon}
          <span className="truncate">{title}</span>
        </div>
        {description && (
          <div className="text-[11px] text-default-500 mt-0.5 leading-snug">
            {description}
          </div>
        )}
      </div>
      <div className="shrink-0">{control}</div>
    </div>
  );
}

/**
 * Bloc repliable fluide (Progressive Disclosure) respectant le design system Gmcl.
 */
export function SettingsCollapsible({
  title,
  subtitle,
  badge,
  defaultOpen = false,
  open: controlledOpen,
  onOpenChange,
  children,
}: {
  title: string;
  subtitle?: string;
  badge?: ReactNode;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}) {
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const isOpen = controlledOpen ?? internalOpen;

  const toggle = () => {
    const next = !isOpen;
    if (controlledOpen === undefined) {
      setInternalOpen(next);
    }
    onOpenChange?.(next);
  };

  return (
    <div className="surface-subcard rounded-xl overflow-hidden">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={isOpen}
        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-content2/40 transition-colors"
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-foreground">{title}</span>
            {badge}
          </div>
          {subtitle && (
            <div className="text-[11px] text-default-500 mt-0.5 truncate">{subtitle}</div>
          )}
        </div>
        <CaretDown
          weight="bold"
          size="0.95em"
          className={`text-default-400 shrink-0 transition-transform duration-200 ${
            isOpen ? "rotate-180" : ""
          }`}
        />
      </button>

      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18, ease: EASE_OUT }}
            className="overflow-hidden"
          >
            <div className="px-3.5 pb-3.5 pt-1 border-t border-divider/40">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
