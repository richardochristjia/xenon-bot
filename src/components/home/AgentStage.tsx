import { useId, type CSSProperties } from "react";
import { Avatar, AGENTS, type AgentId, type AvatarStatus } from "@/components/Avatar";
import { MILESTONE, ProjectDot, projectOf, Track } from "@/components/ui";
import { homeSessionAction, type homeSlots } from "@/lib/home";
import { LIVE, type XState } from "@/lib/store";
import { HomeActionLink } from "./HomeActionLink";
import { HomeIcon, type HomeIconName } from "./HomeIcon";

type Slot = ReturnType<typeof homeSlots>[number];
const positions = [[-.5, -.75], [.5, -.75], [-1, 0], [1, 0], [.5, .75]] as const;
const atomic = [2, 10, 18, 36, 86];
const nodes = [[0, -1, 1, 2], [.5, -.5, 2, 4], [.5, .5, 4, 5], [0, 1, 5], [-.5, .5, 3], [-.5, -.5, 1, 3]];
const crew = Object.values(AGENTS);
const position = (x: number, y: number, color?: string) => ({ "--x": x, "--y": y, "--gas": color }) as CSSProperties;

function Decorations({ waitingSlots }: { waitingSlots: number[] }) {
  const lattice = useId();
  return <div className="home-decor" aria-hidden="true">
    <svg className="home-lattice" width="100%" height="100%"><defs><pattern id={lattice} width="60" height="104" patternUnits="userSpaceOnUse">
      <path d="M30 0 60 17.3V52L30 69.3 0 52V17.3Zm0 69.3V104M0 52v52m60-52v52" fill="none" stroke="currentColor" />
    </pattern></defs><rect width="100%" height="100%" fill={`url(#${lattice})`} /></svg>
    {nodes.map(([x, y, ...near], index) => <i key={index} className={`home-node${near.some((slot) => waitingSlots.includes(slot)) ? " waiting" : ""}`} style={position(x, y)} />)}
    {Array.from({ length: 22 }, (_, i) => <i className="home-spark" key={i} style={{
      ...position(1.66 + (i * 7 % 25) / 100, -1 + (i * 17 % 196) / 100),
      "--side": i % 2 ? 1 : -1,
      background: crew[i % crew.length].main, animationDelay: `${i * -0.23}s`, width: 3 + i % 3, height: 3 + i % 3,
    } as CSSProperties} />)}
  </div>;
}

function CellAvatar({ agent, status }: { agent: AgentId; status: AvatarStatus }) {
  return <span className="home-cell-avatar" aria-hidden="true"><Avatar agent={agent} status={status} size={66} /></span>;
}

function CellName({ agent }: { agent: AgentId }) {
  return <span className="home-cell-name"><span className="home-symbol mono">{AGENTS[agent].sym}</span> {AGENTS[agent].name}</span>;
}

function SlotCell({ slot, waiting, selected, projects, onSelect }: {
  slot: Slot; waiting: boolean; selected: boolean; projects: string[]; onSelect(): void;
}) {
  const { session, ticket, enabled, agent } = slot, i = slot.slot - 1;
  const failed = session?.status === "failed" || session?.status === "interrupted";
  const state = !enabled ? "off" : failed ? "failed" : waiting ? "waiting" : session?.status === "working" ? "working" : "idle";
  const title = !enabled ? "Disabled slot" : session?.status === "interrupted" ? "Interrupted"
    : failed ? `Failed${session?.exitCode != null ? ` · exit ${session.exitCode}` : ""}`
    : waiting ? ticket?.milestone === "plan_ready" ? "Plan needs review" : "Waiting on you"
    : state === "working" ? session?.currentTool || "Working" : session ? "Idle session" : "Free, napping";
  const icon: HomeIconName = failed ? "alert" : waiting ? ticket?.milestone === "plan_ready" ? "plan" : "diamond" : state === "working" ? "terminal" : "moon";
  return <div className={`home-hex home-agent ${state}${selected ? " selected" : ""}`} style={position(positions[i][0], positions[i][1], AGENTS[agent].main)}>
    <button type="button" className="home-cell" data-home-slot={slot.slot} disabled={!enabled} aria-pressed={selected}
      aria-label={`${AGENTS[agent].name}, ${title}${session ? `, ${session.ticketRef}` : ""}`} onClick={onSelect}>
      <span className="home-cell-meta mono"><span>{atomic[i]}</span><span>⌘{slot.slot}</span></span>
      <CellAvatar agent={agent} status={state === "off" ? "idle" : state === "failed" ? "static" : state} />
      <span className="home-cell-copy"><CellName agent={agent} />
        <span className="home-cell-status"><HomeIcon name={icon} /><span>{title}</span></span>
        {session ? <span className="home-cell-ticket mono"><ProjectDot label={ticket && projectOf(ticket, projects)} /><span>{session.ticketRef}</span></span>
          : enabled && <span className="home-cell-ticket mono">no ticket</span>}
      </span>
      <Track step={ticket ? MILESTONE[ticket.milestone].step : -1} tone={waiting ? "waiting" : failed ? "failure" : "running"} />
    </button>
  </div>;
}

