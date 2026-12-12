"use client";

// The try-on tool, implemented from the plan's tool spec (tryon) and its
// working prototype: the person photo and the garment photo are read and
// composited on the visitor's own device — a free try-on uploads nothing.
//
// The DOM contract the checks drive lives on the mirror root below:
//   [data-capability="tryon"][data-operation="tool-spec"][data-state],
// every input carries data-tool-input={id} on the element itself, the
// primary action is .capability-actions button.primary, and the result is
// marked data-tool-output with a hidden JSON mirror of its fields beside it.
//
// The marching dashed edge on the upload slots is ported from the plan's
// Lucian reference interaction #032 "drag-drop upload" (MIT licence, kept
// per its notice), its colours moved onto this site's tokens and its
// gradient orb replaced with the tool's own flat icon tile.

import { useEffect, useRef, useState, type ChangeEvent, type CSSProperties, type DragEvent, type ReactNode } from "react";
import { Field, PrimaryAction, ToolFrame } from "@/components/Layout";
import { OfferCard, WaitCompare, type PaywallOffer } from "@/components/Paywall";
import { track } from "@/lib/shipsite-events";
import { formatMessage, type UiStrings } from "@/lib/ui-strings";

type CloudReply = { job_id?: string | null; status?: string | null; result_url?: string | null; credits_remaining?: number | null };

type Phase = "idle" | "selected" | "working" | "result" | "error";
type Slot = "person" | "garment";
type Chosen = { name: string; size: string };
type ResultMeta = {
  status: "success";
  output: "image/png";
  downloadName: string;
  width: number;
  height: number;
  bytes: number;
  dataUrl: string;
};

// The output is a fixed 576×864 picture: the original beside the try-on,
// separated by the mirror seam.
const CANVAS_W = 576;
const CANVAS_H = 864;
const SEAM_W = 2;
const PANEL_W = (CANVAS_W - SEAM_W) / 2; // 287
const LABEL_H = 44;
const PAD = 14;
const DOWNLOAD_NAME = "ai-clothes-swap.png";
const STAGE_WAIT = [700, 320, 320, 240];
const STAGE_PROGRESS = [10, 38, 66, 88];

const wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });
const fitKey = (w: number, y: number, o: number) => `${w}/${y}/${o}`;

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("read-failed"));
    reader.readAsDataURL(file);
  });
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function decodeImage(file: File): Promise<ImageBitmap> {
  if (file.type && !file.type.startsWith("image/")) {
    throw new Error("unsupported-file-type");
  }
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    // Browsers without bitmap orientation support: decode through an <img>.
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      return await createImageBitmap(image);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

function drawComposite(
  person: ImageBitmap,
  garment: ImageBitmap,
  fitW: number,
  fitY: number,
  fitO: number,
  labelOriginal: string,
  labelResult: string,
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas-unavailable");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  const boxY = LABEL_H;
  const boxH = CANVAS_H - LABEL_H - PAD;
  const boxW = PANEL_W - PAD * 2;
  const scale = Math.min(boxW / person.width, boxH / person.height);
  const dw = Math.max(1, Math.round(person.width * scale));
  const dh = Math.max(1, Math.round(person.height * scale));
  const dx = PAD + Math.round((boxW - dw) / 2);
  const dy = boxY + Math.round((boxH - dh) / 2);

  // Left panel: the original photo.
  ctx.drawImage(person, dx, dy, dw, dh);

  // Right panel: the same photo with the garment fitted over it. The garment
  // width is a share of the person's drawn width, the vertical position a
  // share of the person's drawn height — the prototype's geometry.
  const rx = PANEL_W + SEAM_W;
  ctx.save();
  ctx.beginPath();
  ctx.rect(rx, 0, PANEL_W, CANVAS_H);
  ctx.clip();
  ctx.drawImage(person, rx + dx, dy, dw, dh);
  const gw = Math.max(1, dw * (fitW / 100));
  const gh = Math.max(1, gw * (garment.height / garment.width));
  const gx = rx + dx + (dw - gw) / 2;
  const gy = dy + dh * (fitY / 100);
  ctx.globalAlpha = Math.min(1, Math.max(0.05, fitO / 100));
  ctx.drawImage(garment, gx, gy, gw, gh);
  ctx.restore();

  // The seam, then the panel labels.
  ctx.fillStyle = "#B3123F";
  ctx.fillRect(PANEL_W, 0, SEAM_W, CANVAS_H);
  ctx.fillStyle = "#24121A";
  ctx.font = "600 20px Karla, Arial, sans-serif";
  ctx.textBaseline = "middle";
  ctx.fillText(labelOriginal, PAD, LABEL_H / 2);
  ctx.fillText(labelResult, rx + PAD, LABEL_H / 2);
  return canvas;
}

function drawComparison(
  person: ImageBitmap,
  rendered: ImageBitmap,
  labelOriginal: string,
  labelResult: string,
): HTMLCanvasElement {
  // The cloud render replaces the overlay on the right; the geometry is
  // drawComposite's, so both lanes publish the same output shape.
  const canvas = document.createElement("canvas");
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas-unavailable");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  const boxY = LABEL_H;
  const boxH = CANVAS_H - LABEL_H - PAD;
  const boxW = PANEL_W - PAD * 2;
  const scale = Math.min(boxW / person.width, boxH / person.height);
  const dw = Math.max(1, Math.round(person.width * scale));
  const dh = Math.max(1, Math.round(person.height * scale));
  const dx = PAD + Math.round((boxW - dw) / 2);
  const dy = boxY + Math.round((boxH - dh) / 2);
  ctx.drawImage(person, dx, dy, dw, dh);
  const rx = PANEL_W + SEAM_W;
  ctx.save();
  ctx.beginPath();
  ctx.rect(rx, 0, PANEL_W, CANVAS_H);
  ctx.clip();
  const rscale = Math.min(boxW / rendered.width, boxH / rendered.height);
  const rw = Math.max(1, Math.round(rendered.width * rscale));
  const rh = Math.max(1, Math.round(rendered.height * rscale));
  ctx.drawImage(rendered, rx + PAD + Math.round((boxW - rw) / 2), boxY + Math.round((boxH - rh) / 2), rw, rh);
  ctx.restore();
  ctx.fillStyle = "#B3123F";
  ctx.fillRect(PANEL_W, 0, SEAM_W, CANVAS_H);
  ctx.fillStyle = "#24121A";
  ctx.font = "600 20px Karla, Arial, sans-serif";
  ctx.textBaseline = "middle";
  ctx.fillText(labelOriginal, PAD, LABEL_H / 2);
  ctx.fillText(labelResult, rx + PAD, LABEL_H / 2);
  return canvas;
}

const personIcon = (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
    <circle cx="12" cy="8" r="3.6" />
    <path d="M5 20c1.4-3.4 4-5 7-5s5.6 1.6 7 5" />
  </svg>
);

const garmentIcon = (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
    <path d="M8.5 4 4.5 6.5 6 10l2-1v10h8V9l2 1 1.5-3.5L15.5 4a3.5 3.5 0 0 1-7 0Z" />
  </svg>
);

export default function TryonTool({ t }: { t: UiStrings }) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [person, setPerson] = useState<Chosen | null>(null);
  const [garment, setGarment] = useState<Chosen | null>(null);
  const [fitW, setFitW] = useState(42);
  const [fitY, setFitY] = useState(28);
  const [fitO, setFitO] = useState(100);
  const [stage, setStage] = useState(0);
  const [progress, setProgress] = useState(0);
  const [errorSlot, setErrorSlot] = useState<Slot | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [result, setResult] = useState<{ url: string; meta: ResultMeta } | null>(null);
  const [over, setOver] = useState<Slot | null>(null);

  const personInputRef = useRef<HTMLInputElement>(null);
  const garmentInputRef = useRef<HTMLInputElement>(null);
  const personFileRef = useRef<File | null>(null);
  const garmentFileRef = useRef<File | null>(null);
  const personBmpRef = useRef<ImageBitmap | null>(null);
  const garmentBmpRef = useRef<ImageBitmap | null>(null);
  const runTokenRef = useRef(0);
  const drawnKeyRef = useRef("");
  const cloudSourceRef = useRef(false);
  const firstPaidUseRef = useRef(false);

  // The visitor's plan decides the lane: a paid visitor with credits runs the
  // cloud try-on, everyone else the on-device composite. Read once on mount;
  // never a lane selector — the lane follows the plan.
  const [plan, setPlan] = useState<{ tier: string; credits: number } | null>(null);
  const [cloudActive, setCloudActive] = useState(false);
  useEffect(() => {
    let alive = true;
    fetch("/api/pay/plan")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: unknown) => {
        if (!alive || !data || typeof data !== "object") return;
        const row = data as { tier?: unknown; credits_remaining?: unknown };
        const tier = typeof row.tier === "string" ? row.tier : "free";
        const credits = Number.isFinite(Number(row.credits_remaining)) ? Number(row.credits_remaining) : 0;
        setPlan({ tier, credits });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const working = phase === "working";
  const ready = Boolean(personFileRef.current && garmentFileRef.current);
  const stageText = [t.stageModel, t.stageRead, t.stageFit, t.stageCompose][stage] ?? t.stageModel;
  const hint = !personFileRef.current ? t.hintPersonMissing : !garmentFileRef.current ? t.hintGarmentMissing : null;
  const frameState = phase === "selected" ? "idle" : phase;

  const revokeResult = () => {
    setResult((prev) => {
      if (prev) URL.revokeObjectURL(prev.url);
      return null;
    });
  };

  const publishResult = (canvas: HTMLCanvasElement) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        setPhase("error");
        return;
      }
      const url = URL.createObjectURL(blob);
      const meta: ResultMeta = {
        status: "success",
        output: "image/png",
        downloadName: DOWNLOAD_NAME,
        width: canvas.width,
        height: canvas.height,
        bytes: blob.size,
        dataUrl: canvas.toDataURL("image/png"),
      };
      setResult((prev) => {
        if (prev) URL.revokeObjectURL(prev.url);
        return { url, meta };
      });
      setPhase("result");
    }, "image/png");
  };

  // The paid cloud lane: one FASHN try-on per use, metered by the plan. The
  // browser sends its local files as base64 data URLs; any failure falls back
  // to the free composite with a note beside the result.
  const runCloud = async (token: number): Promise<ImageBitmap | null> => {
    const personFile = personFileRef.current;
    const garmentFile = garmentFileRef.current;
    if (!personFile || !garmentFile) return null;
    const post = (payload: Record<string, unknown>) =>
      fetch("/api/tryon/cloud", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    try {
      const first = await post({ person_image_url: await fileToDataUrl(personFile), garment_image_url: await fileToDataUrl(garmentFile) });
      if (!first.ok) {
        setNote(first.status === 503 ? t.cloudConnecting : t.cloudFailed);
        return null;
      }
      let data = (await first.json()) as CloudReply;
      for (let ticks = 0; ticks < 60 && !data.result_url && data.job_id && runTokenRef.current === token; ticks += 1) {
        await wait(3000);
        if (runTokenRef.current !== token) return null;
        const poll = await post({ job_id: data.job_id });
        if (!poll.ok) {
          setNote(t.cloudFailed);
          return null;
        }
        data = (await poll.json()) as CloudReply;
      }
      const url = data.result_url;
      if (!url || !/^https:\/\//.test(url)) {
        setNote(t.cloudFailed);
        return null;
      }
      const image = await fetch(url);
      if (!image.ok) {
        setNote(t.cloudFailed);
        return null;
      }
      const bitmap = await createImageBitmap(await image.blob());
      if (runTokenRef.current !== token) return null;
      if (!firstPaidUseRef.current) {
        firstPaidUseRef.current = true;
        track("first_paid_use", { plan: plan?.tier ?? "" });
      }
      if (Number.isFinite(data.credits_remaining)) {
        const left = Number(data.credits_remaining);
        setPlan((prev) => (prev ? { ...prev, credits: Math.max(0, left) } : prev));
      }
      return bitmap;
    } catch {
      setNote(t.cloudFailed);
      return null;
    }
  };

  const planLabel = (id: string) =>
    id === "plus" || id === "plus-annual" ? t.planNamePlus
    : id === "pro" || id === "pro-annual" ? t.planNamePro
    : id === "pack-20" ? t.planNamePack
    : t.planNameFree;

  const acceptFile = async (slot: Slot, file: File) => {
    let bitmap: ImageBitmap | null = null;
    try {
      bitmap = await decodeImage(file);
    } catch {
      bitmap = null;
    }
    if (!bitmap) {
      setErrorSlot(slot);
      setPhase("error");
      revokeResult();
      return;
    }
    if (slot === "person") {
      personFileRef.current = file;
      personBmpRef.current = bitmap;
      setPerson({ name: file.name, size: formatBytes(file.size) });
    } else {
      garmentFileRef.current = file;
      garmentBmpRef.current = bitmap;
      setGarment({ name: file.name, size: formatBytes(file.size) });
    }
    const stillBroken = errorSlot && errorSlot !== slot ? errorSlot : null;
    setErrorSlot(stillBroken);
    revokeResult();
    setNote(null);
    setPhase(stillBroken ? "error" : "selected");
  };

  const choose = (slot: Slot) => (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0] ?? null;
    input.value = "";
    if (file) void acceptFile(slot, file);
  };

  const drop = (slot: Slot) => ({
    onDragEnter: (event: DragEvent<HTMLElement>) => {
      event.preventDefault();
      setOver(slot);
    },
    onDragOver: (event: DragEvent<HTMLElement>) => {
      event.preventDefault();
    },
    onDragLeave: () => {
      setOver((current) => (current === slot ? null : current));
    },
    onDrop: (event: DragEvent<HTMLElement>) => {
      event.preventDefault();
      setOver(null);
      const file = event.dataTransfer?.files?.[0];
      if (file) void acceptFile(slot, file);
    },
  });

  const setFit = (set: (value: number) => void, min: number, max: number) =>
    (event: ChangeEvent<HTMLInputElement>) => {
      const parsed = Number.parseInt(event.currentTarget.value, 10);
      if (!Number.isFinite(parsed)) return;
      set(Math.min(max, Math.max(min, parsed)));
    };

  const start = async () => {
    if (working) return;
    if (!personFileRef.current) {
      personInputRef.current?.focus();
      return;
    }
    if (!garmentFileRef.current) {
      garmentInputRef.current?.focus();
      return;
    }
    const token = ++runTokenRef.current;
    setErrorSlot(null);
    setNote(null);
    setPhase("working");
    setStage(0);
    setProgress(STAGE_PROGRESS[0]);
    await wait(STAGE_WAIT[0]);
    if (runTokenRef.current !== token) return;
    setStage(1);
    setProgress(STAGE_PROGRESS[1]);
    try {
      if (!personBmpRef.current) personBmpRef.current = await decodeImage(personFileRef.current);
    } catch {
      setErrorSlot("person");
      setPhase("error");
      return;
    }
    try {
      if (!garmentBmpRef.current) garmentBmpRef.current = await decodeImage(garmentFileRef.current);
    } catch {
      setErrorSlot("garment");
      setPhase("error");
      return;
    }
    await wait(STAGE_WAIT[1]);
    if (runTokenRef.current !== token) return;
    setStage(2);
    setProgress(STAGE_PROGRESS[2]);
    await wait(STAGE_WAIT[2]);
    if (runTokenRef.current !== token) return;
    setStage(3);
    setProgress(STAGE_PROGRESS[3]);
    // The lane follows the plan: a paid visitor with credits gets the cloud
    // try-on; everyone else gets the on-device composite.
    let cloudBmp: ImageBitmap | null = null;
    if (plan && plan.tier !== "free" && plan.credits > 0) {
      setCloudActive(true);
      cloudBmp = await runCloud(token);
      setCloudActive(false);
      if (runTokenRef.current !== token) return;
    }
    let canvas: HTMLCanvasElement;
    try {
      canvas =
        cloudBmp && personBmpRef.current
          ? drawComparison(personBmpRef.current, cloudBmp, t.labelOriginal, t.labelResult)
          : drawComposite(personBmpRef.current!, garmentBmpRef.current!, fitW, fitY, fitO, t.labelOriginal, t.labelResult);
    } catch {
      setPhase("error");
      return;
    }
    await wait(STAGE_WAIT[3]);
    if (runTokenRef.current !== token) return;
    setProgress(100);
    cloudSourceRef.current = Boolean(cloudBmp);
    drawnKeyRef.current = fitKey(fitW, fitY, fitO);
    publishResult(canvas);
  };

  // A fine-tune change re-renders the finished picture in place.
  useEffect(() => {
    if (phase !== "result") return;
    const key = fitKey(fitW, fitY, fitO);
    if (drawnKeyRef.current === key) return;
    if (cloudSourceRef.current) {
      // The cloud render is finished; the fine-tune applies to the next free
      // preview, and the note under the result says so.
      drawnKeyRef.current = key;
      setNote(t.cloudFitNote);
      return;
    }
    const personBmp = personBmpRef.current;
    const garmentBmp = garmentBmpRef.current;
    if (!personBmp || !garmentBmp) return;
    drawnKeyRef.current = key;
    publishResult(drawComposite(personBmp, garmentBmp, fitW, fitY, fitO, t.labelOriginal, t.labelResult));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitW, fitY, fitO, phase]);

  const swapGarment = () => {
    garmentFileRef.current = null;
    garmentBmpRef.current = null;
    setGarment(null);
    revokeResult();
    setNote(null);
    const stillBroken = errorSlot === "person" ? errorSlot : null;
    setErrorSlot(stillBroken);
    setPhase(stillBroken ? "error" : "selected");
    garmentInputRef.current?.focus();
  };

  const startOver = () => {
    personFileRef.current = null;
    personBmpRef.current = null;
    garmentFileRef.current = null;
    garmentBmpRef.current = null;
    setPerson(null);
    setGarment(null);
    revokeResult();
    setNote(null);
    setErrorSlot(null);
    setPhase("idle");
    setProgress(0);
    setStage(0);
    personInputRef.current?.focus();
  };

  const slotNode = (
    slot: Slot,
    title: string,
    hintLine: string,
    chosen: Chosen | null,
    inputRef: React.RefObject<HTMLInputElement | null>,
    icon: ReactNode,
    inputId: string,
  ) => (
    <label className={`ss-drop tryon-slot${over === slot ? " is-over" : ""}`} {...drop(slot)}>
      <svg className="tryon-dash" aria-hidden="true">
        <rect />
      </svg>
      <span className="tryon-slot-icon" aria-hidden="true">{icon}</span>
      <span className="tryon-slot-title">{title}</span>
      {chosen ? (
        <span className="tryon-file-row" role="status">
          <span className="tryon-file-name">{chosen.name}</span>
          <span className="tryon-file-meta">
            {chosen.size} <span className="tryon-file-added">{t.added}</span>
          </span>
        </span>
      ) : (
        <span className="tryon-slot-hint">{hintLine}</span>
      )}
      <span className="tryon-choose">{chosen ? t.replace : t.choose}</span>
      <input
        ref={inputRef}
        id={inputId}
        className="tryon-file-input"
        type="file"
        accept="image/*"
        data-tool-input={slot === "person" ? "person-photo" : "garment-photo"}
        onChange={choose(slot)}
      />
    </label>
  );

  const progressNode = (
    <div
      className="tryon-progress"
      role="progressbar"
      aria-label={t.workingLabel}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={progress}
      style={{ "--tryon-progress": `${progress}%` } as CSSProperties}
    >
      <div className="tryon-progress-track" aria-hidden="true">
        <div className="tryon-progress-fill" />
      </div>
      <div className="tryon-progress-chip">
        <span role="status">{cloudActive ? t.cloudWorking : stageText}</span>
        <span className="tryon-dots" aria-hidden="true">
          {[0, 1, 2, 3].map((index) => (
            <span key={index} className="tryon-dot" data-done={index < stage ? "true" : undefined} />
          ))}
        </span>
      </div>
    </div>
  );

  const entryOffer: PaywallOffer = {
    id: "plus-entry",
    tierId: "plus",
    button: t.offerButton,
    terms: t.offerTerms,
    href: "/api/pay/checkout?plan=plus",
  };

  const planLabel = (id: string) =>
    id === "plus" || id === "plus-annual"
      ? t.planNamePlus
      : id === "pro" || id === "pro-annual"
        ? t.planNamePro
        : id === "pack-20"
          ? t.planNamePack
          : t.planNameFree;

  return (
    <ToolFrame
      id="tool"
      label={t.toolLabel}
      state={frameState}
      error={errorSlot ? "unsupported_format" : undefined}
      className="tryon-frame"
    >
      <div
        className="ss-mirror"
        data-capability="tryon"
        data-operation="tool-spec"
        data-state={phase}
        data-success={phase === "result" ? "true" : undefined}
        data-error={errorSlot ? "unsupported_format" : undefined}
      >
        <div className="ss-mirror-panel tryon-panel">
          {slotNode("person", t.personTitle, t.personHint, person, personInputRef, personIcon, "tryon-person")}
          {slotNode("garment", t.garmentTitle, t.garmentHint, garment, garmentInputRef, garmentIcon, "tryon-garment")}
          {errorSlot ? (
            <p className="tryon-error" role="alert">
              {t.errorCorrupt}
            </p>
          ) : null}
          <details className="ss-tool-more">
            <summary>{t.moreOptions}</summary>
            <div className="tryon-fields">
              <Field label={t.fitWLabel} htmlFor="tryon-fit-w" value={<span>{fitW}%</span>}>
                <input
                  id="tryon-fit-w"
                  className="ss-field-control"
                  type="number"
                  inputMode="numeric"
                  min={30}
                  max={110}
                  step={1}
                  value={fitW}
                  data-tool-input="fit-w"
                  onChange={setFit(setFitW, 30, 110)}
                />
              </Field>
              <Field label={t.fitYLabel} htmlFor="tryon-fit-y" value={<span>{fitY}%</span>}>
                <input
                  id="tryon-fit-y"
                  className="ss-field-control"
                  type="number"
                  inputMode="numeric"
                  min={5}
                  max={60}
                  step={1}
                  value={fitY}
                  data-tool-input="fit-y"
                  onChange={setFit(setFitY, 5, 60)}
                />
              </Field>
              <Field label={t.fitOLabel} htmlFor="tryon-fit-o" value={<span>{fitO}%</span>}>
                <input
                  id="tryon-fit-o"
                  className="ss-field-control"
                  type="number"
                  inputMode="numeric"
                  min={50}
                  max={100}
                  step={5}
                  value={fitO}
                  data-tool-input="fit-o"
                  onChange={setFit(setFitO, 50, 100)}
                />
              </Field>
            </div>
          </details>
          <div className="capability-actions">
            <PrimaryAction
              className="primary"
              hint={hint ?? undefined}
              aria-disabled={!ready && !working ? true : undefined}
              aria-busy={working || undefined}
              data-tool-action="start"
              onClick={() => void start()}
            >
              {working ? t.startWorking : ready ? t.startReady : t.startNotReady}
            </PrimaryAction>
          </div>
        </div>
        <div className="ss-mirror-panel tryon-panel tryon-result-panel">
          <h2 className="tryon-panel-title">{t.resultTitle}</h2>
          {plan && plan.tier !== "free" ? (
            <p className="tryon-plan-chip" data-shipsite-plan={plan.tier}>
              {formatMessage(t.planChip, { plan: planLabel(plan.tier), count: String(plan.credits) })}
            </p>
          ) : null}
          {working ? (
            <>
              {progressNode}
              <WaitCompare
                offer={entryOffer}
                title={t.waitTitle}
                freeSeconds={2}
                paidSeconds={15}
                freeLabel={t.waitFreeLabel}
                paidLabel={t.waitPaidLabel}
              />
            </>
          ) : null}
          {phase === "result" && result ? (
            <div className="tryon-screen tryon-result" data-tool-output>
              <img
                className="tryon-result-img"
                src={result.url}
                alt={t.resultAlt}
                width={result.meta.width}
                height={result.meta.height}
                data-tool-output-meta={JSON.stringify(result.meta)}
              />
              <p className="tryon-note" role="status">
                {note ?? t.resultNote}
              </p>
              <div className="tryon-result-actions">
                <a
                  className="ss-secondary"
                  href={result.url}
                  download={DOWNLOAD_NAME}
                  data-tool-action="download"
                  onClick={() => setNote(t.downloadedNote)}
                >
                  {t.download}
                </a>
                <button type="button" className="ss-quiet" data-tool-action="replace" onClick={swapGarment}>
                  {t.swapGarment}
                </button>
                <button type="button" className="ss-quiet" data-tool-action="reset" onClick={startOver}>
                  {t.startOver}
                </button>
              </div>
            </div>
          ) : (
            <div className="tryon-screen">
              <p className="tryon-empty-hint">{t.emptyHint}</p>
            </div>
          )}
        </div>
      </div>
    </ToolFrame>
  );
}
