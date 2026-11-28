"use client";
import { useRef, useState } from "react";
import { PageHeader } from "@/components/Shell";
import { Skeleton } from "@/components/parts";
import { AgentStage } from "@/components/home/AgentStage";
import { HomeFeed } from "@/components/home/HomeFeed";
import { HomeRequests } from "@/components/home/HomeRequests";
import { useHomeShortcuts } from "@/components/home/useHomeShortcuts";
import { homeAttention, homeSlots } from "@/lib/home";
import { useXenon } from "@/lib/store";
import "./home.css";

export default function Agents() {
  const { state, post, loaded, error, refresh, sync, syncing: requested } = useXenon();
  const [selected, setSelected] = useState<number | null>(null);
  const requestList = useRef<HTMLUListElement>(null);
  const slots = homeSlots(state), { waiting, requests } = homeAttention(state);
  const peek = slots.find((s) => s.enabled && s.slot === selected);
  const syncing = requested || !!state.syncing;
  useHomeShortcuts({ select: (slot) => { if (slots[slot - 1]?.enabled) setSelected(slot); }, selected: peek?.slot, sessionRef: peek?.session?.ticketRef,
    syncing, sync, advance: () => {
      const links = Array.from(requestList.current?.querySelectorAll<HTMLAnchorElement>(".home-request-action") ?? []);
      const at = links.findIndex((el) => el === document.activeElement);
      links[(at + 1) % links.length]?.focus();
    } });
  const noState = error && !state.tickets.length && !state.sessions.length && !state.lastSync;
  return <>
    <PageHeader title="Agents" sub="Plane · Frontend Work" />
    <main className="home-page" aria-busy={!loaded}>
      {!loaded ? <div className="home-stage" role="status"><span className="muted">Loading Agents…</span><Skeleton h={180} /></div>
        : noState ? <div className="home-empty muted">Agents didn&apos;t load. <button className="btn" type="button" onClick={() => void refresh()}>Retry</button></div>
          : <>
            <AgentStage state={state} slots={slots} waiting={waiting} selected={selected} select={(slot) => setSelected((old) => old === slot ? null : slot)} />
            <div className="home-columns">
              <HomeRequests requests={requests} projects={state.projects.map((p) => p.planeLabel)} listRef={requestList}
                full={state.capacity.running >= state.capacity.max} />
              <HomeFeed state={state} requests={requests} syncing={syncing} sync={sync} draft={async (ref) => { await post(`/api/tickets/${encodeURIComponent(ref)}/draft`); }} />
            </div>
          </>}
    </main>
  </>;
}
