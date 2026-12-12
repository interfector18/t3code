import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useState } from "react";
import { T, useGT, Var } from "gt-react";

import { persistClientSettingsUpdate, useClientSettings } from "~/hooks/useSettings";
import { parseRemoteOpenOverride, useAutomaticRemoteOpenResolution } from "~/remoteOpen";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { stackedThreadToast, toastManager } from "../ui/toast";

function saveEditorSshHost(environmentId: EnvironmentId, host: string) {
  return persistClientSettingsUpdate((current) => {
    const { [environmentId]: _previous, ...rest } = current.editorSshHosts;
    return {
      ...current,
      editorSshHosts: host.length === 0 ? rest : { ...rest, [environmentId]: host },
    };
  });
}

function EditorSshHostForm({
  environmentId,
  onDone,
}: {
  readonly environmentId: EnvironmentId;
  readonly onDone: () => void;
}) {
  const gt = useGT();
  const saved = useClientSettings((settings) => settings.editorSshHosts[environmentId] ?? "");
  const automatic = useAutomaticRemoteOpenResolution(environmentId).state;
  const automaticHost =
    automatic.mode === "remote-links"
      ? `${automatic.host.username === undefined ? "" : `${automatic.host.username}@`}${automatic.host.host}`
      : null;
  const [draft, setDraft] = useState(saved);
  const [saving, setSaving] = useState(false);
  const trimmed = draft.trim();
  const valid = trimmed.length === 0 || parseRemoteOpenOverride(trimmed) !== null;
  const canSave = !saving && valid && trimmed !== saved;

  const save = () => {
    if (!canSave) return;
    setSaving(true);
    saveEditorSshHost(environmentId, trimmed).then(
      () => {
        setSaving(false);
        onDone();
      },
      (error: unknown) => {
        setSaving(false);
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt`Could not save the editor SSH host`,
            description: error instanceof Error ? error.message : undefined,
          }),
        );
      },
    );
  };

  return (
    <form
      className="flex min-h-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <DialogHeader>
        <DialogTitle>
          <T>Editor SSH host</T>
        </DialogTitle>
        <DialogDescription>
          <T>
            Editors open this environment's files over SSH from this device. Enter an SSH config
            alias, a host, or user@host. Leave empty to choose automatically.
          </T>
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <div className="grid gap-1.5">
          <Label htmlFor="editor-ssh-host">
            <T>Host</T>
          </Label>
          <Input
            id="editor-ssh-host"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={automaticHost ?? gt`Automatic`}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            disabled={saving}
            autoFocus
          />
          {automaticHost !== null ? (
            <p className="text-sm text-muted-foreground">
              <T>
                Automatic: <Var>{automaticHost}</Var>
              </T>
            </p>
          ) : null}
        </div>
      </DialogPanel>
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>
          <T>Cancel</T>
        </DialogClose>
        <Button type="submit" disabled={!canSave}>
          {saving ? gt`Saving…` : gt`Save`}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** A device-local SSH host for opening an environment's files in an editor. */
export function EditorSshHostDialog({
  open,
  onOpenChange,
  environmentId,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly environmentId: EnvironmentId;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="max-w-md">
        <EditorSshHostForm environmentId={environmentId} onDone={() => onOpenChange(false)} />
      </DialogPopup>
    </Dialog>
  );
}
