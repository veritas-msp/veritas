import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "react-toastify";
import { useAdminPageCopy } from "../../../hooks/useAdminCopy";
import { useCommonCopy } from "../../../hooks/useCommonCopy";
import {
  deleteLoginBrandingAsset,
  fetchLoginBrandingAdmin,
  updateLoginBranding,
  uploadLoginBrandingAsset,
} from "../../../api/platform/loginBranding";
import { sanitizeLoginBrandingHtml } from "../../../utils/sanitizeHtml";
import {
  DEFAULT_CANVAS_POSITIONS,
  DEFAULT_SIDE_COLORS,
  LOGIN_BRANDING_MAX_UPLOAD_BYTES,
  LOGIN_CANVAS_ELEMENTS,
  LOGIN_SIDES,
  LOGIN_TYPO_DEFAULTS,
  LOGIN_TYPO_OPTIONS,
  buildLoginAdminPreviewStyleVars,
  canvasElementStyle,
  flatToSideForm,
  normalizeCanvasPositions,
  resolveBrandingText,
  resolveLoginAssetUrl,
  sideFormToFlat,
} from "../../../utils/auth/loginBrandingUtils";
import { Page, Field, Input, Textarea, Btn, Switch, FormGrid, SegmentField } from "../AdminUi";
import adminUi from "../AdminUi.module.css";
import s from "./AdminLoginBranding.module.css";
import gs from "./AdminGeneralSettingsPlatform.module.css";
import SettingsSection from "./AdminGeneralSettingsSection";
import AdminGeneralSettingsLoading from "./AdminGeneralSettingsLoading";
import { useFinderNavIndicator } from "../../UiKit";
import { AdminShellTab } from "../AdminPlatformShell";

function AnimatedTabs({ items, active, onChange, ariaLabel, disabled = false }) {
  const { trackRef, indicator } = useFinderNavIndicator([
    active,
    items.map((item) => item.key).join("|"),
  ]);
  return (
    <div className={gs.tabs} ref={trackRef} role="tablist" aria-label={ariaLabel}>
      {indicator.ready ? (
        <span
          className={gs.tabIndicator}
          style={{
            transform: `translate3d(${indicator.left}px, 0, 0)`,
            width: indicator.width,
            height: indicator.height,
          }}
          aria-hidden
        />
      ) : null}
      {items.map((item) => (
        <AdminShellTab
          key={item.key}
          item={item}
          isActive={active === item.key}
          onSelect={onChange}
          disabled={disabled}
        />
      ))}
    </div>
  );
}

const SIZE_ICONS = {
  sm: "mdi:format-font-size-decrease",
  md: "mdi:format-size",
  lg: "mdi:format-font-size-increase",
  xl: "mdi:format-annotation-plus",
};

function sizeSegmentOptions(values, labels = {}) {
  return values.map((value) => ({
    value,
    icon: SIZE_ICONS[value] || "mdi:format-size",
    title: labels[value] || value,
  }));
}

function labeledSegmentOptions(values, labels = {}, icons = {}) {
  return values.map((value) => ({
    value,
    icon: icons[value] || undefined,
    label: labels[value] || value,
    title: labels[value] || value,
  }));
}

const EMPTY_SIDE = {
  enabled: false,
  headlineLine1: "",
  headlineLine2: "",
  sub: "",
  features: "",
  brandName: "",
  logoPath: "",
  logoTransparent: false,
  logoBgColor: "",
  bgImagePath: "",
  bgColorStart: "",
  bgColorEnd: "",
  accentColor: "",
  rightBgColor: "",
  rightBgImagePath: "",
  footerText: "",
  ...LOGIN_TYPO_DEFAULTS,
  canvasPositions: { ...DEFAULT_CANVAS_POSITIONS },
  htmlBlock: "",
  formHtml: "",
};

const SECTION_TABS = [
  { key: "template", icon: "mdi:view-dashboard-outline" },
  { key: "identity", icon: "mdi:palette-outline" },
  { key: "texts", icon: "mdi:text-box-outline" },
  { key: "advanced", icon: "mdi:tune-variant" },
];

/** Adresse publique de chaque page de connexion. */
const SIDE_PATHS = { agent: "/login", client: "/portail" };

/** Modèles dont le volet de droite (couleur / image) reste visible. */
const LAYOUTS_WITH_RIGHT_PANEL = new Set([
  "split_left",
  "split_right",
  "split_half",
  "top_band",
  "minimal",
]);

/** Vignette schématique d'un modèle, aux couleurs de la page. */
function TemplateThumb({ layout, colors }) {
  const panel = { background: `linear-gradient(160deg, ${colors.start}, ${colors.end})` };
  const right = { background: colors.right };
  const card = (
    <span className={s.thumbCard}>
      <i style={{ background: colors.accent }} />
    </span>
  );
  const text = (
    <span className={s.thumbText}>
      <b />
      <b />
      <em />
    </span>
  );
  return (
    <span className={`${s.thumb} ${s[`thumb_${layout}`] || ""}`} aria-hidden>
      {layout === "minimal" ? null : (
        <span className={s.thumbPanel} style={panel}>
          {text}
        </span>
      )}
      <span className={s.thumbRight} style={right}>
        {layout === "minimal" ? (
          <span className={s.thumbLogo} style={{ background: colors.accent }} />
        ) : null}
        {card}
      </span>
    </span>
  );
}

