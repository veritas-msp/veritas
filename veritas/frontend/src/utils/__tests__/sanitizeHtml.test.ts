import { describe, expect, it } from "vitest";
import {
  escapeHtml,
  plainTextToHtml,
  sanitizeHtml,
  sanitizeTicketCommentHtml,
} from "../sanitizeHtml";
import { KNOWLEDGE_ARTICLE_HTML_CONFIG } from "../../components/KnowledgeBase/knowledgeEditorNodes";

describe("nettoyage HTML", () => {
  it("échappe les valeurs insérées dans un modèle", () => {
    expect(escapeHtml('<img src=x onerror="alert(1)">')).toBe(
      "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;",
    );
    expect(plainTextToHtml("a < b\nc")).toBe("a &lt; b<br>c");
  });

  it("ne laisse aucun élément d'un message flotter au-dessus de la page", () => {
    const html = sanitizeTicketCommentHtml(
      '<a href="https://evil.example" style="position:fixed;inset:0;z-index:99999;color:red">x</a>',
    );
    expect(html).not.toMatch(/position|z-index/);
    expect(html).toContain("color: red");
  });

  it("isole les cadres tiers de la base de connaissance et retire les autres", () => {
    const html = sanitizeHtml(
      '<iframe src="https://www.youtube.com/embed/abcdefghijk"></iframe><iframe src="http://evil.example/x"></iframe>',
      KNOWLEDGE_ARTICLE_HTML_CONFIG,
    );
    expect(html).toContain('sandbox="allow-scripts');
    expect(html).not.toContain("evil.example");
  });

  it("laisse les fichiers de l'application (PDF) sans bac à sable", () => {
    const html = sanitizeHtml(
      `<iframe src="${window.location.origin}/api/knowledge-articles/1/assets/2"></iframe>`,
      KNOWLEDGE_ARTICLE_HTML_CONFIG,
    );
    expect(html).toContain("<iframe");
    expect(html).not.toContain("sandbox");
  });
});
