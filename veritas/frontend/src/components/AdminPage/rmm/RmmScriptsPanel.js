import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "react-toastify";
import {
  addRmmScriptPresets,
  deleteRmmScript,
  fetchRmmScripts,
  saveRmmScript,
} from "../../../api/rmm";
import { useCan } from "../../../contexts/PermissionsContext";
import { useAppLocale } from "../../../hooks/useAppGeneralSettings";
import { createLocaleGetter, interpolate } from "../../../i18n/translate";
import {
  Badge,
  Btn,
  BtnIcon,
  ConfirmModal,
  Field,
  FormGrid,
  Input,
  Modal,
  Select,
  Table,
  Textarea,
} from "../AdminUi";
import SettingsSection from "../platform/AdminGeneralSettingsSection";
import styles from "./AdminRmm.module.css";

const COPY = {
  fr: {
    title: "Bibliothèque de scripts",
    description:
      "Scripts réutilisables, lancés depuis l'onglet RMM → Actions d'un ordinateur ou d'un serveur. Ils s'exécutent en tant que SYSTEM (Windows) ou root (Linux, macOS).",
    add: "Nouveau script",
    empty:
      "Aucun script. Ajoutez vos scripts de maintenance (nettoyage, diagnostics, déploiement…).",
    colName: "Nom",
    colPlatform: "Plateforme",
    colShell: "Interpréteur",
    colTimeout: "Délai max",
    colAuthor: "Auteur",
    edit: "Modifier",
    delete: "Supprimer",
    modalNew: "Nouveau script",
    modalEdit: "Modifier le script",
    name: "Nom",
    descriptionField: "Description",
    platform: "Plateforme",
    shell: "Interpréteur",
    timeout: "Délai max (secondes)",
    body: "Script",
    save: "Enregistrer",
    cancel: "Annuler",
    saved: "Script enregistré",
    deleted: "Script supprimé",
    deleteTitle: "Supprimer ce script ?",
    deleteMessage:
      "« {name} » sera retiré de la bibliothèque. L'historique des exécutions est conservé.",
    readOnly:
      "Lecture seule : il faut la permission « RMM · actions à distance » pour modifier les scripts.",
    platforms: { windows: "Windows", linux: "Linux", macos: "macOS", any: "Linux et macOS" },
    import: "Importer",
    export: "Exporter",
    importInvalid: "Fichier invalide : un JSON avec une liste « scripts » est attendu.",
    importDone:
      "{created} script(s) importé(s), {skipped} ignoré(s) (nom déjà présent), {failed} en erreur.",
    presets: "Scripts prêts à l'emploi",
    presetsTitle: "Ajouter les scripts prêts à l'emploi ?",
    presetsMessage:
      "Les scripts courants (nettoyage disque, Windows Update, réseau, Defender, BitLocker, impression…) seront ajoutés à la bibliothèque. Ceux dont le nom existe déjà sont laissés tels quels.",
    presetsDone: "{created} script(s) ajouté(s), {skipped} déjà présent(s).",
    presetsConfirm: "Ajouter",
  },
  en: {
    title: "Script library",
    description:
      "Reusable scripts, run from RMM → Actions on a computer or server. They run as SYSTEM (Windows) or root (Linux, macOS).",
    add: "New script",
    empty: "No script yet. Add your maintenance scripts (cleanup, diagnostics, deployment…).",
    colName: "Name",
    colPlatform: "Platform",
    colShell: "Shell",
    colTimeout: "Timeout",
    colAuthor: "Author",
    edit: "Edit",
    delete: "Delete",
    modalNew: "New script",
    modalEdit: "Edit script",
    name: "Name",
    descriptionField: "Description",
    platform: "Platform",
    shell: "Shell",
    timeout: "Timeout (seconds)",
    body: "Script",
    save: "Save",
    cancel: "Cancel",
    saved: "Script saved",
    deleted: "Script deleted",
    deleteTitle: "Delete this script?",
    deleteMessage: "« {name} » will be removed from the library. Run history is kept.",
    readOnly: "Read-only: editing scripts needs the « RMM · remote actions » permission.",
    platforms: { windows: "Windows", linux: "Linux", macos: "macOS", any: "Linux and macOS" },
    import: "Import",
    export: "Export",
    importInvalid: "Invalid file: expected JSON with a « scripts » list.",
    importDone:
      "{created} script(s) imported, {skipped} skipped (name already exists), {failed} failed.",
    presets: "Ready-made scripts",
    presetsTitle: "Add the ready-made scripts?",
    presetsMessage:
      "Common scripts (disk cleanup, Windows Update, network, Defender, BitLocker, printing…) will be added to the library. Scripts whose name already exists are left as they are.",
    presetsDone: "{created} script(s) added, {skipped} already there.",
    presetsConfirm: "Add",
  },
};
const getCopy = createLocaleGetter(COPY, "en");
const SHELLS = {
  windows: ["powershell", "cmd"],
  linux: ["bash", "sh"],
  macos: ["zsh", "bash", "sh"],
  any: ["sh", "bash"],
};
const EMPTY = {
  name: "",
  description: "",
  platform: "windows",
  shell: "powershell",
  timeoutSeconds: 300,
  body: "",
};

