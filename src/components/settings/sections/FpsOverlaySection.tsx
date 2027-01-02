import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Button, Card, CardBody, Switch } from "@heroui/react";
import { Gauge, ShieldCheck } from "@phosphor-icons/react";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useAppStore } from "@/stores/useAppStore";
import { useTranslation } from "@/lib/i18n";
import { EASE_OUT } from "@/lib/motion";
import {
  nativeFpsGetStatus,
  nativeFpsGrantEtwPermission,
  nativeFpsPreviewOverlay,
  type FpsMonitorStatus,
} from "@/services/tauriBridge";
import {
  SettingsCollapsible,
  SettingsRow,
  SettingsSectionHeader,
  useSettingHighlight,
} from "@/components/settings/SettingsPrimitives";
import type {
  FpsOverlayFontSize,
  FpsOverlayMode,
  FpsOverlayPosition,
  FpsOverlayScope,
  FpsOverlaySettings,
} from "@/types/gmcl";

const FPS_COLOR_PRESETS = [
  { hex: "#74f058", label: "Steam" },
  { hex: "#f2f4f8", label: "Blanc" },
  { hex: "#facc15", label: "Jaune" },
  { hex: "#38bdf8", label: "Cyan" },
  { hex: "#fb923c", label: "Orange" },
  { hex: "#fb7185", label: "Corail" },
] as const;

