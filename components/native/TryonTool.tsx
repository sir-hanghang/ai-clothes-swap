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
import { useCloudTryon } from "./useCloudTryon";
import type { UiStrings } from "@/lib/ui-strings";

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

  const cloud = useCloudTryon();
  const { balance } = cloud;
  const working = phase === "working";
  const ready = Boolean(personFileRef.current && garmentFileRef.current);
  const stageText = [t.stageModel, t.stageRead, t.stageFit, t.stageCompose][stage] ?? t.stageModel;
  const hint = !personFileRef.current ? t.hintPersonMissing : !garmentFileRef.current ? t.hintGarmentMissing : null;
  const frameState = phase === "selected" ? "idle" : phase;

  const revokeResult = () => {
    cloud.clear();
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
      cloud.clear();
    setResult((prev) => {
        if (prev) URL.revokeObjectURL(prev.url);
        return { url, meta };
      });
      setPhase("result");
    }, "image/png");
  };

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
    if (working || cloud.stage) return;
    cloud.clear();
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
    let canvas: HTMLCanvasElement;
    try {
      canvas = drawComposite(personBmpRef.current!, garmentBmpRef.current!, fitW, fitY, fitO, t.labelOriginal, t.labelResult);
    } catch {
      setPhase("error");
      return;
    }
    await wait(STAGE_WAIT[3]);
    if (runTokenRef.current !== token) return;
    setProgress(100);
    drawnKeyRef.current = fitKey(fitW, fitY, fitO);
    publishResult(canvas);
  };

  // A fine-tune change re-renders the finished picture in place.
  useEffect(() => {
    if (phase !== "result") return;
    const key = fitKey(fitW, fitY, fitO);
    if (drawnKeyRef.current === key) return;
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
        <span role="status">{stageText}</span>
        <span className="tryon-dots" aria-hidden="true">
          {[0, 1, 2, 3].map((index) => (
            <span key={index} className="tryon-dot" data-done={index < stage ? "true" : undefined} />
          ))}
        </span>
      </div>
    </div>
  );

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
              disabled={!!cloud.stage}
              aria-disabled={!ready && !working ? true : undefined}
              aria-busy={working || undefined}
              data-tool-action="start"
              onClick={() => void start()}
            >
              {working ? t.startWorking : ready ? t.startReady : t.startNotReady}
            </PrimaryAction>
          </div>
          {(balance || cloud.issue) && <div className="tryon-note">
            {balance && <strong>{t.cloudBalance.replace('{tier}', balance.tier).replace('{count}', String(balance.credits_remaining))} </strong>}
            <button type="button" disabled={!!cloud.stage} onClick={() => void cloud.refresh()}>{t.cloudRefresh}</button>
            {cloud.issue && <p role="alert">{t[cloud.issue]}</p>}
            {balance && (!balance.available || (!cloud.pending && balance.credits_remaining < 1) ?
              !cloud.issue && <p>{balance.available ? t.cloudEmpty : t.cloudUnavailable}</p> : <>
              <p>{t.cloudConsent}</p>
              <button className="ss-secondary" type="button" aria-busy={!!cloud.stage}
                disabled={working || !!cloud.stage || (!cloud.pending && (!ready || !!errorSlot))}
                onClick={() => void cloud.run(personFileRef.current, garmentFileRef.current)}>
                {cloud.stage ? t[cloud.stage] : cloud.pending ? t.cloudResume : t.cloudRun}
              </button>
            </>)}
          </div>}
        </div>
        <div className="ss-mirror-panel tryon-panel tryon-result-panel">
          <h2 className="tryon-panel-title">{t.resultTitle}</h2>
          {working ? progressNode : null}
          {cloud.stage ? <div role="status">
            <p>{t[cloud.stage]}</p><progress aria-label={t[cloud.stage]} />
          </div> : cloud.image ? (
            <div className="tryon-screen tryon-result" data-tool-output>
              <img className="tryon-result-img" src={cloud.image} alt={t.resultAlt} />
              <p role="status">{t.cloudDone}</p>
              <a className="ss-secondary" href={cloud.image} download={cloud.image.startsWith('data:image/png') ? 'tryon.png' : 'tryon.jpg'} data-tool-action="download">{t.cloudDownload}</a>
            </div>
          ) : phase === "result" && result ? (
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
