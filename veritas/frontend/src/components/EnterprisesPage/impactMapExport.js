import { getNodesBounds, getViewportForBounds } from "@xyflow/react";
import { jsPDF } from "jspdf";

const ANALYSIS_WIDTH = 1600;
const ANALYSIS_HEIGHT = 1000;
const VISUAL_WIDTH = 1320;
const VISUAL_VIEWPORT_HEIGHT = 860;

export function impactFileSlug(clientName) {
  return (
    String(clientName || "client")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^\w.-]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48) || "client"
  );
}

function nodeSize(node) {
  const width = Number(node.measured?.width || node.width || node.style?.width || 180);
  const height = Number(node.measured?.height || node.height || node.style?.height || 56);
  return {
    width: Number.isFinite(width) && width > 0 ? width : 180,
    height: Number.isFinite(height) && height > 0 ? height : 56,
  };
}

function boundsForExport(nodes) {
  const bounds = getNodesBounds(nodes);
  const originX = Number.isFinite(bounds.x) ? bounds.x : 0;
  const originY = Number.isFinite(bounds.y) ? bounds.y : 0;
  let maxX = originX;
  let maxY = originY;
  nodes.forEach((node) => {
    const size = nodeSize(node);
    const x = Number(node.position?.x) || 0;
    const y = Number(node.position?.y) || 0;
    maxX = Math.max(maxX, x + size.width);
    maxY = Math.max(maxY, y + size.height);
  });
  return {
    x: originX,
    y: originY,
    width: Math.max(bounds.width || 0, maxX - originX, 200),
    height: Math.max(bounds.height || 0, maxY - originY, 80),
  };
}

function mountHost(width, background) {
  const host = document.createElement("div");
  host.setAttribute("data-impact-export-host", "true");
  host.style.cssText = [
    "position:fixed",
    "left:0",
    "top:0",
    `width:${width}px`,
    `background:${background}`,
    "opacity:0",
    "pointer-events:none",
    "z-index:-1",
    "overflow:visible",
  ].join(";");
  document.body.appendChild(host);
  return host;
}

async function paintElement(element, { width, height, background }) {
  const { default: html2canvas } = await import("html2canvas");
  await new Promise((resolve) =>
    window.requestAnimationFrame(() => window.requestAnimationFrame(resolve)),
  );
  const captureHeight = height || Math.max(element.scrollHeight, element.offsetHeight, 1);
  return html2canvas(element, {
    scale: 2,
    backgroundColor: background,
    useCORS: true,
    allowTaint: false,
    logging: false,
    width,
    height: captureHeight,
    windowWidth: width,
    windowHeight: captureHeight,
    onclone: (doc) => {
      const host = doc.querySelector("[data-impact-export-host]");
      if (host) host.style.opacity = "1";
    },
  });
}

const EXPORT_SCALE = 2;
const ANALYSIS_BACKGROUND = "#f6f8fb";

// Liens de la carte : html2canvas ne sait pas peindre les tracés SVG de React Flow (ils
// sortaient absents). On relève donc chaque tracé avec son style calculé pour le redessiner
// nous-mêmes sur le canvas.
function collectEdgePaths(viewport) {
  return [...viewport.querySelectorAll(".react-flow__edge")]
    .filter((edge) => getComputedStyle(edge).display !== "none")
    .flatMap((edge) =>
      [...edge.querySelectorAll("path")]
        .filter((path) => !path.classList.contains("react-flow__edge-interaction"))
        .map((path) => {
          const style = getComputedStyle(path);
          const dash = style.strokeDasharray;
          return {
            d: path.getAttribute("d") || "",
            stroke: style.stroke,
            width: parseFloat(style.strokeWidth) || 1.5,
            dash:
              dash && dash !== "none"
                ? dash
                    .split(/[ ,]+/)
                    .map((part) => parseFloat(part))
                    .filter((value) => Number.isFinite(value))
                : [],
            opacity:
              (parseFloat(style.opacity) || 1) * (parseFloat(getComputedStyle(edge).opacity) || 1),
          };
        }),
    )
    .filter((path) => path.d && path.stroke && path.stroke !== "none");
}

