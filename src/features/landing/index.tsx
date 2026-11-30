import { Background } from "@/components/background";
import { getOtherLocal, setLocale, useLocale, useStrings } from "@/lib/i18n";
import { ROUTES } from "@/lib/router";
import type { ThemeBackground } from "@/lib/theme";
import { ActionCard } from "./components/action-card";
import { Footer } from "./components/footer";
import { Header } from "./components/header";
import { LanguageToggle } from "./components/language-toggle";
import type { LandingConfig } from "./interface";
import { strings } from "./strings";

interface LandingPageProps {
  config: LandingConfig;
  background: ThemeBackground;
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

function formatCopyright(template: string, name: string): string {
  return template
    .replaceAll("{year}", String(new Date().getFullYear()))
    .replaceAll("{name}", name);
}

export function LandingPage({
  config,
  background,
  onOpenReview,
}: LandingPageProps) {
  const locale = useLocale();
  const s = useStrings(strings);

  const tagline = config.tagline[locale];
  const footerStory = config.footerStory[locale];
  const socialHeading =
    config.headings?.social?.[locale] ?? s.sections.social.heading;
  const locationHeading =
    config.headings?.location?.[locale] ?? s.sections.location.heading;

  return (
    <main className={STYLES.main}>
      <Background {...background} />

      <div className={STYLES.container}>
        <div className={STYLES.languageToggle}>
          <LanguageToggle
            onToggle={() => setLocale(getOtherLocal())}
            strings={{
              label: s.language.name,
              ariaLabel: s.language.switchTo,
            }}
          />
        </div>

        <Header
          logoSrc={config.logo.src}
          logoWidth={config.logo.width}
          logoHeight={config.logo.height}
          strings={{
            clientName: config.name,
            taglineLead: tagline.lead,
            taglineEmphasis: tagline.emphasis,
          }}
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
                  onClick={onOpenReview}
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

        <Footer
          strings={{
            storyLead: footerStory.lead,
            storyEmphasis: footerStory.emphasis,
            copyright: formatCopyright(s.footer.copyright, config.name),
          }}
        />
      </div>
    </main>
  );
}
