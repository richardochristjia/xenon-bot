import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { HomeIcon } from "./HomeIcon";

const tabs = [["plane", "Plane tickets", "list"], ["needs", "Needs you", "diamond"]] as const;
export type HomeTab = (typeof tabs)[number][0];
export const HOME_TAB_STORAGE_KEY = "xenon:home:ticket-tab";

export function HomeTabs({ active, activate, counts, panels }: {
  active: HomeTab; activate(tab: HomeTab): void; counts: Record<HomeTab, number>; panels: Record<HomeTab, ReactNode>;
}) {
  const [focusTab, setFocusTab] = useState<HomeTab | null>(null);
  const buttons = useRef<Partial<Record<HomeTab, HTMLButtonElement>>>({});
  const bodies = useRef<Partial<Record<HomeTab, HTMLElement>>>({});
  useLayoutEffect(() => { bodies.current[active]?.scrollTo(0, 0); }, [active]);

  function moveFocus(event: KeyboardEvent<HTMLButtonElement>, from: number) {
    let next: number;
    switch (event.key) {
      case "ArrowRight": next = (from + 1) % tabs.length; break;
      case "ArrowLeft": next = (from + tabs.length - 1) % tabs.length; break;
      case "Home": next = 0; break;
      case "End": next = tabs.length - 1; break;
      default: return;
    }
    event.preventDefault();
    buttons.current[tabs[next][0]]?.focus();
  }

  return <div className="home-tabs">
    <div className="home-tablist" role="tablist" aria-label="Home tickets" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setFocusTab(null);
    }}>
      {tabs.map(([id, label, icon], index) => <button key={id} ref={(el) => { if (el) buttons.current[id] = el; }}
        type="button" role="tab" id={`home-tab-${id}`} aria-controls={`home-panel-${id}`}
        aria-selected={active === id} tabIndex={(focusTab ?? active) === id ? 0 : -1}
        onFocus={() => setFocusTab(id)} onKeyDown={(event) => moveFocus(event, index)} onClick={() => activate(id)}>
        <HomeIcon name={icon} size={14} />{label}
        <span className={`home-tab-count${id === "needs" && counts[id] > 0 ? " waiting" : ""}`} aria-hidden="true">{counts[id]}</span>
        <span className="sr">{counts[id]} {id === "needs" ? "waiting" : "open"}</span>
      </button>)}
    </div>
    {tabs.map(([id]) => <section key={id} ref={(el) => { if (el) bodies.current[id] = el; }} className="home-tab-panel"
      role="tabpanel" id={`home-panel-${id}`} aria-labelledby={`home-tab-${id}`} hidden={active !== id} tabIndex={0}>
      {panels[id]}
    </section>)}
  </div>;
}
