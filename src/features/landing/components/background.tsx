import { useMemo, type CSSProperties } from "react";
import type { LandingBackground } from "../interface";

interface BackgroundProps {
  background: LandingBackground;
}

const TILE = {
  width: 270,
  height: 180,
  offsetX: -30,
  offsetY: -10,
} as const;

const BAND = {
  height: "90dvh",
  radialShape: "ellipse 70% 42% at 50% 30%",
  radialOpacity: "90%",
  linearFadeStart: "50%",
} as const;

const STYLES = {
  root: "pointer-events-none fixed inset-0 -z-10 overflow-hidden",
  band: "absolute inset-x-0 top-0",
  imageLayer: "absolute inset-0 bg-cover bg-center",
} as const;

function buildTilePattern(colors: {
  surface: string;
  border: string;
  tint: string;
  primary: string;
}): string {
  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="${TILE.width}" height="${TILE.height}" viewBox="0 0 ${TILE.width} ${TILE.height}">
  <g transform="translate(0 0) scale(0.75)">
    <rect width="120" height="120" fill="${colors.surface}" fill-opacity=".9"/>
    <path d="M0 120V0A120 120 0 0 1 120 120Z" fill="${colors.tint}" fill-opacity=".5"/>
  </g>
  <g transform="translate(90 0) scale(0.75)">
    <path d="M30 120V55A30 30 0 0 1 90 55V120Z" fill="${colors.border}" fill-opacity=".9"/>
  </g>
  <g transform="translate(180 0) scale(0.75)">
    <rect width="120" height="120" fill="${colors.surface}" fill-opacity=".9"/>
    <path d="M48 120A12 12 0 0 1 72 120M39 120A21 21 0 0 1 81 120M30 120A30 30 0 0 1 90 120M21 120A39 39 0 0 1 99 120M12 120A48 48 0 0 1 108 120M3 120A57 57 0 0 1 117 120" fill="none" stroke="${colors.primary}" stroke-opacity=".14" stroke-width="4"/>
  </g>
  <g transform="translate(0 90) scale(0.75)">
    <rect width="120" height="120" fill="${colors.border}" fill-opacity=".6"/>
    <path d="M120 0H0A120 120 0 0 0 120 120Z" fill="${colors.surface}" fill-opacity=".55"/>
  </g>
  <g transform="translate(90 90) scale(0.75)">
    <rect width="120" height="120" fill="${colors.tint}" fill-opacity=".35"/>
    <circle cx="60" cy="60" r="34" fill="${colors.surface}" fill-opacity=".7"/>
    <path d="M60 26A34 34 0 0 1 60 94Z" fill="${colors.primary}" fill-opacity=".12"/>
  </g>
  <g transform="translate(180 90) scale(0.75)">
    <rect x="50" y="10" width="20" height="100" rx="10" fill="${colors.border}" fill-opacity=".8"/>
  </g>
</svg>`.trim();

  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

export function Background({ background }: BackgroundProps) {
  const styles = useMemo<{
    root: CSSProperties;
    layerClass?: string;
    layerStyle?: CSSProperties;
  }>(() => {
    if (background.kind === "solid") {
      return {
        root: {
          backgroundColor: background.color,
          contain: "strict",
          transform: "translateZ(0)",
        },
      };
    }

    if (background.kind === "image") {
      const opacity = background.overlayOpacity ?? 0.72;
      return {
        root: {
          backgroundColor: background.base,
          contain: "strict",
          transform: "translateZ(0)",
        },
        layerClass: STYLES.imageLayer,
        layerStyle: {
          backgroundImage: `linear-gradient(color-mix(in srgb, ${background.base} ${Math.round(opacity * 100)}%, transparent), ${background.base}), url("${background.url}")`,
        },
      };
    }

    const { colors } = background;
    return {
      root: {
        backgroundColor: colors.base,
        contain: "strict",
        transform: "translateZ(0)",
      },
      layerClass: STYLES.band,
      layerStyle: {
        height: BAND.height,
        backgroundImage: [
          `radial-gradient(${BAND.radialShape}, color-mix(in srgb, ${colors.base} ${BAND.radialOpacity}, transparent), transparent)`,
          `linear-gradient(to bottom, transparent ${BAND.linearFadeStart}, ${colors.base})`,
          buildTilePattern(colors),
        ].join(", "),
        backgroundSize: `auto, auto, ${TILE.width}px ${TILE.height}px`,
        backgroundPosition: `0 0, 0 0, ${TILE.offsetX}px ${TILE.offsetY}px`,
        backgroundRepeat: "no-repeat, no-repeat, repeat",
      },
    };
  }, [background]);

  return (
    <div aria-hidden="true" className={STYLES.root} style={styles.root}>
      {styles.layerStyle && (
        <div className={styles.layerClass} style={styles.layerStyle} />
      )}
    </div>
  );
}