function ColorField({ label, hint, value, onChange, fallback }) {
  const display = value || fallback || "#000000";
  return (
    <Field label={label} hint={hint}>
      <div className={s.colorRow}>
        <input
          type="color"
          className={s.colorInput}
          value={display}
          onChange={(e) => onChange(e.target.value)}
          aria-label={label}
        />
        <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={fallback} />
        {value ? (
          <button type="button" className={s.colorReset} onClick={() => onChange("")}>
            ×
          </button>
        ) : null}
      </div>
    </Field>
  );
}

function SelectField({ label, hint, value, onChange, options, optionLabels }) {
  return (
    <Field label={label} hint={hint}>
      <select className={s.select} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((opt) => (
          <option key={opt} value={opt}>
            {optionLabels?.[opt] || opt}
          </option>
        ))}
      </select>
    </Field>
  );
}

function AssetUploadField({
  label,
  hint,
  path,
  onUpload,
  onDelete,
  uploading,
  chooseLabel,
  removeLabel,
  previewBackground,
}) {
  const inputRef = useRef(null);
  const previewUrl = resolveLoginAssetUrl(path);
  return (
    <Field label={label} hint={hint}>
      <div className={s.assetBox}>
        {previewUrl ? (
          <div
            className={s.assetPreview}
            style={previewBackground ? { background: previewBackground } : undefined}
          >
            <img src={previewUrl} alt="" />
          </div>
        ) : (
          <div className={s.assetPlaceholder}>-</div>
        )}
        <div className={s.assetActions}>
          <Btn
            variant="secondary"
            icon="mdi:upload"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
          >
            {uploading ? "…" : chooseLabel}
          </Btn>
          {path ? (
            <Btn variant="ghost" disabled={uploading} onClick={onDelete}>
              {removeLabel}
            </Btn>
          ) : null}
        </div>
        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
          className={s.hiddenFile}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) onUpload(file);
          }}
        />
      </div>
    </Field>
  );
}