export function FpsOverlaySection({
  accentIconClass,
  fpsStatus,
  onFpsStatusChange,
}: {
  accentIconClass: string;
  fpsStatus: FpsMonitorStatus | null;
  onFpsStatusChange: (status: FpsMonitorStatus | null) => void;
}) {
  const { settings, updateSettings } = useAppStore();
  const { t } = useTranslation();
  const [etwFeedback, setEtwFeedback] = useState<string | null>(null);
  const [grantingEtw, setGrantingEtw] = useState(false);

  const scopeHighlighted = useSettingHighlight("overlay.scope");
  const appearanceHighlighted = useSettingHighlight("overlay.appearance");

  const fpsCfg: FpsOverlaySettings = settings.fpsOverlay;
  const patchFpsOverlay = (patch: Partial<FpsOverlaySettings>) => {
    updateSettings({ fpsOverlay: { ...fpsCfg, ...patch } });
  };

  return (
    <div className="space-y-4">
      <SettingsSectionHeader
        title={t("settings.section.overlay")}
        description={t("settings.overlay.desc")}
        action={
          <>
            {fpsStatus && (
              <StatusBadge
                tone={
                  fpsStatus.presentmonFound && fpsStatus.hasEtwPermission
                    ? "success"
                    : "warning"
                }
              >
                {!fpsStatus.presentmonFound
                  ? "PresentMon ?"
                  : fpsStatus.hasEtwPermission
                    ? t("settings.overlay.etwReady")
                    : t("settings.overlay.etwMissing")}
              </StatusBadge>
            )}
            <Button
              size="sm"
              variant="flat"
              className="text-xs font-medium"
              onPress={() => void nativeFpsPreviewOverlay()}
            >
              {t("settings.overlay.preview")}
            </Button>
          </>
        }
      />

      <Card shadow="none" className="surface-card">
        <CardBody className="p-4 space-y-4">
          {/* Alerte permissions ETW si non configurées */}
          {fpsStatus && !fpsStatus.presentmonFound && (
            <div className="rounded-xl p-3 bg-danger/10 text-danger text-xs">
              {t("settings.overlay.binaryMissing")}
            </div>
          )}

          {fpsStatus && fpsStatus.presentmonFound && !fpsStatus.hasEtwPermission && (
            <div className="surface-subcard rounded-xl p-3 flex flex-wrap items-center justify-between gap-3 border border-warning/30">
              <div className="space-y-0.5 flex-1 min-w-[220px]">
                <div className="text-xs font-semibold flex items-center gap-1.5 text-warning">
                  <ShieldCheck weight="fill" size="1.1em" />
                  {t("settings.overlay.etwMissing")}
                </div>
                <p className="text-[11px] text-default-500">
                  {t("settings.overlay.etwMissingDesc")}
                </p>
              </div>
              <Button
                size="sm"
                color="warning"
                variant="flat"
                isLoading={grantingEtw}
                className="text-xs font-semibold"
                onPress={async () => {
                  setGrantingEtw(true);
                  setEtwFeedback(null);
                  try {
                    const msg = await nativeFpsGrantEtwPermission();
                    setEtwFeedback(msg);
                    const st = await nativeFpsGetStatus();
                    if (st) onFpsStatusChange(st);
                  } catch (err) {
                    setEtwFeedback(String(err));
                  } finally {
                    setGrantingEtw(false);
                  }
                }}
              >
                {t("settings.overlay.etwGrant")}
              </Button>
            </div>
          )}

          {etwFeedback && (
            <div className="rounded-xl p-2.5 bg-content2/80 text-[11px] text-default-600">
              {etwFeedback}
            </div>
          )}

          {/* Activation principale */}
          <SettingsRow
            settingId="overlay.enable"
            icon={<Gauge weight="fill" size="1.1em" className={accentIconClass} />}
            title={t("settings.overlay.enable.title")}
            description={t("settings.overlay.enable.desc")}
            control={
              <Switch
                size="sm"
                isSelected={fpsCfg.enabled}
                onValueChange={(v) => patchFpsOverlay({ enabled: v })}
                aria-label={t("settings.overlay.enable.title")}
              />
            }
          />

          {/* Divulgation progressive : contrôles détaillés visibles quand activé */}
          <AnimatePresence initial={false}>
            {fpsCfg.enabled && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.2, ease: EASE_OUT }}
                className="overflow-hidden"
              >
                <div className="space-y-4 pt-1">
                  {/* Portée de détection */}
                  <div
                    data-setting-id="overlay.scope"
                    className={`space-y-1.5 rounded-xl transition-shadow duration-300 ${
                      scopeHighlighted ? "ring-2 ring-primary/70 p-1.5 -m-1.5" : ""
                    }`}
                  >
                    <div className="text-xs font-semibold">
                      {t("settings.overlay.scope.title")}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {(
                        [
                          {
                            id: "gmcl" as FpsOverlayScope,
                            title: t("settings.overlay.scope.gmcl"),
                            desc: t("settings.overlay.scope.gmclDesc"),
                          },
                          {
                            id: "all" as FpsOverlayScope,
                            title: t("settings.overlay.scope.all"),
                            desc: t("settings.overlay.scope.allDesc"),
                          },
                        ] as const
                      ).map((item) => {
                        const active = fpsCfg.scope === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => patchFpsOverlay({ scope: item.id })}
                            className={`text-left rounded-xl p-3 transition-all border ${
                              active
                                ? "border-primary bg-primary/10"
                                : "border-transparent surface-subcard hover:border-default-300/40"
                            }`}
                          >
                            <div className="text-xs font-semibold">{item.title}</div>
                            <div className="text-[11px] text-default-500 mt-0.5">
                              {item.desc}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Style & Position */}
                  <div
                    data-setting-id="overlay.appearance"
                    className={`grid grid-cols-1 md:grid-cols-2 gap-4 rounded-xl transition-shadow duration-300 ${
                      appearanceHighlighted
                        ? "ring-2 ring-primary/70 p-1.5 -m-1.5"
                        : ""
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="text-xs font-semibold">
                        {t("settings.overlay.mode.title")}
                      </div>
                      <div className="grid grid-cols-1 gap-2">
                        {(
                          [
                            {
                              id: "minimal" as FpsOverlayMode,
                              label: t("settings.overlay.mode.minimal"),
                              sample: "144 FPS",
                            },
                            {
                              id: "detailed" as FpsOverlayMode,
                              label: t("settings.overlay.mode.detailed"),
                              sample: "144 FPS  ·  1% 128  ·  6.9 ms",
                            },
                          ] as const
                        ).map((m) => {
                          const active = fpsCfg.mode === m.id;
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => patchFpsOverlay({ mode: m.id })}
                              className={`text-left rounded-xl p-2.5 transition-all border flex items-center justify-between gap-2 ${
                                active
                                  ? "border-primary bg-primary/10"
                                  : "border-transparent surface-subcard hover:border-default-300/40"
                              }`}
                            >
                              <span className="text-xs font-medium">{m.label}</span>
                              <span
                                className="text-[11px] font-mono px-2 py-0.5 rounded-md"
                                style={{
                                  backgroundColor: fpsCfg.showBackground
                                    ? `rgba(11, 14, 20, ${Math.round((fpsCfg.opacity / 100) * 85) / 100})`
                                    : "transparent",
                                  color: fpsCfg.textColor,
                                  textShadow: fpsCfg.showBackground
                                    ? undefined
                                    : "0 1px 2px rgba(0,0,0,0.9)",
                                }}
                              >
                                {m.sample}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Grille 4 coins */}
                    <div className="space-y-2">
                      <div className="text-xs font-semibold">
                        {t("settings.overlay.position.title")}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {(
                          [
                            {
                              id: "top-left" as FpsOverlayPosition,
                              label: t("settings.overlay.pos.topLeft"),
                            },
                            {
                              id: "top-right" as FpsOverlayPosition,
                              label: t("settings.overlay.pos.topRight"),
                            },
                            {
                              id: "bottom-left" as FpsOverlayPosition,
                              label: t("settings.overlay.pos.bottomLeft"),
                            },
                            {
                              id: "bottom-right" as FpsOverlayPosition,
                              label: t("settings.overlay.pos.bottomRight"),
                            },
                          ] as const
                        ).map((pos) => {
                          const active = fpsCfg.position === pos.id;
                          return (
                            <button
                              key={pos.id}
                              type="button"
                              onClick={() => patchFpsOverlay({ position: pos.id })}
                              className={`rounded-xl px-3 py-2 text-xs font-medium transition-all border ${
                                active
                                  ? "border-primary bg-primary/10 text-foreground"
                                  : "border-transparent surface-subcard text-default-500 hover:text-foreground"
                              }`}
                            >
                              {pos.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Personnalisation avancée repliable */}
                  <SettingsCollapsible
                    title={t("settings.overlay.advancedToggle")}
                    subtitle={t("settings.overlay.advancedDesc")}
                    defaultOpen={appearanceHighlighted}
                  >
                    <div className="space-y-3 pt-2">
                      {/* Couleur & Taille du texte */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="rounded-xl bg-content2/50 p-3 space-y-2">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold">
                              {t("settings.overlay.textColor.title")}
                            </span>
                            <span className="font-mono text-[11px] text-default-500 uppercase">
                              {fpsCfg.textColor}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            {FPS_COLOR_PRESETS.map((c) => {
                              const active =
                                fpsCfg.textColor.toLowerCase() === c.hex.toLowerCase();
                              return (
                                <button
                                  key={c.hex}
                                  type="button"
                                  title={c.label}
                                  onClick={() =>
                                    patchFpsOverlay({
                                      textColor: c.hex,
                                      highContrast: c.hex === "#74f058",
                                    })
                                  }
                                  className={`w-6 h-6 rounded-full border-2 transition-transform ${
                                    active
                                      ? "scale-110 border-primary"
                                      : "border-white/20 hover:scale-105"
                                  }`}
                                  style={{ backgroundColor: c.hex }}
                                />
                              );
                            })}
                            <label
                              title={t("settings.overlay.customColor")}
                              className="w-6 h-6 rounded-full border border-divider overflow-hidden cursor-pointer flex items-center justify-center bg-content2"
                            >
                              <input
                                type="color"
                                value={fpsCfg.textColor}
                                onChange={(e) =>
                                  patchFpsOverlay({
                                    textColor: e.target.value,
                                    highContrast: false,
                                  })
                                }
                                className="w-8 h-8 cursor-pointer border-0 p-0 bg-transparent"
                              />
                            </label>
                          </div>
                        </div>

                        <div className="rounded-xl bg-content2/50 p-3 space-y-2">
                          <div className="text-xs font-semibold">
                            {t("settings.overlay.fontSize.title")}
                          </div>
                          <div className="grid grid-cols-3 gap-1.5">
                            {(
                              [
                                {
                                  id: "sm" as FpsOverlayFontSize,
                                  label: t("settings.overlay.fontSize.sm"),
                                },
                                {
                                  id: "md" as FpsOverlayFontSize,
                                  label: t("settings.overlay.fontSize.md"),
                                },
                                {
                                  id: "lg" as FpsOverlayFontSize,
                                  label: t("settings.overlay.fontSize.lg"),
                                },
                              ] as const
                            ).map((sz) => {
                              const active = fpsCfg.fontSize === sz.id;
                              return (
                                <button
                                  key={sz.id}
                                  type="button"
                                  onClick={() => patchFpsOverlay({ fontSize: sz.id })}
                                  className={`rounded-lg py-1.5 text-xs font-medium transition-all border ${
                                    active
                                      ? "border-primary bg-primary/10 text-foreground"
                                      : "border-transparent bg-content2/60 text-default-500 hover:text-foreground"
                                  }`}
                                >
                                  {sz.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      {/* Fond & Raccourci */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div className="rounded-xl bg-content2/50 p-3 flex items-center justify-between gap-3">
                          <div>
                            <div className="text-xs font-semibold">
                              {t("settings.overlay.showBackground.title")}
                            </div>
                            <div className="text-[11px] text-default-500">
                              {t("settings.overlay.showBackground.desc")}
                            </div>
                          </div>
                          <Switch
                            size="sm"
                            isSelected={fpsCfg.showBackground}
                            onValueChange={(v) => patchFpsOverlay({ showBackground: v })}
                          />
                        </div>

                        <div className="rounded-xl bg-content2/50 p-3 flex items-center justify-between gap-3">
                          <div>
                            <div className="text-xs font-semibold">
                              {t("settings.overlay.hotkey.title")}
                            </div>
                            <div className="text-[11px] text-default-500">
                              {t("settings.overlay.hotkey.desc")}
                            </div>
                          </div>
                          <Switch
                            size="sm"
                            isSelected={fpsCfg.hotkeyEnabled}
                            onValueChange={(v) => patchFpsOverlay({ hotkeyEnabled: v })}
                          />
                        </div>
                      </div>

                      {fpsCfg.showBackground && (
                        <div className="rounded-xl bg-content2/50 p-3 space-y-2">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold">
                              {t("settings.overlay.opacity.title")}
                            </span>
                            <span className="font-mono tabular-nums text-default-500">
                              {fpsCfg.opacity}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={25}
                            max={100}
                            step={5}
                            value={fpsCfg.opacity}
                            onChange={(e) =>
                              patchFpsOverlay({ opacity: Number(e.target.value) })
                            }
                            className="w-full accent-primary cursor-pointer"
                          />
                        </div>
                      )}
                    </div>
                  </SettingsCollapsible>

                  <p className="text-[11px] text-default-500">
                    {t("settings.overlay.borderlessNote")}
                  </p>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </CardBody>
      </Card>
    </div>
  );
}
