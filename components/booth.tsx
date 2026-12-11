"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/client";
import { DEFAULT_POSES, POSE_CHOICES, poseWord } from "@/lib/poses";
import { btn, Notice } from "./ui";

type Props =
  | { mode: "start"; partnerName: string }
  | { mode: "join"; stripId: string; ghostIds: string[]; partnerName: string; poses: number };
type Shot = { blob: Blob; url: string };
type Phase = "live" | "countdown" | "review" | "summary" | "saving";
type CamState = { status: "starting" } | { status: "ready" } | { status: "error"; message: string };

const SIZE = 720; // stored photo is SIZE x SIZE
const COUNTDOWN = 3;

function cameraErrorMessage(err: unknown): string {
  const name = (err as { name?: string })?.name;
  if (name === "NotAllowedError" || name === "SecurityError")
    return "Camera access is blocked. Allow the camera for this site (look for the camera icon in the address bar or your browser settings), then try again.";
  if (name === "NotFoundError" || name === "OverconstrainedError" || name === "DevicesNotFoundError")
    return "We couldn't find a camera on this device.";
  if (name === "NotReadableError" || name === "TrackStartError") return "Your camera is busy in another app. Close that app, then try again.";
  return "The camera didn't start. Please try again.";
}

/** Grabs a square, mirrored, black-and-white JPEG from the live video. */
function captureFrame(video: HTMLVideoElement): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const s = Math.min(vw, vh);
  ctx.translate(SIZE, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(video, (vw - s) / 2, (vh - s) / 2, s, s, 0, 0, SIZE, SIZE);
  const img = ctx.getImageData(0, 0, SIZE, SIZE);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const y = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const c = Math.max(0, Math.min(255, (y - 128) * 1.12 + 128));
    d[i] = d[i + 1] = d[i + 2] = c;
  }
  ctx.putImageData(img, 0, 0);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("capture failed"))), "image/jpeg", 0.88));
}