function LoginPreview({ side, form, copy, onCanvasPosChange, embedded = false }) {
  const leftRef = useRef(null);
  const rightRef = useRef(null);
  const defaults = DEFAULT_SIDE_COLORS[side];
  const isCanvas = form.layoutMode === "canvas";
  const canvasPos = normalizeCanvasPositions(form.canvasPositions);
  const bgStart = form.bgColorStart || defaults.bgColorStart;
  const bgEnd = form.bgColorEnd || defaults.bgColorEnd;
  const accent = form.accentColor || defaults.accentColor;
  const logoUrl = resolveLoginAssetUrl(form.logoPath);
  const bgImageUrl = resolveLoginAssetUrl(form.bgImagePath);
  const rightBgImageUrl = resolveLoginAssetUrl(form.rightBgImagePath);
  const logoBg = form.logoBgColor || defaults.logoBgColor;
  const features = String(form.features || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 3);
  const htmlSafe = form.htmlBlock ? sanitizeLoginBrandingHtml(form.htmlBlock) : "";
  const typoStyle = buildLoginAdminPreviewStyleVars(form);
  const panelStyle = {
    ...typoStyle,
    background: bgImageUrl
      ? `linear-gradient(160deg, ${bgStart}dd 0%, ${bgEnd}dd 100%), url("${bgImageUrl}") center/cover`
      : `linear-gradient(160deg, ${bgStart} 0%, ${bgEnd} 100%)`,
    ...(isCanvas
      ? {
          textAlign: "left",
          justifyContent: "flex-start",
          alignItems: "stretch",
        }
      : {
          textAlign: form.contentAlign === "center" ? "center" : "left",
          justifyContent:
            form.contentValign === "center"
              ? "center"
              : form.contentValign === "bottom"
                ? "flex-end"
                : "flex-start",
          alignItems: form.contentAlign === "center" ? "center" : "stretch",
        }),
  };
  const rightPanelStyle = {
    ...(rightBgImageUrl
      ? {
          backgroundColor: form.rightBgColor || defaults.rightBgColor,
          backgroundImage: `url("${rightBgImageUrl}")`,
          backgroundSize: "cover",
          backgroundPosition: "center",
        }
      : {
          background: form.rightBgColor || defaults.rightBgColor,
        }),
    ...(isCanvas ? { position: "relative", alignItems: "stretch", justifyContent: "stretch" } : {}),
  };
  const headline1 = resolveBrandingText(form.headlineLine1, copy.previewHeadline1);
  const headline2 = resolveBrandingText(form.headlineLine2, copy.previewHeadline2);
  const sub = resolveBrandingText(form.sub, copy.previewSub);
  const brandName = form.brandName === "" ? "Veritas" : String(form.brandName || "").trim() || "";
  const htmlBlock = htmlSafe ? (
    <div className={s.previewHtml} dangerouslySetInnerHTML={{ __html: htmlSafe }} />
  ) : null;

  const startDrag = (key, panelRef) => (e) => {
    if (!isCanvas || !onCanvasPosChange || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const panel = panelRef.current;
    if (!panel) return;
    const rect = panel.getBoundingClientRect();
    const onMove = (ev) => {
      const x = Math.min(
        95,
        Math.max(0, Math.round(((ev.clientX - rect.left) / rect.width) * 1000) / 10),
      );
      const y = Math.min(
        95,
        Math.max(0, Math.round(((ev.clientY - rect.top) / rect.height) * 1000) / 10),
      );
      onCanvasPosChange(key, { x, y });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const canvasItem = (key, panelRef, className, children, Tag = "div") => {
    if (!isCanvas) return <Tag className={className}>{children}</Tag>;
    return (
      <Tag
        className={`${className} ${s.canvasDraggable}`}
        style={canvasElementStyle(canvasPos[key])}
        onPointerDown={startDrag(key, panelRef)}
        role="button"
        tabIndex={0}
        title={copy.canvasDragHint || "Drag to move"}
      >
        {children}
      </Tag>
    );
  };

  return (
    <div className={embedded ? s.previewShellEmbedded : s.previewShell}>
      {!embedded ? (
        <p className={s.previewLabel}>
          {copy.previewLabel}
          {isCanvas ? (
            <span className={s.previewCanvasHint}> · {copy.canvasDragHint || "Drag elements"}</span>
          ) : null}
        </p>
      ) : null}
      <div
        className={`${s.previewFrame}${!isCanvas ? ` ${s[`frame_${form.pageLayout}`] || ""}` : ""}`}
      >
        <aside
          ref={leftRef}
          className={`${s.previewLeft}${isCanvas ? ` ${s.previewLeftCanvas}` : ""}`}
          style={panelStyle}
          // Aperçu de la page de connexion : ses couleurs sont celles choisies ici, pas celles du thème.
          data-skin-keep=""
        >
          {isCanvas ? (
            <>
              {canvasItem(
                "brand",
                leftRef,
                s.previewBrand,
                <>
                  {logoUrl ? (
                    <img
                      src={logoUrl}
                      alt=""
                      className={s.previewLogo}
                      style={
                        form.logoTransparent
                          ? { background: logoBg }
                          : { background: "transparent" }
                      }
                    />
                  ) : (
                    <div className={s.previewBrandIcon} style={{ background: accent }}>
                      V
                    </div>
                  )}
                  <span className={s.previewBrandName}>{brandName || "\u00A0"}</span>
                </>,
              )}
              {canvasItem(
                "headline",
                leftRef,
                s.previewHeadline,
                <>
                  {headline1}
                  {headline1 || headline2 ? <br /> : null}
                  {headline2}
                </>,
                "h3",
              )}
              {canvasItem("sub", leftRef, s.previewSub, sub, "p")}
              {canvasItem(
                "features",
                leftRef,
                s.previewFeatures,
                features.map((item) => (
                  <li key={item}>
                    <span style={{ background: accent }} />
                    {item}
                  </li>
                )),
                "ul",
              )}
              {htmlSafe
                ? canvasItem(
                    "html",
                    leftRef,
                    s.previewHtml,
                    <span dangerouslySetInnerHTML={{ __html: htmlSafe }} />,
                  )
                : null}
            </>
          ) : (
            <>
              <div className={s.previewTop}>
                {form.htmlPosition === "before_headline" ? htmlBlock : null}
                <div
                  className={s.previewBrand}
                  style={form.logoAlign === "center" ? { justifyContent: "center" } : undefined}
                >
                  {logoUrl ? (
                    <img
                      src={logoUrl}
                      alt=""
                      className={s.previewLogo}
                      style={
                        form.logoTransparent
                          ? { background: logoBg }
                          : { background: "transparent" }
                      }
                    />
                  ) : (
                    <div className={s.previewBrandIcon} style={{ background: accent }}>
                      V
                    </div>
                  )}
                  <span className={s.previewBrandName}>{brandName || "\u00A0"}</span>
                </div>
                <h3 className={s.previewHeadline}>
                  {headline1}
                  {headline1 || headline2 ? <br /> : null}
                  {headline2}
                </h3>
                <p className={s.previewSub}>{sub}</p>
                {form.htmlPosition === "after_sub" ? htmlBlock : null}
              </div>
              <div
                className={`${s.previewBottom}${form.contentValign === "center" || form.contentValign === "bottom" ? ` ${s.previewBottomInline}` : ""}`}
              >
                {features.length > 0 ? (
                  <ul
                    className={s.previewFeatures}
                    style={form.contentAlign === "center" ? { alignItems: "center" } : undefined}
                  >
                    {features.map((item) => (
                      <li key={item}>
                        <span style={{ background: accent }} />
                        {item}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {form.htmlPosition === "after_features" || !form.htmlPosition ? htmlBlock : null}
                {form.htmlPosition === "bottom" ? htmlBlock : null}
              </div>
            </>
          )}
        </aside>
        <div
          ref={rightRef}
          className={`${s.previewRight}${isCanvas ? ` ${s.previewRightCanvas}` : ""}`}
          style={rightPanelStyle}
        >
          {isCanvas ? (
            <div
              className={`${s.previewCard} ${s.canvasDraggable}`}
              style={canvasElementStyle(canvasPos.formCard)}
              onPointerDown={startDrag("formCard", rightRef)}
              role="button"
              tabIndex={0}
              title={copy.canvasDragHint || "Drag to move"}
            >
              <div className={s.previewField} />
              <div className={s.previewField} />
              <button type="button" className={s.previewBtn} style={{ background: accent }}>
                {copy.previewButton}
              </button>
            </div>
          ) : (
            <>
              {form.pageLayout === "minimal" ? (
                <div className={s.previewMinimalBrand}>
                  {logoUrl ? (
                    <img src={logoUrl} alt="" />
                  ) : (
                    <span className={s.previewMinimalIcon}>V</span>
                  )}
                  <span>{brandName || "Veritas"}</span>
                </div>
              ) : null}
              <div className={s.previewCard}>
                <div className={s.previewField} />
                <div className={s.previewField} />
                <button type="button" className={s.previewBtn} style={{ background: accent }}>
                  {copy.previewButton}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function AdminLoginBranding({ isCommunity = false }) {
  const copy = useAdminPageCopy("loginBranding");
  const common = useCommonCopy();
  const [activeSide, setActiveSide] = useState("agent");
  const [activeSection, setActiveSection] = useState("template");
  const [forms, setForms] = useState({
    agent: { ...EMPTY_SIDE },
    client: { ...EMPTY_SIDE },
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(null);
  const FALLBACK_OPTIONS = {
    align: { left: "Left", center: "Center" },
    valign: { top: "Top · footer bottom", center: "Middle", bottom: "Bottom" },
    fontFamily: {
      default: "System",
      geometric: "Geometric",
      humanist: "Humanist / serif",
      slab: "Slab",
      mono: "Monospace",
    },
    size: { sm: "Small", md: "Medium", lg: "Large", xl: "Extra large" },
    weight: { 400: "Regular", 500: "Medium", 600: "Semibold", 700: "Bold", 800: "Extra bold" },
    tracking: { tight: "Tight", normal: "Normal", wide: "Wide" },
    lineHeight: { tight: "Tight", normal: "Normal", relaxed: "Relaxed" },
    htmlPosition: {
      before_headline: "Before headline",
      after_sub: "After subtitle",
      after_features: "With highlights (bottom)",
      bottom: "Bottom of panel",
    },
    layoutMode: { flow: "Flow (auto)", canvas: "Canvas (pixel)" },
    canvasElements: {
      brand: "Logo / brand",
      headline: "Headline",
      sub: "Subtitle",
      features: "Highlights",
      html: "HTML block",
      formCard: "Login form",
    },
  };
  const opt = { ...FALLBACK_OPTIONS, ...(copy.options || {}) };
  const simple = copy.simple || {};
  const sideTabs = useMemo(
    () =>
      LOGIN_SIDES.map((side) => ({
        key: side,
        label: simple.tabs?.[side] || copy.tabs[side],
        icon: side === "agent" ? "mdi:account-tie-outline" : "mdi:domain",
        proOnly: isCommunity,
      })),
    [copy.tabs, simple.tabs, isCommunity],
  );
  const sectionTabs = useMemo(
    () => SECTION_TABS.map((tab) => ({ ...tab, label: simple.sections?.[tab.key] || tab.key })),
    [simple.sections],
  );
  const resolvedSection = SECTION_TABS.some((tab) => tab.key === activeSection)
    ? activeSection
    : "template";
  const load = useCallback(async () => {
    if (isCommunity) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await fetchLoginBrandingAdmin();
      const settings = data.settings || {};
      setForms({
        agent: flatToSideForm(settings, "agent"),
        client: flatToSideForm(settings, "client"),
      });
    } catch (err) {
      toast.error(err.message || copy.loadError);
    } finally {
      setLoading(false);
    }
  }, [copy.loadError, isCommunity]);
  useEffect(() => {
    load();
  }, [load]);
  const form = forms[activeSide];
  const defaults = DEFAULT_SIDE_COLORS[activeSide];
  const setField = (key, value) => {
    setForms((prev) => ({
      ...prev,
      [activeSide]: {
        ...prev[activeSide],
        [key]: value,
      },
    }));
  };
  const setCanvasPos = (key, pos) => {
    setForms((prev) => {
      const current = normalizeCanvasPositions(prev[activeSide].canvasPositions);
      return {
        ...prev,
        [activeSide]: {
          ...prev[activeSide],
          canvasPositions: {
            ...current,
            [key]: { x: pos.x, y: pos.y },
          },
        },
      };
    });
  };
  const setCanvasAxis = (key, axis, raw) => {
    const n = Number(raw);
    if (!Number.isFinite(n)) return;
    const clamped = Math.min(95, Math.max(0, Math.round(n * 10) / 10));
    setCanvasPos(key, {
      ...(normalizeCanvasPositions(form.canvasPositions)[key] || DEFAULT_CANVAS_POSITIONS[key]),
      [axis]: clamped,
    });
  };
  const save = async () => {
    setSaving(true);
    try {
      const payload = {
        ...sideFormToFlat("agent", forms.agent),
        ...sideFormToFlat("client", forms.client),
      };
      const { settings } = await updateLoginBranding(payload);
      setForms({
        agent: flatToSideForm(settings, "agent"),
        client: flatToSideForm(settings, "client"),
      });
      toast.success(copy.saveSuccess);
    } catch (err) {
      toast.error(err.message || copy.saveError);
    } finally {
      setSaving(false);
    }
  };
  const handleUpload = async (kind, file) => {
    if (file.size > LOGIN_BRANDING_MAX_UPLOAD_BYTES) {
      toast.error(copy.uploadTooLarge);
      return;
    }
    const allowed =
      /image\/(png|jpe?g|webp)/i.test(file.type) || /\.(png|jpe?g|webp)$/i.test(file.name || "");
    if (file.type && !allowed && file.type !== "application/octet-stream") {
      toast.error(copy.uploadBadFormat);
      return;
    }
    setUploading(kind);
    try {
      const { path, key } = await uploadLoginBrandingAsset(activeSide, kind, file);
      const field = key.includes("right_bg_image")
        ? "rightBgImagePath"
        : key.includes("bg_image")
          ? "bgImagePath"
          : "logoPath";
      setField(field, path);
      toast.success(copy.uploadSuccess);
    } catch (err) {
      toast.error(err.message || copy.uploadError);
    } finally {
      setUploading(null);
    }
  };
  const handleDeleteAsset = async (kind) => {
    setUploading(kind);
    try {
      await deleteLoginBrandingAsset(activeSide, kind);
      const field =
        kind === "right-background"
          ? "rightBgImagePath"
          : kind === "background"
            ? "bgImagePath"
            : "logoPath";
      setField(field, "");
      toast.success(copy.deleteSuccess);
    } catch (err) {
      toast.error(err.message || copy.deleteError);
    } finally {
      setUploading(null);
    }
  };
  if (isCommunity) {
    return (
      <Page>
        <div className={gs.shell} data-page-fill>
          <div className={gs.shellBody}>
            <div className={gs.shellPane}>
              <SettingsSection
                title={copy.title}
                description={copy.communityLocked}
                icon="mdi:palette-outline"
              >
                <p className={adminUi.adminMutedText}>{copy.communityHint}</p>
              </SettingsSection>
            </div>
          </div>
        </div>
      </Page>
    );
  }

  const pageUrl = `${window.location.origin}${SIDE_PATHS[activeSide]}`;
  const copyPageUrl = async () => {
    try {
      await navigator.clipboard.writeText(pageUrl);
      toast.success(simple.linkCopied || "OK");
    } catch {
      toast.error(pageUrl);
    }
  };
  const thumbColors = {
    start: form.bgColorStart || defaults.bgColorStart,
    end: form.bgColorEnd || defaults.bgColorEnd,
    accent: form.accentColor || defaults.accentColor,
    right: form.rightBgColor || defaults.rightBgColor,
  };
  const pickTemplate = (layout) => {
    setForms((prev) => ({
      ...prev,
      [activeSide]: { ...prev[activeSide], pageLayout: layout, layoutMode: "flow" },
    }));
  };
  const showRightPanelFields = LAYOUTS_WITH_RIGHT_PANEL.has(form.pageLayout);

  return (
    <Page>
      <div className={gs.shell} data-page-fill>
        <AnimatedTabs
          items={sideTabs}
          active={activeSide}
          onChange={setActiveSide}
          ariaLabel={sideTabs.map((tab) => tab.label).join(" / ")}
          disabled={loading}
        />
        {!loading ? (
          <div className={s.sideBar}>
            <div className={s.sideBarUrl}>
              <span className={s.sideBarLabel}>{simple.pageUrl}</span>
              <code className={s.sideBarCode}>{pageUrl}</code>
              <Btn variant="ghost" icon="mdi:content-copy" onClick={copyPageUrl}>
                {simple.copyLink}
              </Btn>
              <Btn
                variant="ghost"
                icon="mdi:open-in-new"
                onClick={() => window.open(pageUrl, "_blank", "noopener")}
              >
                {simple.openPage}
              </Btn>
              <span className={s.sideBarHint}>
                {activeSide === "client" ? simple.clientUrlHint : simple.agentUrlHint}
              </span>
            </div>
            <div className={s.sideBarSwitch}>
              <Switch
                checked={form.enabled}
                onChange={(checked) => setField("enabled", checked)}
                label={copy.enabledLabel}
              />
              {!form.enabled ? (
                <span className={s.sideBarHint}>{simple.enabledHintShort}</span>
              ) : null}
            </div>
          </div>
        ) : null}
        <AnimatedTabs
          items={sectionTabs}
          active={resolvedSection}
          onChange={setActiveSection}
          ariaLabel={sectionTabs.map((tab) => tab.label).join(" / ")}
          disabled={loading}
        />

        <div className={`${gs.shellBody}${loading ? "" : ` ${gs.shellBodyFlush}`}`}>
          {loading ? (
            <div className={gs.shellPane} key="pane-loading">
              <AdminGeneralSettingsLoading message={copy.loading} />
            </div>
          ) : (
            <div className={`${gs.shellPane} ${gs.shellPaneStatic}`} key="pane-editor">
              <div className={s.workspace}>
                <div
                  className={`${s.editor} ${gs.paneFadeIn}${form.enabled ? "" : ` ${s.editorDisabled}`}`}
                  key={`editor-${activeSide}-${resolvedSection}`}
                >
                  {resolvedSection === "template" ? (
                    <SettingsSection
                      title={simple.templateTitle}
                      description={simple.templateDescription}
                      icon="mdi:view-dashboard-outline"
                    >
                      {form.layoutMode === "canvas" ? (
                        <p className={s.canvasNotice}>{simple.canvasActive}</p>
                      ) : null}
                      <div
                        className={s.templateGrid}
                        role="radiogroup"
                        aria-label={simple.templateTitle}
                      >
                        {LOGIN_TYPO_OPTIONS.pageLayout.map((layout) => {
                          const [name, desc] = simple.templates?.[layout] || [layout, ""];
                          const selected =
                            form.layoutMode !== "canvas" && form.pageLayout === layout;
                          return (
                            <button
                              key={layout}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              className={`${s.templateCard}${selected ? ` ${s.templateCardActive}` : ""}`}
                              onClick={() => pickTemplate(layout)}
                            >
                              <TemplateThumb layout={layout} colors={thumbColors} />
                              <span className={s.templateName}>
                                {name}
                                {selected ? <Icon icon="mdi:check-circle" aria-hidden /> : null}
                              </span>
                              <span className={s.templateDesc}>{desc}</span>
                            </button>
                          );
                        })}
                      </div>
                    </SettingsSection>
                  ) : null}

                  {resolvedSection === "identity" ? (
                    <>
                      <SettingsSection
                        title={simple.identityTitle}
                        description={simple.identityDescription}
                        icon="mdi:palette-outline"
                      >
                        <FormGrid cols={1}>
                          <Field label={copy.brandNameLabel} hint={copy.blankFieldHint}>
                            <Input
                              value={form.brandName}
                              onChange={(e) => setField("brandName", e.target.value)}
                              placeholder="Veritas"
                            />
                          </Field>
                          <AssetUploadField
                            label={copy.logoLabel}
                            hint={copy.logoHint}
                            path={form.logoPath}
                            uploading={uploading === "logo"}
                            chooseLabel={copy.chooseFile}
                            removeLabel={copy.removeFile}
                            previewBackground={
                              form.logoPath && form.logoTransparent
                                ? form.logoBgColor || defaults.logoBgColor
                                : undefined
                            }
                            onUpload={(file) => handleUpload("logo", file)}
                            onDelete={() => handleDeleteAsset("logo")}
                          />
                          {form.logoPath ? (
                            <div className={s.switchRow}>
                              <Switch
                                checked={form.logoTransparent}
                                onChange={(checked) => setField("logoTransparent", checked)}
                                label={copy.logoTransparentSwitch}
                              />
                            </div>
                          ) : null}
                          {form.logoPath && form.logoTransparent ? (
                            <ColorField
                              label={copy.logoBgLabel}
                              hint={copy.logoBgHint}
                              value={form.logoBgColor}
                              fallback={defaults.logoBgColor}
                              onChange={(value) => setField("logoBgColor", value)}
                            />
                          ) : null}
                          <ColorField
                            label={copy.accentLabel}
                            value={form.accentColor}
                            fallback={defaults.accentColor}
                            onChange={(value) => setField("accentColor", value)}
                          />
                        </FormGrid>
                      </SettingsSection>
                      <SettingsSection
                        title={simple.backgroundTitle}
                        description={simple.backgroundDescription}
                        icon="mdi:image-outline"
                      >
                        <FormGrid cols={2}>
                          <ColorField
                            label={copy.bgStartLabel}
                            value={form.bgColorStart}
                            fallback={defaults.bgColorStart}
                            onChange={(value) => setField("bgColorStart", value)}
                          />
                          <ColorField
                            label={copy.bgEndLabel}
                            value={form.bgColorEnd}
                            fallback={defaults.bgColorEnd}
                            onChange={(value) => setField("bgColorEnd", value)}
                          />
                        </FormGrid>
                        <AssetUploadField
                          label={copy.bgImageLabel}
                          hint={copy.bgImageHint}
                          path={form.bgImagePath}
                          uploading={uploading === "background"}
                          chooseLabel={copy.chooseFile}
                          removeLabel={copy.removeFile}
                          onUpload={(file) => handleUpload("background", file)}
                          onDelete={() => handleDeleteAsset("background")}
                        />
                        {showRightPanelFields ? (
                          <FormGrid cols={1}>
                            <ColorField
                              label={copy.rightBgLabel}
                              value={form.rightBgColor}
                              fallback={defaults.rightBgColor}
                              onChange={(value) => setField("rightBgColor", value)}
                            />
                            <AssetUploadField
                              label={copy.rightBgImageLabel}
                              hint={copy.rightBgImageHint}
                              path={form.rightBgImagePath}
                              uploading={uploading === "right-background"}
                              chooseLabel={copy.chooseFile}
                              removeLabel={copy.removeFile}
                              onUpload={(file) => handleUpload("right-background", file)}
                              onDelete={() => handleDeleteAsset("right-background")}
                            />
                          </FormGrid>
                        ) : null}
                      </SettingsSection>
                    </>
                  ) : null}

                  {resolvedSection === "texts" ? (
                    <SettingsSection
                      title={simple.textsTitle}
                      description={simple.textsDescription}
                      icon="mdi:text-box-outline"
                    >
                      <FormGrid cols={1}>
                        <FormGrid cols={2}>
                          <Field label={copy.headline1Label}>
                            <Input
                              value={form.headlineLine1}
                              onChange={(e) => setField("headlineLine1", e.target.value)}
                              placeholder={copy.previewHeadline1}
                            />
                          </Field>
                          <Field label={copy.headline2Label}>
                            <Input
                              value={form.headlineLine2}
                              onChange={(e) => setField("headlineLine2", e.target.value)}
                              placeholder={copy.previewHeadline2}
                            />
                          </Field>
                        </FormGrid>
                        <Field label={copy.subLabel}>
                          <Textarea
                            value={form.sub}
                            onChange={(e) => setField("sub", e.target.value)}
                            rows={2}
                            placeholder={copy.previewSub}
                          />
                        </Field>
                        <Field label={copy.featuresLabel} hint={copy.featuresHint}>
                          <Textarea
                            value={form.features}
                            onChange={(e) => setField("features", e.target.value)}
                            rows={4}
                            placeholder={copy.featuresPlaceholder}
                          />
                        </Field>
                        <Field label={copy.footerLabel}>
                          <Input
                            value={form.footerText}
                            onChange={(e) => setField("footerText", e.target.value)}
                            placeholder={copy.footerPlaceholder}
                          />
                        </Field>
                      </FormGrid>
                    </SettingsSection>
                  ) : null}

                  {resolvedSection === "advanced" ? (
                    <>
                      <SettingsSection title={simple.typoTitle} icon="mdi:format-font">
                        <FormGrid cols={2}>
                          <SelectField
                            label={copy.fontFamilyLabel}
                            value={form.fontFamily}
                            onChange={(v) => setField("fontFamily", v)}
                            options={LOGIN_TYPO_OPTIONS.fontFamily}
                            optionLabels={opt.fontFamily}
                          />
                          <SelectField
                            label={copy.headlineWeightLabel}
                            value={form.headlineWeight}
                            onChange={(v) => setField("headlineWeight", v)}
                            options={LOGIN_TYPO_OPTIONS.headlineWeight}
                            optionLabels={opt.weight}
                          />
                          <SegmentField
                            label={copy.headlineSizeLabel}
                            value={form.headlineSize}
                            onChange={(v) => setField("headlineSize", v)}
                            options={sizeSegmentOptions(LOGIN_TYPO_OPTIONS.headlineSize, opt.size)}
                          />
                          <SegmentField
                            label={copy.subSizeLabel}
                            value={form.subSize}
                            onChange={(v) => setField("subSize", v)}
                            options={sizeSegmentOptions(LOGIN_TYPO_OPTIONS.subSize, opt.size)}
                          />
                        </FormGrid>
                      </SettingsSection>

                      {form.layoutMode !== "canvas" ? (
                        <SettingsSection title={simple.alignTitle} icon="mdi:format-align-left">
                          <FormGrid cols={3}>
                            <SegmentField
                              label={copy.contentAlignLabel}
                              value={form.contentAlign}
                              onChange={(v) => setField("contentAlign", v)}
                              options={labeledSegmentOptions(
                                LOGIN_TYPO_OPTIONS.contentAlign,
                                opt.align,
                                {
                                  left: "mdi:format-align-left",
                                  center: "mdi:format-align-center",
                                },
                              )}
                            />
                            <SegmentField
                              label={copy.contentValignLabel}
                              value={form.contentValign}
                              onChange={(v) => setField("contentValign", v)}
                              options={LOGIN_TYPO_OPTIONS.contentValign.map((value) => ({
                                value,
                                icon: {
                                  top: "mdi:align-vertical-top",
                                  center: "mdi:align-vertical-center",
                                  bottom: "mdi:align-vertical-bottom",
                                }[value],
                                title: opt.valign?.[value] || value,
                              }))}
                            />
                            <SegmentField
                              label={copy.logoAlignLabel}
                              value={form.logoAlign}
                              onChange={(v) => setField("logoAlign", v)}
                              options={labeledSegmentOptions(
                                LOGIN_TYPO_OPTIONS.logoAlign,
                                opt.align,
                                {
                                  left: "mdi:format-align-left",
                                  center: "mdi:format-align-center",
                                },
                              )}
                            />
                          </FormGrid>
                        </SettingsSection>
                      ) : null}

                      <SettingsSection
                        title={simple.htmlTitle}
                        description={copy.htmlDescription}
                        icon="mdi:code-tags"
                      >
                        <FormGrid cols={1}>
                          {form.layoutMode !== "canvas" ? (
                            <SelectField
                              label={copy.htmlPositionLabel}
                              value={form.htmlPosition}
                              onChange={(v) => setField("htmlPosition", v)}
                              options={LOGIN_TYPO_OPTIONS.htmlPosition}
                              optionLabels={opt.htmlPosition}
                            />
                          ) : null}
                          <Field label={copy.htmlBlockLabel} hint={copy.htmlBlockHint}>
                            <Textarea
                              value={form.htmlBlock}
                              onChange={(e) => setField("htmlBlock", e.target.value)}
                              rows={5}
                              placeholder={copy.htmlBlockPlaceholder}
                              className={s.codeArea}
                            />
                          </Field>
                          <Field label={copy.formHtmlLabel} hint={copy.formHtmlHint}>
                            <Textarea
                              value={form.formHtml}
                              onChange={(e) => setField("formHtml", e.target.value)}
                              rows={4}
                              placeholder={copy.formHtmlPlaceholder}
                              className={s.codeArea}
                            />
                          </Field>
                        </FormGrid>
                      </SettingsSection>

                      <SettingsSection title={simple.canvasTitle} icon="mdi:cursor-move">
                        <div className={s.switchRow}>
                          <Switch
                            checked={form.layoutMode === "canvas"}
                            onChange={(checked) =>
                              setField("layoutMode", checked ? "canvas" : "flow")
                            }
                            label={simple.canvasSwitch}
                          />
                        </div>
                        {form.layoutMode === "canvas" ? (
                          <>
                            <p className={adminUi.adminMutedText}>{copy.canvasHint}</p>
                            <div className={s.canvasGrid}>
                              {LOGIN_CANVAS_ELEMENTS.map((key) => {
                                const pos = normalizeCanvasPositions(form.canvasPositions)[key];
                                return (
                                  <div key={key} className={s.canvasRow}>
                                    <span className={s.canvasRowLabel}>
                                      {opt.canvasElements?.[key] || key}
                                    </span>
                                    <label className={s.canvasAxis}>
                                      <span>X</span>
                                      <Input
                                        type="number"
                                        min={0}
                                        max={95}
                                        step={0.1}
                                        value={pos.x}
                                        onChange={(e) => setCanvasAxis(key, "x", e.target.value)}
                                      />
                                    </label>
                                    <label className={s.canvasAxis}>
                                      <span>Y</span>
                                      <Input
                                        type="number"
                                        min={0}
                                        max={95}
                                        step={0.1}
                                        value={pos.y}
                                        onChange={(e) => setCanvasAxis(key, "y", e.target.value)}
                                      />
                                    </label>
                                  </div>
                                );
                              })}
                            </div>
                            <div className={s.canvasActions}>
                              <Btn
                                variant="secondary"
                                icon="mdi:restore"
                                onClick={() =>
                                  setField("canvasPositions", { ...DEFAULT_CANVAS_POSITIONS })
                                }
                              >
                                {copy.canvasReset}
                              </Btn>
                            </div>
                          </>
                        ) : null}
                      </SettingsSection>
                    </>
                  ) : null}
                </div>

                <aside className={s.previewColumn}>
                  <div className={s.previewPanel}>
                    <header className={s.previewPanelHeader}>
                      <div className={s.previewPanelTitleBlock}>
                        <span className={s.previewPanelIcon} aria-hidden>
                          <Icon icon="mdi:monitor-screenshot" />
                        </span>
                        <div>
                          <h3 className={s.previewPanelTitle}>{copy.previewTitle}</h3>
                          <p className={s.previewPanelDesc}>
                            {form.layoutMode === "canvas"
                              ? copy.canvasDragHint || copy.previewDescription
                              : copy.previewDescription}
                          </p>
                        </div>
                      </div>
                    </header>
                    <div className={s.previewStage}>
                      <LoginPreview
                        embedded
                        side={activeSide}
                        form={form}
                        copy={copy}
                        onCanvasPosChange={setCanvasPos}
                      />
                    </div>
                  </div>
                </aside>
              </div>

              <div className={gs.footerBar}>
                <Btn icon="mdi:content-save-outline" onClick={save} disabled={saving}>
                  {saving ? common.saving : common.save}
                </Btn>
              </div>
            </div>
          )}
        </div>
      </div>
    </Page>
  );
}
