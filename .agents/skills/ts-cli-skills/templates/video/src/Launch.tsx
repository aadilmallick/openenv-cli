import type { ReactNode } from "react";
import {
  AbsoluteFill,
  Easing,
  interpolate,
  Sequence,
  useCurrentFrame,
} from "remotion";
import { loadFont } from "@remotion/google-fonts/SpaceGrotesk";
import { loadFont as loadMonoFont } from "@remotion/google-fonts/JetBrainsMono";
import { content } from "./content";

const display = loadFont().fontFamily;
const mono = loadMonoFont().fontFamily;

const ink = "#07110f";
const panel = "#0b1916";
const mint = "#8fffc8";
const acid = "#c5ff75";
const line = "#1d3930";
const slate = "#94a3b8";
const dim = "#64748b";

const clamp = {
  extrapolateLeft: "clamp" as const,
  extrapolateRight: "clamp" as const,
};

const ease = Easing.bezier(0.16, 1, 0.3, 1);

/** Slow drifting grid plus a breathing glow, shared by every scene. */
const Backdrop: React.FC = () => {
  const frame = useCurrentFrame();
  const drift = interpolate(frame, [0, 720], [0, 40]);
  const glow = 0.1 + Math.sin(frame / 55) * 0.03;

  return (
    <AbsoluteFill style={{ backgroundColor: ink }}>
      <AbsoluteFill
        style={{
          backgroundImage:
            `linear-gradient(rgba(143,255,200,0.07) 1px, transparent 1px), ` +
            `linear-gradient(90deg, rgba(143,255,200,0.07) 1px, transparent 1px)`,
          backgroundSize: "64px 64px",
          backgroundPosition: `${drift}px ${drift}px`,
          maskImage: "radial-gradient(ellipse at 50% 40%, black, transparent 78%)",
          WebkitMaskImage: "radial-gradient(ellipse at 50% 40%, black, transparent 78%)",
        }}
      />
      <AbsoluteFill
        style={{
          background: `radial-gradient(circle at 50% 42%, rgba(143,255,200,${glow}), transparent 58%)`,
        }}
      />
    </AbsoluteFill>
  );
};

const Scene: React.FC<{ durationInFrames: number; children: ReactNode }> = ({
  durationInFrames,
  children,
}) => {
  const frame = useCurrentFrame();
  const opacity = interpolate(
    frame,
    [0, 14, durationInFrames - 14, durationInFrames],
    [0, 1, 1, 0],
    clamp,
  );
  const lift = interpolate(frame, [0, 14], [20, 0], clamp);

  return (
    <AbsoluteFill style={{ opacity, translate: `0px ${lift}px` }}>{children}</AbsoluteFill>
  );
};

const Typed: React.FC<{ text: string; delay: number; speed?: number }> = ({
  text,
  delay,
  speed = 1.4,
}) => {
  const frame = useCurrentFrame();
  const shown = Math.max(0, Math.min(text.length, Math.floor((frame - delay) * speed)));
  const typing = shown > 0 && shown < text.length;
  const caretOn = Math.floor(frame / 8) % 2 === 0;

  return (
    <span>
      {text.slice(0, shown)}
      {typing || (shown === 0 && frame >= delay) ? (
        <span style={{ color: mint, opacity: caretOn ? 1 : 0 }}>▌</span>
      ) : null}
    </span>
  );
};

const TerminalLine: React.FC<{ delay: number; children: ReactNode; style?: React.CSSProperties }> = ({
  delay,
  children,
  style,
}) => {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [delay, delay + 10], [0, 1], clamp);
  const slide = interpolate(frame, [delay, delay + 10], [-14, 0], clamp);

  return <div style={{ opacity, translate: `${slide}px 0px`, ...style }}>{children}</div>;
};

const Prompt: React.FC = () => (
  <>
    <span style={{ color: mint }}>~</span>
    <span style={{ color: dim }}> $ </span>
  </>
);

const Terminal: React.FC = () => {
  return (
    <div
      style={{
        width: 1560,
        borderRadius: 28,
        border: `1px solid ${line}`,
        backgroundColor: panel,
        boxShadow: "0 40px 120px rgba(0,0,0,0.55)",
        overflow: "hidden",
        fontFamily: mono,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          borderBottom: `1px solid ${line}`,
          padding: "22px 32px",
          fontSize: 22,
          letterSpacing: 3,
          color: dim,
        }}
      >
        <div style={{ display: "flex", gap: 12 }}>
          <span style={{ width: 14, height: 14, borderRadius: 999, background: "#ff6b6b" }} />
          <span style={{ width: 14, height: 14, borderRadius: 999, background: "#ffd166" }} />
          <span style={{ width: 14, height: 14, borderRadius: 999, background: mint }} />
        </div>
        <span>{content.name.toUpperCase()} / TERMINAL</span>
        <span style={{ color: "rgba(143,255,200,0.6)" }}>v0.1.0</span>
      </div>

      <div style={{ padding: "44px 52px", fontSize: 30, lineHeight: 1.6, color: "#e2e8f0" }}>
        {content.commands.map((entry, index) => {
          const start = 14 + index * 72;
          return (
            <div key={entry.command} style={{ marginTop: index === 0 ? 0 : 20 }}>
              <TerminalLine delay={start}>
                <Prompt />
                <Typed text={entry.command} delay={start + 2} speed={1.8} />
              </TerminalLine>
              <TerminalLine delay={start + 40} style={{ color: mint, fontSize: 25 }}>
                {entry.result}
              </TerminalLine>
            </div>
          );
        })}
      </div>
    </div>
  );
};

