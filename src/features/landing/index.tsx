import { getOtherLocal, setLocale, useLocale, useStrings } from "@/lib/i18n";
import { ROUTES } from "@/lib/router";
import { ActionCard } from "./components/action-card";
import { Background } from "./components/background";
import { Footer } from "./components/footer";
import { Header } from "./components/header";
import { LanguageToggle } from "./components/language-toggle";
import type { LandingConfig } from "./interface";
import { strings } from "./strings";

interface LandingPageProps {
  config: LandingConfig;
  onOpenReview: () => void;
}

const STYLES = {
  main: "relative isolate",
  container:
    "relative mx-auto flex min-h-svh w-full max-w-md flex-col gap-8 px-6 pt-[max(1.5rem,env(safe-area-inset-top,0px))] pb-[max(2.5rem,env(safe-area-inset-bottom,0px))]",
  languageToggle:
    "absolute end-6 top-[max(1.5rem,env(safe-area-inset-top,0px))] z-10",
  nav: "flex flex-1 flex-col gap-6",
  stack: "flex flex-col gap-3",
  sectionTitle: "px-1 text-small font-bold text-ink",
} as const;

export function LandingPage({ config, onOpenReview }: LandingPageProps) {
  const locale = useLocale();
  const s = useStrings(strings);

  const socialHeading =
    config.headings?.social?.[locale] ?? s.sections.social.heading;
  const locationHeading =
    config.headings?.location?.[locale] ?? s.sections.location.heading;

  return (
    <main className={STYLES.main}>
      <Background background={config.background} />

      <div className={STYLES.container}>
        <div className={STYLES.languageToggle}>
          <LanguageToggle onPress={() => setLocale(getOtherLocal())} />
        </div>

        <Header
          clientName={config.name}
          logo={config.logo}
          tagline={config.tagline}
        />

        <nav className={STYLES.nav}>
          {(config.showMenuCard || config.showReviewCard) && (
            <div className={STYLES.stack}>
              {config.showMenuCard && (
                <ActionCard
                  icon="cup"
                  tone="featured"
                  to={ROUTES.menu}
                  strings={{
                    title: s.sections.primary.menu.title,
                    hint: s.sections.primary.menu.hint,
                  }}
                />
              )}
              {config.showReviewCard && (
                <ActionCard
                  icon="star"
                  onPress={onOpenReview}
                  strings={{
                    title: s.sections.primary.review.title,
                    hint: s.sections.primary.review.hint,
                  }}
                />
              )}
            </div>
          )}

          {config.socials.length > 0 && (
            <section className={STYLES.stack}>
              <h2 className={STYLES.sectionTitle}>{socialHeading}</h2>
              {config.socials.map((social) => (
                <ActionCard
                  key={`${social.platform}-${social.url}`}
                  icon={social.platform}
                  tone="social"
                  href={social.url}
                  strings={{
                    title: social.label[locale],
                    hint: social.handle,
                    hintDir: social.handle ? "ltr" : undefined,
                  }}
                />
              ))}
            </section>
          )}

          {config.locations.length > 0 && (
            <section className={STYLES.stack}>
              <h2 className={STYLES.sectionTitle}>{locationHeading}</h2>
              {config.locations.map((location) => (
                <ActionCard
                  key={location.mapsUrl}
                  icon="pin"
                  href={location.mapsUrl}
                  strings={{
                    title: location.title[locale],
                    hint: location.hint?.[locale],
                  }}
                />
              ))}
            </section>
          )}
        </nav>

        <Footer clientName={config.name} story={config.footerStory} />
      </div>
    </main>
  );
}
