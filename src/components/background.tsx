interface BackgroundProps {
  color?: string;
  image?: string;
  size?: string;
  position?: string;
  repeat?: string;
  dimmed?: boolean;
}

const STYLES = {
  root: "pointer-events-none fixed inset-0 -z-10 overflow-hidden",
  layer: "absolute inset-0",
  dimmedLayer: "absolute inset-0 opacity-25",
} as const;

export function Background(props: BackgroundProps) {
  return (
    <div
      aria-hidden="true"
      className={STYLES.root}
      style={{
        backgroundColor: props.color ?? "var(--color-bg)",
        contain: "strict",
        transform: "translateZ(0)",
      }}
    >
      {props.image && (
        <div
          className={props.dimmed ? STYLES.dimmedLayer : STYLES.layer}
          style={{
            backgroundImage: props.image,
            backgroundSize: props.size,
            backgroundPosition: props.position,
            backgroundRepeat: props.repeat,
          }}
        />
      )}
    </div>
  );
}
