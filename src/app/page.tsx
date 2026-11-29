"use client";
import { useEffect, useRef, useState } from "react";
import { PageHeader } from "@/components/Shell";
import { Skeleton } from "@/components/parts";
import { AgentStage } from "@/components/home/AgentStage";
import { HomeFeed } from "@/components/home/HomeFeed";
import { HomeRequests } from "@/components/home/HomeRequests";
import { HOME_TAB_STORAGE_KEY, HomeTabs, type HomeTab } from "@/components/home/HomeTabs";
import { useHomeShortcuts } from "@/components/home/useHomeShortcuts";
import { homeAttention, homeSlots } from "@/lib/home";
import { useXenon } from "@/lib/store";
import "./home.css";

const MIN_SPLIT_CONTENT_HEIGHT = 656; // 400px canvas + 184px frame/footer + up to 72px heading.

export default function Agents() {
  const { state, post, loaded, error, refresh, sync, syncing: requested } = useXenon();
  const [selected, setSelected] = useState<number | null>(null);
  const requestList = useRef<HTMLUListElement>(null);
  const focusFirstRequest = useRef(false);
  const [activeTab, setActiveTab] = useState<HomeTab>("plane");
  useEffect(() => {
    try {
      const stored = sessionStorage.getItem(HOME_TAB_STORAGE_KEY);
      if (stored === "plane" || stored === "needs") setActiveTab(stored);
    } catch { /* Storage can be unavailable; keep in-memory state. */ }
  }, []);
  function activate(tab: HomeTab) {
    setActiveTab(tab);
    try { sessionStorage.setItem(HOME_TAB_STORAGE_KEY, tab); } catch { /* Keep in-memory state. */ }
  }
  useEffect(() => {
    if (activeTab === "needs" && focusFirstRequest.current) {
      focusFirstRequest.current = false;
      requestList.current?.querySelector<HTMLAnchorElement>(".home-request-action")?.focus();
    }
  }, [activeTab]);
  const header = useRef<HTMLDivElement>(null);
  const [fitsSplit, setFitsSplit] = useState(false);
  useEffect(() => {
    const element = header.current;
    if (!element) return;
    // Reserve the canvas minimum plus desktop padding, footer, gaps and a wrapped heading.
    // The header has the same width in both layouts, so stacking cannot feed back into this check.
    const measure = () => setFitsSplit(window.innerHeight - element.getBoundingClientRect().height >= MIN_SPLIT_CONTENT_HEIGHT);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    window.addEventListener("resize", measure);
    measure();
    return () => { observer.disconnect(); window.removeEventListener("resize", measure); };
  }, []);
  const slots = homeSlots(state), { waiting, requests } = homeAttention(state);
  const peek = slots.find((s) => s.enabled && s.slot === selected);
  const syncing = requested || !!state.syncing;
  useHomeShortcuts({ select: (slot) => { if (slots[slot - 1]?.enabled) setSelected(slot); }, selected: peek?.slot, sessionRef: peek?.session?.ticketRef,
    syncing, sync, advance: () => {
      if (!requestList.current || !requests.length) return;
      if (activeTab !== "needs") {
        focusFirstRequest.current = true;
        activate("needs");
        return;
      }
      const links = [...requestList.current.querySelectorAll<HTMLAnchorElement>(".home-request-action")];
      const at = links.indexOf(document.activeElement as HTMLAnchorElement);
      if (links.length) links[(at + 1) % links.length].focus();
    } });
  const noState = error && !state.tickets.length && !state.sessions.length && !state.lastSync;
  return <>
    <div ref={header}><PageHeader title="Agents" sub="Plane · Frontend Work" /></div>
    <main className="home-page" data-split={fitsSplit && loaded && !noState ? "" : undefined} aria-busy={!loaded}>
      {!loaded ? <div className="home-stage" role="status"><span className="muted">Loading Agents…</span><Skeleton h={180} /></div>
        : noState ? <div className="home-empty muted">Agents didn&apos;t load. <button className="btn" type="button" onClick={() => void refresh()}>Retry</button></div>
          : <>
            <AgentStage state={state} slots={slots} waiting={waiting} selected={selected} select={(slot) => setSelected((old) => old === slot ? null : slot)} />
            <HomeTabs active={activeTab} activate={activate} counts={{ plane: state.tickets.length, needs: requests.length }} panels={{
              plane: <HomeFeed state={state} requests={requests} syncing={syncing} sync={sync}
                draft={async (ref) => { await post(`/api/tickets/${encodeURIComponent(ref)}/draft`); }} />,
              needs: <HomeRequests requests={requests} projects={state.projects.map((p) => p.planeLabel)} listRef={requestList}
                full={state.capacity.running >= state.capacity.max} />,
            }} />
          </>}
    </main>
  </>;
}
