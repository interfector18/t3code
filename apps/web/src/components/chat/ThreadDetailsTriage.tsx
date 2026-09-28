import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { canSnooze, effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { msg, useGT, useMessages } from "gt-react";
import { ChevronDownIcon, CircleCheckIcon, ClockIcon } from "lucide-react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { useThreadActionMenu } from "../../hooks/useThreadActionMenu";
import { cn } from "../../lib/utils";
import { useQuietThreadShell } from "../../state/entities";
import { Menu, MenuItem, MenuItemDetail, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { ThreadDetailsControl } from "./ThreadDetailsControl";
import { ThreadDetailsSection } from "./ThreadDetailsSection";
import {
  THREAD_DETAILS_PANEL_CHEVRON_CLASS,
  THREAD_DETAILS_PANEL_ICON_CLASS,
  THREAD_DETAILS_PANEL_LABEL_CLASS,
} from "./threadDetailsPanelStyles";

type ReadMenu = ReturnType<typeof useThreadActionMenu>["readMenu"];
type ThreadMenuAction = Parameters<NonNullable<ReturnType<ReadMenu>>["run"]>[0];

/** Settle and snooze rows that run the thread menu's own actions, so permissions and advancing match. */
export function ThreadDetailsTriage(props: { readonly threadRef: ScopedThreadRef }) {
  const thread = useQuietThreadShell(props.threadRef);
  const gt = useGT();
  const m = useMessages();
  const now = useNowMinute();
  const { readMenu } = useThreadActionMenu({
    threadRef: props.threadRef,
    projectCwd: null,
    canShareWithGuest: false,
  });
  if (!thread) return null;
  const settled = thread.settledOverride === "settled";
  const snoozed = effectiveSnoozed(thread, { now });
  const snoozable = canSnooze(thread, { now });
  const run = (action: ThreadMenuAction) => void readMenu()?.run(action);

  return (
    <ThreadDetailsSection
      headingId="thread-details-triage-heading"
      title={gt`Settle and snooze`}
      showHeading={false}
    >
      <ThreadDetailsControl onClick={() => run(settled ? "unsettle" : "settle")}>
        <CircleCheckIcon className={THREAD_DETAILS_PANEL_ICON_CLASS} aria-hidden />
        <span className={THREAD_DETAILS_PANEL_LABEL_CLASS}>
          {settled ? m(msg("Un-settle thread")) : m(msg("Settle thread"))}
        </span>
      </ThreadDetailsControl>
      {snoozed ? (
        <ThreadDetailsControl onClick={() => run("unsnooze")}>
          <ClockIcon className={THREAD_DETAILS_PANEL_ICON_CLASS} aria-hidden />
          <span className={THREAD_DETAILS_PANEL_LABEL_CLASS}>{m(msg("Wake thread"))}</span>
        </ThreadDetailsControl>
      ) : (
        <Menu>
          <MenuTrigger
            disabled={!snoozable}
            render={<ThreadDetailsControl disabled={!snoozable} />}
          >
            <ClockIcon className={THREAD_DETAILS_PANEL_ICON_CLASS} aria-hidden />
            <span className={cn("flex-1", THREAD_DETAILS_PANEL_LABEL_CLASS)}>
              {m(msg({ context: "verb, snooze the thread" })`Snooze`)}
            </span>
            <ChevronDownIcon className={THREAD_DETAILS_PANEL_CHEVRON_CLASS} aria-hidden />
          </MenuTrigger>
          <MenuPopup align="start">
            <SnoozeItems readMenu={readMenu} />
          </MenuPopup>
        </Menu>
      )}
    </ThreadDetailsSection>
  );
}

/** Mounted only while the popup is open, so presets are read when shown, not on every render. */
function SnoozeItems(props: { readonly readMenu: ReadMenu }) {
  const menu = props.readMenu();
  const snooze = menu?.items.find((item) => item.id === "snooze");
  if (!menu || !snooze?.children) return null;
  return snooze.children.map((child) => [
    child.separatorBefore ? <MenuSeparator key={`${child.id}:separator`} /> : null,
    <MenuItem key={child.id} disabled={child.disabled} onClick={() => void menu.run(child.id)}>
      {child.label}
      {child.detail ? <MenuItemDetail>{child.detail}</MenuItemDetail> : null}
    </MenuItem>,
  ]);
}
