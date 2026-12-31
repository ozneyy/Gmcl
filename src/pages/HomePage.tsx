import { HomeHeroSection } from "@/components/home/HomeHeroSection";
import { HomeLibrarySection } from "@/components/home/HomeLibrarySection";
import { HomeCatalogSection } from "@/components/home/HomeCatalogSection";
import { HomeActivitySection } from "@/components/home/HomeActivitySection";

export function HomePage() {
  return (
    <div className="space-y-6 pb-8">
      <HomeHeroSection />
      <HomeLibrarySection />
      <HomeCatalogSection />
      <HomeActivitySection />
    </div>
  );
}