export function AgentStage({ state, slots, waiting, selected, select }: {
  state: XState; slots: Slot[]; waiting: ReadonlySet<string>; selected: number | null; select(slot: number): void;
}) {
  const { capacity } = state;
  const drafting = state.tickets.filter((t) => t.milestone === "drafting");
  const draftingText = drafting.length > 1 ? `Drafting ${drafting.length} tickets` : drafting.length ? `Drafting ${drafting[0].ref}` : "Ready to draft";
  const working = slots.filter(({ session }) => session?.status === "working" && !waiting.has(session.id)).length;
  const napping = slots.filter(({ enabled, session }) => enabled && !session).map(({ agent }) => AGENTS[agent].name);
  const peek = slots.find((s) => s.slot === selected && s.enabled);
  const headline = waiting.size ? `${waiting.size} ${waiting.size === 1 ? "agent needs" : "agents need"} you`
    : !state.lastSync && !state.tickets.length && !capacity.running ? "Your crew is ready"
    : !capacity.running && !state.tickets.length ? "All agents are napping" : "All clear from agents";
  const projects = state.projects.map((p) => p.planeLabel);
  return <section className="home-stage" aria-labelledby="home-stage-title">
    <div className="home-stage-heading">
      <h2 id="home-stage-title">{headline}</h2>
      <span className="muted">{working} working{napping.length ? ` · ${napping.join(", ")} napping in free slots` : ""}</span>
      <span className="home-stage-hints mono muted">⌘1–{slots.filter(({ enabled }) => enabled).length} agent · click to peek</span>
    </div>
    <div className="home-grid">
      <Decorations waitingSlots={slots.filter(({ session }) => session && waiting.has(session.id)).map(({ slot }) => slot)} />
      <div className="home-hex home-host" style={position(0, 0, AGENTS.xe.main)}>
        <div className="home-cell">
          <span className="home-cell-meta mono"><span>54</span><span>host</span></span>
          <CellAvatar agent="xe" status={drafting.length ? "working" : "idle"} />
          <span className="home-cell-copy"><CellName agent="xe" /><span className={`home-cell-status${drafting.length ? " drafting" : ""}`}><HomeIcon name="pencil" /><span>{draftingText}</span></span></span>
        </div>
      </div>
      {slots.map((slot) => <SlotCell key={slot.slot} slot={slot} waiting={!!slot.session && waiting.has(slot.session.id)}
        projects={projects} selected={peek?.slot === slot.slot} onSelect={() => select(slot.slot)} />)}
      <div className="home-hex home-og" style={position(-.5, .75)} aria-hidden="true">
        <div className="home-cell"><span className="mono muted">118</span><strong>Og</strong><b>Empty seat</b><span className="muted">Display only</span></div>
      </div>
    </div>
    <div className="home-stage-footer">
      {peek ? <div className={`home-peek${peek.session && waiting.has(peek.session.id) ? " waiting" : ""}`} role="region" aria-label={`${AGENTS[peek.agent].name} latest output`}>
        <b className="home-peek-who muted">{AGENTS[peek.agent].name}{peek.session ? ` · ${peek.session.ticketRef}` : ""}</b>
        <p className="mono">{peek.session ? peek.session.lastOutputLine || peek.session.currentTool || "No output yet."
          : `Free slot. ${AGENTS[peek.agent].name} can pick up the next approved ticket.`}</p>
        <HomeActionLink action={peek.session ? homeSessionAction(peek.session, peek.ticket) : { href: "/queue", label: "Open queue" }} />
      </div> : <div className="home-stage-overview">
        <div className="home-legend">
          <h3>Cell outline</h3>
          {([['waiting', 'Needs you'], ['working', 'Working (agent colour)'], ['idle', 'Idle / napping'], ['failed', 'Recovery'], ['off', 'Disabled / empty']] as const).map(([kind, label]) =>
            <span key={kind} className={`home-key ${kind}`}><i aria-hidden="true" />{label}</span>)}
        </div>
        <div className="home-meter" aria-label="Session capacity">
          <h3>Sessions</h3>
          <b>{capacity.running}<span> / {capacity.max}</span></b>
          <div className="home-meter-hexes" aria-hidden="true">{slots.map(({ slot, enabled, session }) => <i key={slot}
            className={!enabled ? "off" : session && waiting.has(session.id) ? "waiting" : session && LIVE.includes(session.status) ? "working" : ""} />)}<i className="off" /></div>
          <span className="muted"><span>{waiting.size} waiting on you</span><span>{capacity.queued} queued · {Math.max(0, capacity.max - capacity.running)} free</span></span>
        </div>
      </div>}
    </div>
  </section>;
}
