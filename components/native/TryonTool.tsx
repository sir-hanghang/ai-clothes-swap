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
import { overlayArt } from "./overlayArt";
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
  person: ImageBitmap | HTMLImageElement,
  garment: ImageBitmap | HTMLImageElement,
  fitW: number,
  fitY: number,
  fitO: number,
  labelOriginal: string,
  labelResult: string,
): HTMLCanvasElement {
  // HTMLImageElement (the example art) reports naturalWidth; a decoded
  // bitmap reports width. Both are read the same way here.
  const personW = "naturalWidth" in person ? person.naturalWidth : person.width;
  const personH = "naturalHeight" in person ? person.naturalHeight : person.height;
  const garmentW = "naturalWidth" in garment ? garment.naturalWidth : garment.width;
  const garmentH = "naturalHeight" in garment ? garment.naturalHeight : garment.height;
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
  const scale = Math.min(boxW / personW, boxH / personH);
  const dw = Math.max(1, Math.round(personW * scale));
  const dh = Math.max(1, Math.round(personH * scale));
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
  const gh = Math.max(1, gw * (garmentH / garmentW));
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

  const [exportError, setExportError] = useState(false);
  const [encoding, setEncoding] = useState(false);
  const revokeResult = () => {
    ++runTokenRef.current;
    setEncoding(false);
    setExportError(false);
    cloud.clear();
    setResult((prev) => {
      if (prev) URL.revokeObjectURL(prev.url);
      return null;
    });
  };

  const publishResult = async (person: ImageBitmap, garment: ImageBitmap) => {
    const token = ++runTokenRef.current;
    setEncoding(true);
    setExportError(false);
    try {
      const canvas = drawComposite(person, garment, fitW, fitY, fitO, t.labelOriginal, t.labelResult);
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
      if (token !== runTokenRef.current) return;
      if (!blob) throw new Error('PNG export failed');
      const meta: ResultMeta = {
        status: "success",
        output: "image/png",
        downloadName: DOWNLOAD_NAME,
        width: canvas.width,
        height: canvas.height,
        bytes: blob.size,
        dataUrl: canvas.toDataURL("image/png"),
      };
      const url = URL.createObjectURL(blob);
      drawnKeyRef.current = fitKey(fitW, fitY, fitO);
      cloud.clear();
      setResult((prev) => {
        if (prev) URL.revokeObjectURL(prev.url);
        return { url, meta };
      });
      setPhase("result");
    } catch {
      if (token !== runTokenRef.current) return;
      setExportError(true);
      if (!result) setPhase('selected');
    } finally {
      if (token === runTokenRef.current) setEncoding(false);
    }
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
    await wait(STAGE_WAIT[3]);
    if (runTokenRef.current !== token) return;
    setProgress(100);
    await publishResult(personBmpRef.current!, garmentBmpRef.current!);
  };

  // A fine-tune change re-renders the finished picture in place.
  useEffect(() => {
    if (phase !== "result") return;
    const key = fitKey(fitW, fitY, fitO);
    if (drawnKeyRef.current === key) {
      ++runTokenRef.current;
      setEncoding(false);
      setExportError(false);
      return;
    }
    const personBmp = personBmpRef.current;
    const garmentBmp = garmentBmpRef.current;
    if (!personBmp || !garmentBmp) return;
    void publishResult(personBmp, garmentBmp);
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

  const [example, setExample] = useState<ExampleArt | null>(null);
  const fitControls = (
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
        {example && <ExampleEditor art={example} restore={() => setExample(null)} />}
        <div className="ss-mirror-panel tryon-panel" style={example ? {display:'none'} : undefined}>
          {slotNode("person", t.personTitle, t.personHint, person, personInputRef, personIcon, "tryon-person")}
          {slotNode("garment", t.garmentTitle, t.garmentHint, garment, garmentInputRef, garmentIcon, "tryon-garment")}
          {errorSlot ? (
            <p className="tryon-error" role="alert">
              {t.errorCorrupt}
            </p>
          ) : null}
          {fitControls}
          {exportError && <div role="alert">Could not export PNG. Your edits are still here. <button type="button" className="ss-secondary" onClick={() => { const p = personBmpRef.current; const g = garmentBmpRef.current; if (p && g) void publishResult(p, g); }}>Retry export</button></div>}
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
        <div className="ss-mirror-panel tryon-panel tryon-result-panel" style={example ? { display: "none" } : undefined}>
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
                  href={encoding ? undefined : result.url}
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
              {!example && <OverlayPreview onTry={setExample} />}
            </div>
          )}
        </div>
      </div>
    </ToolFrame>
  );
}


