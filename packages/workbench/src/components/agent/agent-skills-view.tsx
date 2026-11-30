import { useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Pencil, Plus, Sparkles, Trash2 } from "lucide-react";

import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@infinite-canvas/plugin-sdk/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@infinite-canvas/plugin-sdk/ui/alert-dialog";
import { Input } from "@infinite-canvas/plugin-sdk/ui/input";
import { Label } from "@infinite-canvas/plugin-sdk/ui/label";
import { Switch } from "@infinite-canvas/plugin-sdk/ui/switch";
import { Textarea } from "@infinite-canvas/plugin-sdk/ui/textarea";
import { canvasThemes } from "@workbench/lib/canvas-theme";
import { filterSkills, skillLabel, type ManagedSkill, type SkillInput } from "@workbench/lib/agent/skills";
import { useSkillText } from "@workbench/lib/agent/skill-i18n";
import { useAgentSkillStore } from "@workbench/stores/use-agent-skill-store";
import { useAgentStore } from "@workbench/stores/use-agent-store";
import { useThemeStore } from "@workbench/stores/use-theme-store";

type EditorState = { mode: "create" } | { mode: "edit"; skill: ManagedSkill };
type FormState = { name: string; displayName: string; description: string; instructions: string; defaultPrompt: string };

const emptyForm: FormState = { name: "", displayName: "", description: "", instructions: "", defaultPrompt: "" };

function formFromSkill(skill: ManagedSkill): FormState {
    return {
        name: skill.name,
        displayName: skill.displayName ?? "",
        description: skill.description,
        instructions: skill.instructions,
        defaultPrompt: skill.defaultPrompt ?? "",
    };
}

function toInput(form: FormState): SkillInput {
    return {
        name: form.name,
        displayName: form.displayName,
        description: form.description,
        instructions: form.instructions,
        defaultPrompt: form.defaultPrompt,
    };
}

