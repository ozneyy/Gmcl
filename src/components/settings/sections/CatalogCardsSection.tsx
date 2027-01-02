import { Card, CardBody, Switch } from "@heroui/react";
import { Eye } from "@phosphor-icons/react";
import { useUiStore } from "@/stores/useUiStore";
import { useTranslation } from "@/lib/i18n";
import {
  SettingsRow,
  SettingsSectionHeader,
} from "@/components/settings/SettingsPrimitives";

export function CatalogCardsSection({
  accentIconClass,
}: {
  accentIconClass: string;
}) {
  const {
    dimFreeToPlay,
    setDimFreeToPlay,
    dimUnavailable,
    setDimUnavailable,
    deprioritizeFreeToPlay,
    setDeprioritizeFreeToPlay,
    hideFreeToPlayInTrending,
    setHideFreeToPlayInTrending,
  } = useUiStore();
  const { t } = useTranslation();

  return (
    <div className="space-y-4">
      <SettingsSectionHeader
        title={t("settings.section.catalog")}
        description={t("settings.section.catalogDesc")}
      />

      <Card shadow="none" className="surface-card">
        <CardBody className="p-4 space-y-3">
          <div className="text-sm font-semibold flex items-center gap-2">
            <Eye weight="fill" size="1.15em" className={accentIconClass} />
            {t("settings.cards.title")}
          </div>

          <div className="space-y-2">
            <SettingsRow
              settingId="catalog.dimF2p"
              title={t("settings.cards.dimF2p.title")}
              description={t("settings.cards.dimF2p.desc")}
              control={
                <Switch
                  size="sm"
                  isSelected={dimFreeToPlay}
                  onValueChange={setDimFreeToPlay}
                  aria-label={t("settings.cards.dimF2p.title")}
                />
              }
            />

            <SettingsRow
              settingId="catalog.dimUnavailable"
              title={t("settings.cards.dimUnavailable.title")}
              description={t("settings.cards.dimUnavailable.desc")}
              control={
                <Switch
                  size="sm"
                  isSelected={dimUnavailable}
                  onValueChange={setDimUnavailable}
                  aria-label={t("settings.cards.dimUnavailable.title")}
                />
              }
            />

            <SettingsRow
              settingId="catalog.deprioritizeF2p"
              title={t("settings.cards.deprioritizeF2p.title")}
              description={t("settings.cards.deprioritizeF2p.desc")}
              control={
                <Switch
                  size="sm"
                  isSelected={deprioritizeFreeToPlay}
                  onValueChange={setDeprioritizeFreeToPlay}
                  aria-label={t("settings.cards.deprioritizeF2p.title")}
                />
              }
            />

            <SettingsRow
              settingId="catalog.hideF2pTrending"
              title={t("settings.cards.hideF2pTrending.title")}
              description={t("settings.cards.hideF2pTrending.desc")}
              control={
                <Switch
                  size="sm"
                  isSelected={hideFreeToPlayInTrending}
                  onValueChange={setHideFreeToPlayInTrending}
                  aria-label={t("settings.cards.hideF2pTrending.title")}
                />
              }
            />
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
