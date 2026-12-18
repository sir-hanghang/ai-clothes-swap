import { useCallback, useEffect, useRef, useState } from 'react';
import { track } from '@/lib/shipsite-events';

type Balance = { tier: string; credits_remaining: number; available: boolean };
type Job = { id: string; plan: string };
type Issue = 'cloudAuth' | 'cloudUnavailable' | 'cloudInterrupted' | 'cloudFailed' | 'cloudBusy' | 'cloudEmpty';

async function encode(file: File) {
  const photo = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 1920 / Math.max(photo.width, photo.height));
  canvas.width = Math.max(1, Math.round(photo.width * scale));
  canvas.height = Math.max(1, Math.round(photo.height * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(photo, 0, 0, canvas.width, canvas.height);
  photo.close();
  const data = canvas.toDataURL('image/jpeg', .92);
  return data.length <= 4194330 ? data : canvas.toDataURL('image/jpeg', .72);
}

const seen = new Set<string>();
function reportSuccess(key: string, plan: string) {
  const marker = `${key}:first:${plan}`;
  if (seen.has(marker)) return;
  try { if (localStorage.getItem(marker)) return; } catch {}
  seen.add(marker);
  track('first_paid_use', { plan });
  try { localStorage.setItem(marker, '1'); } catch {}
}

export function useCloudTryon() {
  const [balance, setBalance] = useState<Balance | null>(null);
  const [issue, setIssue] = useState<Issue | null>(null);
  const [stage, setStage] = useState<'cloudSending' | 'cloudWaiting' | null>(null);
  const [image, setImage] = useState('');
  const [pending, setPending] = useState<Job | null>(null);
  const account = useRef('');
  const lock = useRef<AbortController | null>(null);
  const revision = useRef(0);
  const refresh = useCallback(async () => {
    const version = ++revision.current;
    try {
      const opts = { cache: 'no-store' as const, signal: AbortSignal.timeout(12000) };
      const res = await fetch('/api/tryon/remaining', opts);
      const data = await res.json();
      let key = '';
      if (res.ok && typeof data.tier === 'string' && Number.isInteger(data.credits_remaining)) {
        const me = await (await fetch('/api/auth/me', opts)).json();
        const email = me.user?.email ?? me.email;
        if (!email) throw Error();
        const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(email));
        key = 'tryon:' + Array.from(new Uint8Array(hash)).join('-');
      } else if (res.status !== 401) throw Error();
      if (version !== revision.current) return;
      if (account.current !== key) {
        account.current = key;
        lock.current?.abort();
        lock.current = null;
        setStage(null);
        setImage('');
        setIssue(key ? null : 'cloudAuth');
        let saved: Job | null = null;
        try { if (key) saved = JSON.parse(sessionStorage.getItem(key) || 'null'); } catch {}
        setPending(saved?.id ? saved : null);
      }
      setBalance(key ? data : null);
    } catch {
      if (version === revision.current && account.current) {
        setBalance(null);
        setIssue('cloudUnavailable');
      }
    }
  }, []);
  useEffect(() => {
    void refresh();
    window.addEventListener('pageshow', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      revision.current++;
      lock.current?.abort();
      window.removeEventListener('pageshow', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [refresh]);

  async function run(person: File | null, garment: File | null) {
    if (lock.current || !balance?.available || (!pending && (!person || !garment || balance.credits_remaining < 1))) return;
    const key = account.current;
    const job = pending ?? { id: crypto.randomUUID(), plan: balance.tier };
    const controller = new AbortController();
    lock.current = controller;
    setStage(pending ? 'cloudWaiting' : 'cloudSending');
    setIssue(null);
    setImage('');
    function save(value: Job | null) {
      setPending(value);
      try {
        if (value) sessionStorage.setItem(key, JSON.stringify(value));
        else sessionStorage.removeItem(key);
      } catch {}
    }
    let sent = !!pending;
    try {
      await new Promise(resolve => setTimeout(resolve, 40));
      for (let i = 0; i < 60; i++) {
        if (controller.signal.aborted) return;
        const body = JSON.stringify({ job_id: job.id, ...(!sent && { model_image: await encode(person!), garment_image: await encode(garment!) }) });
        if (controller.signal.aborted) return;
        if (!sent) save(job);
        sent = true;
        const res = await fetch('/api/tryon/cloud', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)])
        });
        const data = await res.json();
        if (controller.signal.aborted) return;
        if (data.job_id && data.job_id !== job.id) throw Error();
        if (res.status === 202 && data.job_id === job.id && data.status === 'processing') {
          setStage('cloudWaiting');
          await new Promise(resolve => setTimeout(resolve, 2000));
          continue;
        }
        if (res.ok && data.status === 'completed' && data.job_id === job.id && /^data:image\/(jpeg|png);base64,/.test(data.image)) {
          const output = new Image();
          output.src = data.image;
          await output.decode();
          if (controller.signal.aborted) return;
          save(null);
          setImage(data.image);
          reportSuccess(key, job.plan);
          return;
        }
        if (data.status === 'failed' || [400,402,404,409].includes(res.status)) save(null);
        setIssue(res.status === 401 ? 'cloudAuth' : res.status === 503 ? 'cloudUnavailable' : res.status === 409 ? 'cloudBusy' : res.status === 402 ? 'cloudEmpty' : data.status === 'failed' || [400,404].includes(res.status) ? 'cloudFailed' : 'cloudInterrupted');
        return;
      }
      setIssue('cloudInterrupted');
    } catch {
      if (!controller.signal.aborted) setIssue(sent ? 'cloudInterrupted' : 'cloudFailed');
    } finally {
      if (lock.current === controller) {
        lock.current = null;
        setStage(null);
        void refresh();
      }
    }
  }
  return { balance, issue, stage, image, pending, refresh, run, clear: () => { setImage(''); setIssue(null); } };
}