export function AgentSkillsView() {
    const t = useSkillText();
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const skills = useAgentSkillStore((state) => state.skills);
    const loading = useAgentSkillStore((state) => state.loading);
    const loaded = useAgentSkillStore((state) => state.loaded);
    const error = useAgentSkillStore((state) => state.error);
    const [keyword, setKeyword] = useState("");
    const [editor, setEditor] = useState<EditorState | null>(null);
    const [form, setForm] = useState<FormState>(emptyForm);
    const [saving, setSaving] = useState(false);
    const [pendingDelete, setPendingDelete] = useState<ManagedSkill | null>(null);
    const visible = useMemo(() => filterSkills(skills, keyword), [skills, keyword]);

    useEffect(() => {
        if (!loaded && !loading) void useAgentSkillStore.getState().loadSkills();
    }, [loaded, loading]);

    const openCreate = () => {
        setForm(emptyForm);
        setEditor({ mode: "create" });
    };
    const openEdit = (skill: ManagedSkill) => {
        setForm(formFromSkill(skill));
        setEditor({ mode: "edit", skill });
    };
    const useSkill = (skill: ManagedSkill) => {
        if (!skill.enabled) return;
        useAgentSkillStore.getState().requestInsert(skill.name);
        useAgentStore.getState().setAgentState({ activeTab: "chat" });
    };
    const save = async () => {
        if (saving || !editor) return;
        setSaving(true);
        try {
            if (editor.mode === "create") {
                await useAgentSkillStore.getState().createSkill(toInput(form));
                toast.success(t("created"));
            } else {
                await useAgentSkillStore.getState().updateSkill(editor.skill.name, toInput(form));
                toast.success(t("updated"));
            }
            setEditor(null);
        } catch (cause) {
            toast.error(cause instanceof Error ? cause.message : t("saveFailed"));
        } finally {
            setSaving(false);
        }
    };
    const confirmDelete = async () => {
        if (!pendingDelete) return;
        try {
            await useAgentSkillStore.getState().deleteSkill(pendingDelete.name);
            toast.success(t("deleted"));
            if (editor?.mode === "edit" && editor.skill.name === pendingDelete.name) setEditor(null);
        } catch (cause) {
            toast.error(cause instanceof Error ? cause.message : t("saveFailed"));
        } finally {
            setPendingDelete(null);
        }
    };
    const toggleEnabled = async (skill: ManagedSkill, enabled: boolean) => {
        try {
            await useAgentSkillStore.getState().setEnabled(skill.name, enabled);
            toast.success(enabled ? t("enabledOn") : t("enabledOff"));
        } catch (cause) {
            toast.error(cause instanceof Error ? cause.message : t("saveFailed"));
        }
    };

    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <div className="shrink-0 border-b px-4 py-3" style={{ borderColor: theme.node.stroke }}>
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <div className="text-sm font-semibold">{t("title")}</div>
                        <div className="mt-0.5 text-xs leading-5" style={{ color: theme.node.muted }}>{t("description")}</div>
                    </div>
                    <Button type="button" variant="ghost" size="sm" className="shrink-0" onClick={openCreate}><Plus className="size-4" />{t("create")}</Button>
                </div>
                <Input className="mt-3" value={keyword} onChange={(event) => setKeyword(event.target.value)} placeholder={t("search")} aria-label={t("search")} />
            </div>
            <div className="thin-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-3">
                {error ? <p role="alert" className="mb-3 text-xs" style={{ color: theme.node.muted }}>{t("loadFailed")}</p> : null}
                {loading && !skills.length ? (
                    <p className="py-10 text-center text-sm" style={{ color: theme.node.muted }}>{t("loading")}</p>
                ) : !visible.length ? (
                    <p className="py-10 text-center text-sm" style={{ color: theme.node.muted }}>{skills.length ? t("noMatch") : t("empty")}</p>
                ) : (
                    <ul className="flex flex-col gap-2">
                        {visible.map((skill) => (
                            <li key={skill.name} className="rounded-xl border px-3 py-3" style={{ borderColor: theme.node.stroke }}>
                                <div className="flex items-start gap-2">
                                    <Sparkles className="mt-0.5 size-4 shrink-0" style={{ color: theme.node.muted }} />
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-2">
                                            <div className="truncate text-sm font-medium">{skillLabel(skill)}</div>
                                            {skill.displayName ? <div className="truncate text-xs" style={{ color: theme.node.muted }}>{skill.name}</div> : null}
                                        </div>
                                        <p className="mt-1 line-clamp-2 text-xs leading-5" style={{ color: theme.node.muted }}>{skill.shortDescription || skill.description}</p>
                                    </div>
                                    <Switch checked={skill.enabled} onCheckedChange={(checked) => void toggleEnabled(skill, checked)} aria-label={skill.enabled ? t("disable") : t("enable")} />
                                </div>
                                <div className="mt-2 flex flex-wrap justify-end gap-1">
                                    <Button type="button" variant="ghost" size="xs" disabled={!skill.enabled} onClick={() => useSkill(skill)}>{t("use")}</Button>
                                    <Button type="button" variant="ghost" size="icon-xs" aria-label={t("edit")} onClick={() => openEdit(skill)}><Pencil className="size-3.5" /></Button>
                                    <Button type="button" variant="ghost" size="icon-xs" aria-label={t("delete")} onClick={() => setPendingDelete(skill)}><Trash2 className="size-3.5" /></Button>
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
            <Dialog open={Boolean(editor)} onOpenChange={(open) => { if (!open && !saving) setEditor(null); }}>
                <DialogContent className="max-h-[min(90vh,720px)] overflow-y-auto sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>{editor?.mode === "edit" ? t("editorEdit") : t("editorCreate")}</DialogTitle>
                        <DialogDescription>{t("nameHint")}</DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-3">
                        <Field label={t("name")} required>
                            <Input value={form.name} disabled={editor?.mode === "edit" || saving} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} placeholder="summarize-canvas" />
                        </Field>
                        <Field label={t("displayName")}>
                            <Input value={form.displayName} disabled={saving} onChange={(event) => setForm((current) => ({ ...current, displayName: event.target.value }))} />
                        </Field>
                        <Field label={t("descriptionField")} required>
                            <Textarea rows={3} value={form.description} disabled={saving} onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))} />
                        </Field>
                        <Field label={t("instructions")} required>
                            <Textarea rows={8} value={form.instructions} disabled={saving} onChange={(event) => setForm((current) => ({ ...current, instructions: event.target.value }))} />
                        </Field>
                        <Field label={t("defaultPrompt")} hint={t("defaultPromptHint")}>
                            <Textarea rows={2} value={form.defaultPrompt} disabled={saving} onChange={(event) => setForm((current) => ({ ...current, defaultPrompt: event.target.value }))} />
                        </Field>
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="outline" disabled={saving} onClick={() => setEditor(null)}>{t("cancel")}</Button>
                        <Button type="button" disabled={saving} onClick={() => void save()}>{t("save")}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
            <AlertDialog open={Boolean(pendingDelete)} onOpenChange={(open) => { if (!open) setPendingDelete(null); }}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{t("deleteTitle")}</AlertDialogTitle>
                        <AlertDialogDescription>{t("deleteDescription")}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
                        <AlertDialogAction onClick={() => void confirmDelete()}>{t("delete")}</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}

function Field({ label, required, hint, children }: { label: string; required?: boolean; hint?: string; children: ReactNode }) {
    return (
        <label className="grid gap-1.5 text-sm">
            <span className="flex items-center gap-1">
                <Label className="text-sm">{label}</Label>
                {required ? <span className="text-xs text-muted-foreground">*</span> : null}
            </span>
            {children}
            {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
        </label>
    );
}