export function Booth(props: Props) {
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cam, setCam] = useState<CamState>({ status: "starting" });
  // The starter picks the pose count; the partner matches it.
  const [poseCount, setPoseCount] = useState(props.mode === "join" ? props.poses : DEFAULT_POSES);
  const [shots, setShots] = useState<(Shot | null)[]>(() => Array(poseCount).fill(null));
  const [current, setCurrent] = useState(0);
  const [phase, setPhase] = useState<Phase>("live");
  const [count, setCount] = useState(COUNTDOWN);
  const [flash, setFlash] = useState(0);
  const [ghostOn, setGhostOn] = useState(true);
  const [saveError, setSaveError] = useState<string | null>(null);
  const ghostIds = props.mode === "join" ? props.ghostIds : [];

  const startCamera = useCallback(async () => {
    setCam({ status: "starting" });
    if (typeof window !== "undefined" && !window.isSecureContext) {
      setCam({ status: "error", message: "The camera only works over a secure connection (https). Open Together from its https address." });
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setCam({ status: "error", message: "This browser can't use the camera. Try a recent version of Safari, Chrome or Firefox." });
      return;
    }
    try {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 960 } },
        audio: false,
      });
      streamRef.current = stream;
      const v = videoRef.current;
      if (v) {
        v.srcObject = stream;
        await v.play().catch(() => null);
      }
      setCam({ status: "ready" });
    } catch (err) {
      setCam({ status: "error", message: cameraErrorMessage(err) });
    }
  }, []);

  useEffect(() => {
    // Starting the camera is the external system this effect syncs with.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void startCamera();
    return () => streamRef.current?.getTracks().forEach((t) => t.stop());
  }, [startCamera]);

  // Free object URLs when shots change or on unmount.
  const shotsRef = useRef(shots);
  useEffect(() => {
    shotsRef.current = shots;
  }, [shots]);
  useEffect(() => () => shotsRef.current.forEach((s) => s && URL.revokeObjectURL(s.url)), []);

  // Warn before leaving with unsaved poses.
  const unsaved = shots.some(Boolean) && phase !== "saving";
  useEffect(() => {
    if (!unsaved) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [unsaved]);

  const shoot = useCallback(() => {
    if (cam.status !== "ready" || phase !== "live") return;
    setPhase("countdown");
    setCount(COUNTDOWN);
    let n = COUNTDOWN;
    const tick = async () => {
      n -= 1;
      if (n > 0) {
        setCount(n);
        setTimeout(tick, 1000);
        return;
      }
      try {
        const blob = await captureFrame(videoRef.current!);
        setFlash((f) => f + 1);
        setShots((prev) => {
          const next = [...prev];
          if (next[current]) URL.revokeObjectURL(next[current]!.url);
          next[current] = { blob, url: URL.createObjectURL(blob) };
          return next;
        });
        setPhase("review");
      } catch {
        setPhase("live");
      }
    };
    setTimeout(tick, 1000);
  }, [cam.status, phase, current]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Space" && phase === "live" && (e.target as HTMLElement)?.tagName !== "BUTTON") {
        e.preventDefault();
        shoot();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shoot, phase]);

  function keep() {
    const nextEmpty = shots.findIndex((s, i) => !s && i !== current);
    if (nextEmpty === -1) setPhase("summary");
    else {
      setCurrent(nextEmpty);
      setPhase("live");
    }
  }

  function choosePoseCount(n: number) {
    if (shots.some(Boolean)) return; // locked once the first photo is taken
    setPoseCount(n);
    setShots(Array(n).fill(null));
    setCurrent(0);
  }

  function retake(i: number) {
    setCurrent(i);
    setSaveError(null);
    setPhase("live");
  }

  async function save() {
    if (shots.some((s) => !s)) return;
    setPhase("saving");
    setSaveError(null);
    const form = new FormData();
    shots.forEach((s, i) => form.append(`pose${i}`, s!.blob, `pose${i}.jpg`));
    try {
      const url = props.mode === "start" ? "/api/strips" : `/api/strips/${props.stripId}/photos`;
      const strip = await api<{ id: string }>(url, { method: "POST", form });
      streamRef.current?.getTracks().forEach((t) => t.stop());
      router.replace(`/strips/${strip.id}${props.mode === "join" ? "?fresh=1" : ""}`);
      router.refresh();
    } catch (err) {
      setSaveError((err as Error).message);
      setPhase("summary");
    }
  }

  const shown = shots[current];
  const showVideo = phase === "live" || phase === "countdown";
  const done = shots.filter(Boolean).length;
  const word = poseWord(poseCount);
  const canChoose = props.mode === "start" && done === 0 && phase === "live";

  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col">
      <div className="mb-3 flex items-center justify-between">
        <Link href="/home" className="rounded-full px-3 py-2 text-sm font-semibold text-muted hover:bg-paper-deep hover:text-ink">
          ← Leave booth
        </Link>
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-muted" aria-live="polite">
          {phase === "summary" || phase === "saving" ? `${done} of ${poseCount} ready` : `Pose ${current + 1} of ${poseCount}`}
        </p>
      </div>

      {canChoose && (
        <div className="mb-3 flex items-center justify-between gap-3">
          <p id="pose-count-label" className="text-sm font-semibold">
            How many poses?
          </p>
          <div role="radiogroup" aria-labelledby="pose-count-label" className="flex gap-1 rounded-full bg-paper-deep p-1">
            {POSE_CHOICES.map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={n === poseCount}
                aria-label={`${n} poses`}
                onClick={() => choosePoseCount(n)}
                className={`h-9 w-9 rounded-full font-mono text-sm font-semibold transition ${n === poseCount ? "bg-ink text-paper" : "text-ink-soft hover:bg-paper"}`}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Viewfinder */}
      <div className={`relative aspect-square w-full overflow-hidden rounded-[28px] bg-film shadow-xl ${phase === "summary" || phase === "saving" ? "hidden" : ""}`}>
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          aria-label="Camera preview"
          className={`absolute inset-0 h-full w-full -scale-x-100 object-cover contrast-[1.1] grayscale ${showVideo ? "" : "invisible"}`}
        />
        {showVideo && ghostOn && ghostIds[current] && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/api/photos/${ghostIds[current]}`} alt="" className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-35" />
        )}
        {phase === "review" && shown && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={shown.url} alt={`Your pose ${current + 1}`} className="absolute inset-0 h-full w-full object-cover" />
        )}
        {phase === "countdown" && (
          <div className="absolute inset-0 flex items-center justify-center" aria-live="assertive">
            <span key={count} className="animate-pop font-display text-[9rem] font-extrabold text-paper drop-shadow-[0_4px_20px_rgba(0,0,0,0.5)]">
              {count}
            </span>
          </div>
        )}
        {flash > 0 && <div key={flash} className="animate-flash pointer-events-none absolute inset-0 bg-white" />}
        {cam.status === "starting" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-paper/80">
            <span className="h-6 w-6 animate-spin rounded-full border-2 border-paper/30 border-t-paper" />
            <p className="font-mono text-xs uppercase tracking-[0.2em]">Waking up the camera…</p>
            <p className="max-w-[16rem] text-center text-xs text-paper/50">If your browser asks, allow camera access.</p>
          </div>
        )}
        {cam.status === "error" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-8 text-center text-paper">
            <p className="font-display text-2xl font-bold">No camera, no booth.</p>
            <p className="text-sm text-paper/75">{cam.message}</p>
            <button type="button" onClick={startCamera} className={`${btn.primary} bg-paper text-ink hover:bg-white`}>
              Try again
            </button>
          </div>
        )}
        {/* corner marks */}
        <div className="pointer-events-none absolute inset-4 rounded-2xl border border-paper/15" />
      </div>

      {/* Controls */}
      {(phase === "live" || phase === "countdown") && (
        <div className="mt-5 flex items-center justify-between gap-3">
          {props.mode === "join" ? (
            <button
              type="button"
              onClick={() => setGhostOn((g) => !g)}
              aria-pressed={ghostOn}
              className="w-24 rounded-full border-2 border-line px-3 py-2 text-xs font-semibold"
            >
              Guide {ghostOn ? "on" : "off"}
            </button>
          ) : (
            <span className="w-24" />
          )}
          <button
            type="button"
            onClick={shoot}
            disabled={cam.status !== "ready" || phase !== "live"}
            aria-label={`Take pose ${current + 1}`}
            className="group grid h-20 w-20 place-items-center rounded-full border-4 border-ink bg-paper transition active:scale-95 disabled:opacity-40"
          >
            <span className="h-14 w-14 rounded-full bg-ink transition group-hover:scale-95" />
          </button>
          <span className="w-24 text-right font-mono text-[10px] uppercase leading-tight tracking-[0.15em] text-muted">
            {props.mode === "join" ? `${props.partnerName}'s pose shows faintly` : "Space bar works too"}
          </span>
        </div>
      )}

      {phase === "review" && (
        <div className="mt-5 grid grid-cols-2 gap-3">
          <button type="button" onClick={() => retake(current)} className={btn.secondary}>
            Retake
          </button>
          <button type="button" onClick={keep} className={btn.primary}>
            {shots.every((s, i) => s || i === current) ? "Keep · review all" : "Keep · next pose"}
          </button>
        </div>
      )}

      {(phase === "summary" || phase === "saving") && (
        <div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight">Looking good.</h1>
          <p className="mt-1 text-ink-soft">Tap any pose to retake it. Saving sends your {word} to {props.mode === "start" ? props.partnerName : "the strip"}.</p>
          <div className="mt-5 grid grid-cols-2 gap-2 rounded-2xl bg-film p-2">
            {shots.map((s, i) => (
              <button
                key={i}
                type="button"
                disabled={phase === "saving"}
                onClick={() => retake(i)}
                className="group relative aspect-square overflow-hidden rounded-xl"
                aria-label={`Retake pose ${i + 1}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {s && <img src={s.url} alt="" className="h-full w-full object-cover" />}
                <span className="absolute bottom-2 left-2 rounded-full bg-film/80 px-2 py-0.5 font-mono text-[10px] uppercase tracking-widest text-paper opacity-90 group-hover:bg-paper group-hover:text-ink">
                  {i + 1} · retake
                </span>
              </button>
            ))}
          </div>
          {saveError && (
            <div className="mt-4">
              <Notice tone="error">{saveError}</Notice>
            </div>
          )}
          <button type="button" onClick={save} disabled={phase === "saving"} className={`${btn.primary} mt-5 w-full`}>
            {phase === "saving" ? `Saving your ${word}…` : saveError ? "Try saving again" : props.mode === "start" ? `Save & send to ${props.partnerName}` : "Save & finish the strip"}
          </button>
        </div>
      )}

      {/* progress */}
      {phase !== "summary" && phase !== "saving" && (
        <div className="mt-6 grid gap-2" style={{ gridTemplateColumns: `repeat(${poseCount}, minmax(0, 1fr))` }} aria-label="Your poses so far">
          {shots.map((s, i) => (
            <button
              key={i}
              type="button"
              onClick={() => s && phase !== "countdown" && retake(i)}
              disabled={!s || phase === "countdown"}
              className={`relative aspect-square overflow-hidden rounded-xl border-2 ${i === current ? "border-ink" : "border-line"} bg-paper-deep`}
              aria-label={s ? `Pose ${i + 1}, tap to retake` : `Pose ${i + 1}, not taken yet`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {s ? <img src={s.url} alt="" className="h-full w-full object-cover" /> : <span className="font-mono text-xs text-muted">{i + 1}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
