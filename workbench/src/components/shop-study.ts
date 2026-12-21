"use client";
import { useEffect, useRef, useState } from "react";
import type { Wish } from "@/lib/weatherfit";
export type Control = {
  brands?: import("@/lib/shopping").ExternalProduct[];
  disabled: boolean;
  liveDisabled?: boolean;
  brandsDisabled?: boolean;
  blocked: string[];
  pilot: number;
  approved: string[];
  images: string[];
  publicImages: boolean;
};
export type Study = NonNullable<Wish["origin"]>;
export type EventName =
  | "eligible"
  | "show"
  | "trial"
  | "decide_original"
  | "decide_new"
  | "wish"
  | "open"
  | "owned"
  | "wear"
  | "dismiss"
  | "similar"
  | "disturb"
  | "fail"
  | "return"
  | "search"
  | "visit"
  | "hide"
  | "revisit";
export type Tracker = (
  type: EventName,
  product?: string,
  count?: number,
  reason?: string,
  origin?: Study,
) => void;
export function useStudy(
  consent: boolean,
  eligible: boolean,
  active: boolean,
  session: string,
  channel: string,
) {
  const [control, setControl] = useState<Control>();
  const [reload, setReload] = useState(0);
  const [participant, setParticipant] = useState("");
  const [referrer, setReferrer] = useState("direct");
  const sent = useRef(new Set<string>());
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const source = params.get("source") ?? "";
    if (
      ["interview", "campus", "video", "xiaohongshu", "share"].includes(source)
    )
      setReferrer(source);
    if (!consent || params.get("test") === "1") {
      setParticipant("");
      return;
    }
    try {
      const key = "wf-study-visitor";
      const value = localStorage.getItem(key) || crypto.randomUUID();
      localStorage.setItem(key, value);
      setParticipant(value);
    } catch {
      setParticipant("");
    }
  }, [consent]);
  useEffect(() => {
    if (!active) return;
    const abort = new AbortController();
    const sync = () =>
      fetch("/api/workbench/shop-control", {
        signal: AbortSignal.any([abort.signal, AbortSignal.timeout(4000)]),
        cache: "no-store",
      })
        .then(async (r) => {
          if (!r.ok) throw Error();
          return r.json() as Promise<Control>;
        })
        .then((row) => {
          if (!abort.signal.aborted && Array.isArray(row.approved))
            setControl(row);
        })
        .catch(() => {
          if (!abort.signal.aborted)
            setControl({
              disabled: false,
              pilot: 0,
              blocked: [],
              images: [],
              approved: [],
              publicImages: false,
            });
        });
    void sync();
    window.addEventListener("focus", sync);
    return () => {
      abort.abort();
      window.removeEventListener("focus", sync);
    };
  }, [active, session, reload]);
  const inTrial = !!(
    eligible &&
    participant &&
    consent &&
    control &&
    parseInt(participant.slice(0, 8), 16) % 100 < control.pilot
  );
  const arm = inTrial
    ? parseInt(participant.slice(-6), 16) % 2
      ? "A"
      : "B"
    : "baseline";
  const origin: Study | undefined =
    eligible && participant && consent && session && control
      ? { session, group: arm, channel: channel || referrer }
      : undefined;
  const track: Tracker = (
    type,
    product = "",
    count = 0,
    reason = "",
    context = origin,
  ) => {
    if (!consent || !participant || !context) return;
    const body = JSON.stringify({
      visitor: participant,
      client: "web",
      type,
      product,
      count,
      reason,
      ...context,
    });
    if (sent.current.has(body)) return;
    sent.current.add(body);
    void fetch("/api/workbench/shop-events", {
      method: "POST",
      body,
      headers: { "Content-Type": "application/json" },
      keepalive: true,
      referrerPolicy: "no-referrer",
    })
      .then((r) => {
        if (!r.ok) sent.current.delete(body);
      })
      .catch(() => sent.current.delete(body));
  };
  useEffect(() => {
    if (active && origin) {
      track("visit");
      track("eligible");
    }
  }, [active, origin?.session, origin?.group, origin?.channel]);
  return {
    track,
    origin,
    control,
    arm,
    refreshSources: () => setReload((n) => n + 1),
  };
}