export default function RmmScriptsPanel() {
  const locale = useAppLocale();
  const copy = useMemo(() => getCopy(locale), [locale]);
  const canEdit = useCan("rmm.remote_actions");
  const [scripts, setScripts] = useState([]);
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [toDelete, setToDelete] = useState(null);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const fileInput = useRef(null);

  const load = useCallback(async () => {
    try {
      setScripts(await fetchRmmScripts());
    } catch (err) {
      toast.error(err.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const set = (key, value) =>
    setDraft((d) => {
      const next = { ...d, [key]: value };
      if (key === "platform" && !SHELLS[value].includes(next.shell)) next.shell = SHELLS[value][0];
      return next;
    });

  const save = async () => {
    setSaving(true);
    try {
      await saveRmmScript({ ...draft, timeoutSeconds: Number(draft.timeoutSeconds) || 300 });
      toast.success(copy.saved);
      setDraft(null);
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  // Collection format: { "format": "veritas-rmm-scripts", "scripts": [{ name, description,
  // platform, shell, timeoutSeconds, body }] } — a bare array is accepted too.
  // Scripts whose name already exists are skipped so local edits are never overwritten.
  const importFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    let list;
    try {
      const parsed = JSON.parse(await file.text());
      list = Array.isArray(parsed) ? parsed : parsed?.scripts;
      if (!Array.isArray(list)) throw new Error("no list");
    } catch {
      toast.error(copy.importInvalid);
      return;
    }
    await importList(list);
  };

  const addPresets = async () => {
    setPresetsOpen(false);
    try {
      const { created = 0, skipped = 0 } = await addRmmScriptPresets();
      toast.success(interpolate(copy.presetsDone, { created, skipped }));
      load();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const importList = async (list) => {
    const existing = new Set(scripts.map((s) => s.name.trim().toLowerCase()));
    let created = 0;
    let skipped = 0;
    let failed = 0;
    for (const item of list) {
      const name = String(item?.name || "").trim();
      if (!name || existing.has(name.toLowerCase())) {
        skipped += 1;
        continue;
      }
      try {
        await saveRmmScript({
          name,
          description: item.description || "",
          platform: item.platform,
          shell: item.shell,
          timeoutSeconds: Number(item.timeoutSeconds ?? item.timeout_seconds) || 300,
          body: item.body,
        });
        existing.add(name.toLowerCase());
        created += 1;
      } catch (err) {
        failed += 1;
        toast.error(`${name} : ${err.message}`);
      }
    }
    toast.info(interpolate(copy.importDone, { created, skipped, failed }));
    load();
  };

  const exportAll = () => {
    const data = {
      format: "veritas-rmm-scripts",
      version: 1,
      scripts: scripts.map((s) => ({
        name: s.name,
        description: s.description || "",
        platform: s.platform,
        shell: s.shell,
        timeoutSeconds: s.timeout_seconds,
        body: s.body,
      })),
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "veritas-rmm-scripts.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  const remove = async () => {
    const target = toDelete;
    setToDelete(null);
    try {
      await deleteRmmScript(target.id);
      toast.success(copy.deleted);
      load();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const headerActions = (
    <>
      {scripts.length ? (
        <Btn variant="secondary" icon="mdi:download-outline" onClick={exportAll}>
          {copy.export}
        </Btn>
      ) : null}
      {canEdit ? (
        <>
          <input
            ref={fileInput}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={importFile}
          />
          <Btn
            variant="secondary"
            icon="mdi:upload-outline"
            onClick={() => fileInput.current?.click()}
          >
            {copy.import}
          </Btn>
          <Btn
            variant="secondary"
            icon="mdi:script-text-play-outline"
            onClick={() => setPresetsOpen(true)}
          >
            {copy.presets}
          </Btn>
          <Btn icon="mdi:plus" onClick={() => setDraft({ ...EMPTY })}>
            {copy.add}
          </Btn>
        </>
      ) : null}
    </>
  );

  return (
    <SettingsSection
      title={copy.title}
      description={copy.description}
      icon="mdi:script-text-outline"
      action={headerActions}
    >
      {!canEdit ? <p className={styles.sectionNotice}>{copy.readOnly}</p> : null}
      <Table
        emptyMessage={copy.empty}
        onRowClick={
          canEdit
            ? (row) => setDraft({ ...row._raw, timeoutSeconds: row._raw.timeout_seconds })
            : undefined
        }
        columns={[
          {
            key: "name",
            label: copy.colName,
            render: (r) => (
              <span>
                <strong>{r.name}</strong>
                {r.description ? (
                  <span className={styles.agentVersionTarget}> · {r.description}</span>
                ) : null}
              </span>
            ),
          },
          {
            key: "platform",
            label: copy.colPlatform,
            render: (r) => (
              <Badge variant="muted">{copy.platforms[r.platform] || r.platform}</Badge>
            ),
          },
          { key: "shell", label: copy.colShell },
          { key: "timeout", label: copy.colTimeout, render: (r) => `${r.timeout_seconds} s` },
          { key: "author", label: copy.colAuthor, render: (r) => r.created_by_name || "-" },
          {
            key: "actions",
            label: "",
            render: (r) =>
              canEdit ? (
                <span
                  className={styles.agentRowActions}
                  onClick={(e) => e.stopPropagation()}
                  role="presentation"
                >
                  <BtnIcon
                    icon="mdi:delete-outline"
                    variant="danger"
                    title={copy.delete}
                    onClick={() => setToDelete(r)}
                  />
                </span>
              ) : null,
          },
        ]}
        rows={scripts.map((s) => ({ ...s, _raw: s }))}
      />

      <Modal
        open={Boolean(draft)}
        onClose={() => !saving && setDraft(null)}
        title={draft?.id ? copy.modalEdit : copy.modalNew}
        icon="mdi:script-text-outline"
        width="820px"
        footer={
          <>
            <Btn variant="secondary" onClick={() => setDraft(null)} disabled={saving}>
              {copy.cancel}
            </Btn>
            <Btn
              icon="mdi:content-save-outline"
              onClick={save}
              disabled={saving || !draft?.name?.trim() || !draft?.body?.trim()}
            >
              {copy.save}
            </Btn>
          </>
        }
      >
        {draft ? (
          <FormGrid cols={2}>
            <Field label={copy.name}>
              <Input
                value={draft.name}
                maxLength={120}
                onChange={(e) => set("name", e.target.value)}
              />
            </Field>
            <Field label={copy.descriptionField}>
              <Input
                value={draft.description || ""}
                maxLength={500}
                onChange={(e) => set("description", e.target.value)}
              />
            </Field>
            <Field label={copy.platform}>
              <Select value={draft.platform} onChange={(e) => set("platform", e.target.value)}>
                {Object.keys(SHELLS).map((p) => (
                  <option key={p} value={p}>
                    {copy.platforms[p]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={copy.shell}>
              <Select value={draft.shell} onChange={(e) => set("shell", e.target.value)}>
                {SHELLS[draft.platform].map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={copy.timeout}>
              <Input
                type="number"
                min={10}
                max={3600}
                value={draft.timeoutSeconds}
                onChange={(e) => set("timeoutSeconds", e.target.value)}
              />
            </Field>
            <Field label={copy.body} spanFull>
              <Textarea
                rows={14}
                spellCheck={false}
                className={styles.scriptBody}
                value={draft.body}
                onChange={(e) => set("body", e.target.value)}
              />
            </Field>
          </FormGrid>
        ) : null}
      </Modal>

      <ConfirmModal
        open={Boolean(toDelete)}
        title={copy.deleteTitle}
        message={toDelete ? interpolate(copy.deleteMessage, { name: toDelete.name }) : ""}
        confirmLabel={copy.delete}
        onConfirm={remove}
        onClose={() => setToDelete(null)}
      />
      <ConfirmModal
        open={presetsOpen}
        title={copy.presetsTitle}
        message={copy.presetsMessage}
        confirmLabel={copy.presetsConfirm}
        confirmVariant="primary"
        onConfirm={addPresets}
        onClose={() => setPresetsOpen(false)}
      />
    </SettingsSection>
  );
}