function paintGrid(ctx, width, height) {
  ctx.fillStyle = ANALYSIS_BACKGROUND;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "rgba(148, 163, 184, 0.45)";
  const step = 18 * EXPORT_SCALE;
  for (let x = step / 2; x < width; x += step) {
    for (let y = step / 2; y < height; y += step) {
      ctx.beginPath();
      ctx.arc(x, y, 1.1 * EXPORT_SCALE, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

// Préparation de la copie. Repères « inset » (barre HA à gauche, anneau de sélection) : html2canvas les rend en
// cadre épais sur les quatre côtés. Dans la copie, on les remplace par une vraie bordure.
function flattenInsetShadows(root) {
  root.querySelectorAll("*").forEach((element) => {
    const computed = getComputedStyle(element);
    // html2canvas mesure le texte un peu plus large que le navigateur : les libellés
    // tronqués par ellipse perdaient leurs dernières lettres.
    if (computed.textOverflow === "ellipsis") {
      element.style.textOverflow = "clip";
      element.style.overflow = "visible";
    }
    const shadow = computed.boxShadow;
    if (!shadow || shadow === "none") return;
    const ha = element.style.getPropertyValue("--ha");
    element.style.boxShadow = "none";
    if (ha && shadow.includes("inset")) element.style.borderLeft = `3px solid ${ha}`;
  });
}

export async function captureAnalysisCanvas(wrapper, nodes) {
  const viewport = wrapper?.querySelector(".react-flow__viewport");
  const visible = (nodes || []).filter((node) => !node.hidden);
  if (!viewport || !visible.length) throw new Error("empty");
  const fitted = getViewportForBounds(
    boundsForExport(visible),
    ANALYSIS_WIDTH,
    ANALYSIS_HEIGHT,
    0.05,
    1.35,
    0.14,
  );
  const edgePaths = collectEdgePaths(viewport);
  const host = mountHost(ANALYSIS_WIDTH, "transparent");
  host.style.height = `${ANALYSIS_HEIGHT}px`;
  const clone = viewport.cloneNode(true);
  clone
    .querySelectorAll(
      ".react-flow__edges, .react-flow__edgelabel-renderer, .react-flow__connectionline, .react-flow__resize-control, .react-flow__node-resizer, .react-flow__attribution, .react-flow__minimap, .react-flow__handle",
    )
    .forEach((element) => element.remove());
  clone.style.transform = `translate(${fitted.x}px, ${fitted.y}px) scale(${fitted.zoom})`;
  clone.style.transformOrigin = "0 0";
  clone.style.width = `${ANALYSIS_WIDTH}px`;
  clone.style.height = `${ANALYSIS_HEIGHT}px`;
  host.appendChild(clone);
  let nodesCanvas;
  try {
    flattenInsetShadows(clone);
    nodesCanvas = await paintElement(host, {
      width: ANALYSIS_WIDTH,
      height: ANALYSIS_HEIGHT,
      background: null,
    });
  } finally {
    host.remove();
  }
  const output = document.createElement("canvas");
  output.width = ANALYSIS_WIDTH * EXPORT_SCALE;
  output.height = ANALYSIS_HEIGHT * EXPORT_SCALE;
  const ctx = output.getContext("2d");
  paintGrid(ctx, output.width, output.height);
  ctx.save();
  ctx.setTransform(
    EXPORT_SCALE * fitted.zoom,
    0,
    0,
    EXPORT_SCALE * fitted.zoom,
    EXPORT_SCALE * fitted.x,
    EXPORT_SCALE * fitted.y,
  );
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  edgePaths.forEach((path) => {
    try {
      ctx.globalAlpha = path.opacity;
      ctx.strokeStyle = path.stroke;
      ctx.lineWidth = path.width;
      ctx.setLineDash(path.dash);
      ctx.stroke(new Path2D(path.d));
    } catch {
      /* tracé illisible : on l'ignore plutôt que de faire échouer l'export */
    }
  });
  ctx.restore();
  ctx.drawImage(nodesCanvas, 0, 0, output.width, output.height);
  return output;
}

export async function captureVisualStage(stage) {
  const world = stage?.querySelector("[data-impact-export='world']");
  if (!stage || !world) throw new Error("empty");
  const host = mountHost(VISUAL_WIDTH, "#0c1424");
  const clone = stage.cloneNode(true);
  clone.querySelectorAll("[data-impact-no-export]").forEach((node) => node.remove());
  clone.style.width = `${VISUAL_WIDTH}px`;
  clone.style.maxWidth = `${VISUAL_WIDTH}px`;
  clone.style.height = "auto";
  clone.style.minHeight = "0";
  clone.style.margin = "0";
  clone.style.flex = "none";
  clone.style.overflow = "visible";
  clone.style.position = "relative";
  const viewport = clone.querySelector("[data-impact-export='viewport']");
  const clonedWorld = clone.querySelector("[data-impact-export='world']");
  const legend = clone.querySelector("[data-impact-export='legend']");
  if (viewport) {
    viewport.style.position = "relative";
    viewport.style.flex = "none";
    viewport.style.height = `${VISUAL_VIEWPORT_HEIGHT}px`;
    viewport.style.minHeight = `${VISUAL_VIEWPORT_HEIGHT}px`;
    viewport.style.overflow = "visible";
    viewport.style.cursor = "default";
  }
  if (clonedWorld) {
    clonedWorld.style.transform = "none";
    clonedWorld.style.position = "relative";
    clonedWorld.style.left = "110px";
    clonedWorld.style.top = "48px";
  }
  if (legend) {
    legend.style.position = "relative";
    legend.style.left = "18px";
    legend.style.bottom = "auto";
    legend.style.margin = "8px 0 18px";
    legend.style.maxWidth = `${VISUAL_WIDTH - 36}px`;
  }
  clone.querySelectorAll("button").forEach((button) => {
    const block = document.createElement("div");
    block.className = button.className;
    block.style.cssText = button.style.cssText;
    block.innerHTML = button.innerHTML;
    button.replaceWith(block);
  });
  host.appendChild(clone);
  try {
    const height = Math.max(host.scrollHeight, host.offsetHeight, VISUAL_VIEWPORT_HEIGHT);
    return await paintElement(host, { width: VISUAL_WIDTH, height, background: "#0c1424" });
  } finally {
    host.remove();
  }
}

function saveLink(href, fileName) {
  const link = document.createElement("a");
  link.download = fileName;
  link.href = href;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

// URL d'objet plutôt qu'une data URL : les navigateurs de tablette ignorent souvent le
// téléchargement d'une très longue data URL.
function saveBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  saveLink(url, fileName);
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function downloadCanvasPng(canvas, fileName) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("png"));
        return;
      }
      saveBlob(blob, fileName);
      resolve();
    }, "image/png");
  });
}

export function downloadCanvasPdf(canvas, { fileName, title, subtitle }) {
  const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4", compress: true });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const margin = 8;
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(12);
  pdf.setTextColor(15, 23, 42);
  const titleLines = pdf.splitTextToSize(String(title || ""), pageW - margin * 2);
  pdf.text(titleLines, margin, 10);
  let cursor = 10 + titleLines.length * 5;
  if (subtitle) {
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9);
    pdf.setTextColor(71, 85, 105);
    const subtitleLines = pdf.splitTextToSize(String(subtitle), pageW - margin * 2);
    pdf.text(subtitleLines, margin, cursor);
    cursor += subtitleLines.length * 4.2;
  }
  const top = cursor + 3;
  const maxW = pageW - margin * 2;
  const maxH = pageH - top - margin;
  const ratio = canvas.width / Math.max(canvas.height, 1);
  let width = maxW;
  let height = width / ratio;
  if (height > maxH) {
    height = maxH;
    width = height * ratio;
  }
  const x = margin + (maxW - width) / 2;
  pdf.addImage(canvas.toDataURL("image/png"), "PNG", x, top, width, height, undefined, "FAST");
  saveBlob(pdf.output("blob"), fileName);
}