const Guarantee: React.FC<{
  icon: string;
  title: string;
  caption: string;
  delay: number;
}> = ({ icon, title, caption, delay }) => {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [delay, delay + 12], [0, 1], clamp);
  const rise = interpolate(frame, [delay, delay + 12], [24, 0], { ...clamp, easing: ease });

  return (
    <div
      style={{
        opacity,
        translate: `0px ${rise}px`,
        width: 430,
        padding: "38px 36px",
        borderRadius: 24,
        border: `1px solid ${line}`,
        backgroundColor: "rgba(11,25,22,0.85)",
      }}
    >
      <div
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          width: 58,
          height: 58,
          borderRadius: 16,
          backgroundColor: "rgba(143,255,200,0.1)",
          color: mint,
          fontFamily: mono,
          fontSize: 26,
        }}
      >
        {icon}
      </div>
      <div style={{ marginTop: 26, fontSize: 44, fontWeight: 600, color: "#f8fafc" }}>{title}</div>
      <div style={{ marginTop: 10, fontSize: 26, color: slate }}>{caption}</div>
    </div>
  );
};

export const Launch: React.FC = () => {
  return (
    <AbsoluteFill style={{ backgroundColor: ink, fontFamily: display, color: "#f8fafc" }}>
      <Backdrop />

      <Sequence durationInFrames={112} name="Problem">
        <Scene durationInFrames={112}>
          <AbsoluteFill
            style={{
              alignItems: "center",
              justifyContent: "center",
              padding: "0 140px",
              textAlign: "center",
            }}
          >
            <div
              style={{
                fontFamily: mono,
                fontSize: 26,
                letterSpacing: 6,
                textTransform: "uppercase",
                color: dim,
                marginBottom: 36,
              }}
            >
              the problem
            </div>
            <div style={{ fontSize: 104, fontWeight: 600, lineHeight: 1.1, letterSpacing: -3 }}>
              {content.problem[0]}
              <br />
              <span style={{ color: slate }}>{content.problem[1]}</span>
              <br />
              <span style={{ color: acid }}>{content.problem[2]}</span>
            </div>
          </AbsoluteFill>
        </Scene>
      </Sequence>

      <Sequence from={100} durationInFrames={152} name="Introducing">
        <Scene durationInFrames={152}>
          <AbsoluteFill
            style={{
              alignItems: "center",
              justifyContent: "center",
              padding: "0 140px",
              textAlign: "center",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 22,
                fontFamily: mono,
                fontSize: 26,
                letterSpacing: 6,
                textTransform: "uppercase",
                color: mint,
                marginBottom: 30,
              }}
            >
              <span style={{ fontSize: 40 }}>◈</span> introducing {content.name}
            </div>
            <div
              style={{
                fontSize: 190,
                fontWeight: 700,
                letterSpacing: -8,
                lineHeight: 1,
                color: "#f8fafc",
              }}
            >
              {content.name}
            </div>
            <div style={{ marginTop: 28, fontSize: 54, color: slate, letterSpacing: -1 }}>
              {content.tagline}
            </div>
          </AbsoluteFill>
        </Scene>
      </Sequence>

      <Sequence from={240} durationInFrames={282} name="Demo">
        <Scene durationInFrames={282}>
          <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
            <Terminal />
          </AbsoluteFill>
        </Scene>
      </Sequence>

      <Sequence from={506} durationInFrames={108} name="Guarantees">
        <Scene durationInFrames={108}>
          <AbsoluteFill
            style={{ alignItems: "center", justifyContent: "center", padding: "0 120px" }}
          >
            <div style={{ fontSize: 64, fontWeight: 600, letterSpacing: -2, marginBottom: 52 }}>
              Built to be dull, <span style={{ color: slate }}>in the best way.</span>
            </div>
            <div style={{ display: "flex", gap: 28 }}>
              {content.guarantees.map((item, index) => (
                <Guarantee
                  key={item.title}
                  icon={item.icon}
                  title={item.title}
                  caption={item.caption}
                  delay={12 + index * 10}
                />
              ))}
            </div>
          </AbsoluteFill>
        </Scene>
      </Sequence>

      <Sequence from={596} durationInFrames={124} name="Install">
        <Scene durationInFrames={124}>
          <AbsoluteFill
            style={{
              alignItems: "center",
              justifyContent: "center",
              padding: "0 140px",
              textAlign: "center",
            }}
          >
            <div
              style={{
                fontSize: 116,
                fontWeight: 700,
                letterSpacing: -5,
                lineHeight: 1,
                color: "#f8fafc",
              }}
            >
              {content.name}
            </div>
            <div style={{ marginTop: 22, fontSize: 40, color: slate }}>{content.tagline}</div>
            <div
              style={{
                marginTop: 44,
                display: "flex",
                gap: 40,
                fontFamily: mono,
                fontSize: 30,
                color: mint,
              }}
            >
              <span>{content.repo}</span>
              <span style={{ color: line }}>|</span>
              <span style={{ color: acid }}>{content.site}</span>
            </div>
          </AbsoluteFill>
        </Scene>
      </Sequence>
    </AbsoluteFill>
  );
};
