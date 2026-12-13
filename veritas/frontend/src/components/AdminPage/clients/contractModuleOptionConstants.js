export function buildDefaultContractModuleOptionDraft() {
  return {
    moduleKey: "",
    label: "",
    icon: "mdi:puzzle-outline",
    enabled: true,
    sortOrder: "",
  };
}
export function buildContractModuleOptionDraftFromModule(mod) {
  return {
    moduleKey: mod.moduleKey || "",
    label: mod.label || "",
    icon: mod.icon || "mdi:puzzle-outline",
    enabled: mod.enabled !== false,
    sortOrder: String(mod.sortOrder ?? ""),
  };
}
