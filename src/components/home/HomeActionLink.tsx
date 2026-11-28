import Link from "next/link";
import type { HomeAction } from "@/lib/home";
import { HomeIcon } from "./HomeIcon";

export function HomeActionLink({ action, className }: { action: HomeAction; className?: string }) {
  return action.external
    ? <a className={className} href={action.href} target="_blank" rel="noreferrer">{action.label} <HomeIcon name="external" /></a>
    : <Link className={className} href={action.href}>{action.label} <HomeIcon name="arrow" /></Link>;
}