type ExampleArt = Awaited<ReturnType<typeof overlayArt>>;

function OverlayPreview({ onTry }: { onTry: (art: ExampleArt) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [art, setArt] = useState<ExampleArt | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    overlayArt().then(pair => {
      if (!current) return;
      const composite = drawComposite(pair[0], pair[1], 60, 28, 100, "Before", "After");
      const ctx = canvas.current?.getContext("2d");
      if (!ctx) throw new Error("Canvas unavailable");
      ctx.drawImage(composite, 0, 240, CANVAS_W, 390, 0, 0, CANVAS_W, 390);
      setArt(pair);
    }).catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [attempt]);
  return <>
    <strong>Free overlay example</strong>
    <canvas ref={canvas} width={576} height={390} style={{ maxWidth: "100%", height: "auto", width: 220 }}
      role="img" aria-label="Before: illustrated adult in a red top. After: striped shirt layered over it." />
    {failed ? <button className="ss-secondary" type="button" onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>Example unavailable. Retry</button> :
      <button className="ss-secondary" type="button" disabled={!art} onClick={() => art && onTry(art)}>Try this example</button>}
  </>;
}

function ExampleEditor({art, restore}: {art: ExampleArt; restore: () => void}) {
  const [fitW,setFitW] = useState(60);
  const [fitY,setFitY] = useState(28);
  const [fitO,setFitO] = useState(100);
  const [url,setUrl] = useState('');
  const [busy,setBusy] = useState(true);
  const [failed,setFailed] = useState(false);
  const [retry,setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setBusy(true);
    setFailed(false);
    async function render() {
      try {
        const canvas = drawComposite(art[0],art[1],fitW,fitY,fitO,'Before','Free overlay');
        const blob = await new Promise<Blob|null>(resolve => canvas.toBlob(resolve,'image/png'));
        if (!blob) throw new Error('PNG export failed');
        if (active) setUrl(URL.createObjectURL(blob));
      } catch { if (active) setFailed(true); }
      finally { if (active) setBusy(false); }
    }
    void render();
    return () => { active = false; };
  },[art,fitW,fitY,fitO,retry]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); },[url]);
  // The example editor owns both mirror columns while it is open. The real
  // columns stay mounted but hidden, so the visitor's files, settings and
  // result survive "Restore my draft" untouched.
  return <>
    <div className="ss-mirror-panel tryon-panel" data-shipsite-sample="true">
      <h2 className="tryon-panel-title">Free overlay example</h2>
      <p className="tryon-empty-hint">An illustrated try-on, drawn here in your browser. Nothing uploads.</p>
      <button className="ss-secondary" type="button" onClick={restore}>Restore my draft</button>
      <div className="tryon-fields">
        {([["Width", fitW, setFitW, 30, 110], ["Vertical position", fitY, setFitY, 5, 60], ["Opacity", fitO, setFitO, 50, 100]] as const).map(([label, value, set, min, max]) => (
          <label key={label}>{label} · {value}%<input className="ss-field-control" type="range" value={value} min={min} max={max} onChange={e => set(Number(e.target.value))} /></label>
        ))}
      </div>
    </div>
    <div className="ss-mirror-panel tryon-panel tryon-result-panel" data-shipsite-sample="true">
      <h2 className="tryon-panel-title">Example result</h2>
      <div className="tryon-screen tryon-result">
        {url && <img src={url} alt="Before and after: the striped top overlaid on the illustration" />}
        {busy && !failed && <p role="status">Drawing…</p>}
        {failed && <div role="alert">Could not export PNG. <button type="button" className="ss-secondary" onClick={() => setRetry(n => n + 1)}>Retry export</button></div>}
        {url && <a className="ss-secondary" href={url} download="free-overlay-example.png">Download example PNG</a>}
      </div>
    </div>
  </>;
}
