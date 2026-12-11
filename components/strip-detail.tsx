"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/client";
import { drawStrip, stripAspectRatio } from "@/lib/strip-render";
import { poseWord } from "@/lib/poses";
import type { StripView } from "@/lib/strips";
import { btn, Notice } from "./ui";

const NOTE_MAX = 280;

function photoUrls(ids: (string | null)[]) {
  return ids.map((id) => (id ? `/api/photos/${id}` : null));
}

export function StripDetail({ strip }: { strip: StripView }) {
  const router = useRouter();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [note, setNote] = useState(strip.note);
  const [savedNote, setSavedNote] = useState(strip.note);
  const [drawn, setDrawn] = useState(false);
  const [noteState, setNoteState] = useState<"idle" | "saving" | "saved">("idle");
  const [noteError, setNoteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const complete = strip.status === "complete";

  useEffect(() => {
    let cancelled = false;
    const c = canvasRef.current;
    if (!c) return;
    drawStrip(c, {
      leftName: strip.left.member.name,
      rightName: strip.right.member.name,
      leftUrls: photoUrls(strip.left.photoIds),
      rightUrls: photoUrls(strip.right.photoIds),
      date: strip.completedAt ?? strip.createdAt,
      note: savedNote,
    }).then(() => !cancelled && setDrawn(true));
    return () => {
      cancelled = true;
    };
  }, [strip, savedNote]);

  async function saveNote() {
    setNoteState("saving");
    setNoteError(null);
    try {
      const updated = await api<StripView>(`/api/strips/${strip.id}`, { method: "PATCH", json: { note } });
      setSavedNote(updated.note);
      setNote(updated.note);
      setNoteState("saved");
      setTimeout(() => setNoteState("idle"), 2000);
    } catch (e) {
      setNoteError((e as Error).message);
      setNoteState("idle");
    }
  }

  function download() {
    canvasRef.current?.toBlob(
      (blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        const d = new Date(strip.completedAt ?? strip.createdAt).toISOString().slice(0, 10);
        a.href = url;
        a.download = `together-${d}.jpg`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      },
      "image/jpeg",
      0.92,
    );
  }

  async function confirmDelete() {
    setDeleting(true);
    setDeleteError(null);
    try {
      await api(`/api/strips/${strip.id}`, { method: "DELETE" });
      dialogRef.current?.close();
      router.replace(complete ? "/memories" : "/home");
      router.refresh();
    } catch (e) {
      setDeleteError((e as Error).message);
      setDeleting(false);
    }
  }

  const partner = strip.startedByMe ? strip.right.member.name : strip.left.member.name;

  return (
    <div className="grid gap-8 md:grid-cols-[minmax(0,340px)_1fr] md:items-start">
      <div className="relative mx-auto w-full max-w-[340px]">
        {!drawn && (
          <div className="flex w-full animate-pulse items-center justify-center rounded-md bg-film/90" style={{ aspectRatio: stripAspectRatio(strip.poses) }}>
            <span className="font-mono text-xs uppercase tracking-[0.2em] text-paper/60">Developing…</span>
          </div>
        )}
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={`Photo strip of ${strip.left.member.name} and ${strip.right.member.name}`}
          className={`w-full rounded-md shadow-[0_30px_60px_-25px_rgba(0,0,0,0.55)] ${drawn ? "" : "hidden"}`}
        />
      </div>

      <div className="space-y-6">
        {complete ? (
          <button type="button" onClick={download} disabled={!drawn} className={`${btn.primary} w-full`}>
            Download strip
          </button>
        ) : strip.myTurn ? (
          <a href={`/booth/${strip.id}`} className={`${btn.primary} w-full`}>
            Take your {poseWord(strip.poses)}
          </a>
        ) : (
          <Notice>
            Waiting for {partner} to take their {poseWord(strip.poses)}. The strip finishes itself when they do.
          </Notice>
        )}

        <div>
          <label htmlFor="note" className="block text-sm font-semibold">
            Memory note
          </label>
          <p className="text-xs text-muted">Printed under the date. Either of you can change it.</p>
          <textarea
            id="note"
            value={note}
            maxLength={NOTE_MAX}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            placeholder="Sunday call, both of us in pyjamas…"
            className="mt-2 block w-full resize-none rounded-2xl border-2 border-line bg-white/70 p-4 outline-none focus:border-ink"
          />
          <div className="mt-2 flex items-center justify-between">
            <span className="font-mono text-[11px] text-muted">
              {note.length}/{NOTE_MAX}
            </span>
            <button type="button" onClick={saveNote} disabled={note === savedNote || noteState === "saving"} className={`${btn.secondary} h-10 px-4 text-sm`}>
              {noteState === "saving" ? "Saving…" : noteState === "saved" ? "Saved ✓" : "Save note"}
            </button>
          </div>
          {noteError && (
            <div className="mt-2">
              <Notice tone="error">{noteError}</Notice>
            </div>
          )}
        </div>

        <div className="border-t border-line pt-6">
          <button type="button" onClick={() => dialogRef.current?.showModal()} className="text-sm font-semibold text-danger underline underline-offset-4">
            {complete ? "Delete this strip" : "Delete this session"}
          </button>
        </div>
      </div>

      <dialog
        ref={dialogRef}
        aria-labelledby="del-title"
        className="m-auto w-[min(92vw,420px)] rounded-3xl border border-line bg-paper p-0 text-ink backdrop:bg-ink/60 backdrop:backdrop-blur-sm"
      >
        <div className="p-6">
          <h2 id="del-title" className="font-display text-2xl font-extrabold">
            Delete for both of you?
          </h2>
          <p className="mt-2 text-ink-soft">
            This removes the {complete ? "strip and all 8 photos" : "session and its photos"} for you and {partner}, permanently. It can&apos;t be undone.
          </p>
          {deleteError && (
            <div className="mt-3">
              <Notice tone="error">{deleteError}</Notice>
            </div>
          )}
          <div className="mt-6 grid grid-cols-2 gap-3">
            <button type="button" onClick={() => dialogRef.current?.close()} className={btn.secondary} disabled={deleting}>
              Keep it
            </button>
            <button type="button" onClick={confirmDelete} className={btn.danger} disabled={deleting}>
              {deleting ? "Deleting…" : "Delete forever"}
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
