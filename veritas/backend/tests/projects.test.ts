import { describe, expect, it } from "vitest";
import {
  computeDurationHours,
  computeStepsProgress,
  getDefaultProjectSteps,
  isStepOverdue,
  normalizeAssignedUserIds,
  normalizeEmailList,
  normalizeProjectManagement,
  normalizeProjectStatus,
  parseProjectId,
  parseLoggedCommunicationPayload,
  normalizeProjectCategory,
  parseProjectNotePayload,
  parseProjectPayload,
  parseStepOrders,
  parseStepPayload,
  plainTextToHtml,
  projectFolderName,
  sumPlannedHours,
  sumTimeEntriesHours,
} from "../utils/projects/projectHelpers.js";

const UUID_A = "3f1c2b8e-6a0d-4c1e-9f3a-1b2c3d4e5f60";
const UUID_B = "8d7e6f5a-4b3c-4d2e-8f1a-0b9c8d7e6f5a";

describe("projets : progression et temps", () => {
  it("calcule la progression à partir des tâches terminées", () => {
    expect(computeStepsProgress([])).toBe(0);
    expect(computeStepsProgress([{ completed: true }, { completed: false }])).toBe(50);
    expect(
      computeStepsProgress([{ completed: true }, { completed: true }, { completed: false }]),
    ).toBe(67);
    expect(computeStepsProgress([{ completed: true }])).toBe(100);
  });

  it("additionne les heures planifiées et passées", () => {
    expect(sumPlannedHours([{ duration_hours: "1.5" }, { duration_hours: 2 }, {}])).toBe(3.5);
    expect(
      sumTimeEntriesHours({ timeEntries: [{ hours: 1.25 }, { hours: "2" }, { hours: "x" }] }),
    ).toBe(3.25);
    expect(sumTimeEntriesHours(null)).toBe(0);
  });

  it("déduit la durée d'une tâche de ses dates", () => {
    expect(computeDurationHours("2026-12-14T08:00:00Z", "2026-12-14T11:30:00Z")).toBe(3.5);
    expect(computeDurationHours("2026-12-14T11:00:00Z", "2026-12-14T08:00:00Z")).toBeNull();
    expect(computeDurationHours(null, "2026-12-14T08:00:00Z")).toBeNull();
  });

  it("détecte une tâche en retard seulement si elle n'est pas terminée", () => {
    const now = new Date("2026-12-14T12:00:00Z");
    expect(isStepOverdue({ end_at: "2026-12-13T12:00:00Z", completed: false }, now)).toBe(true);
    expect(isStepOverdue({ end_at: "2026-12-13T12:00:00Z", completed: true }, now)).toBe(false);
    expect(isStepOverdue({ end_at: "2026-12-15T12:00:00Z", completed: false }, now)).toBe(false);
    expect(isStepOverdue({ completed: false }, now)).toBe(false);
  });
});

describe("projets : validation", () => {
  it("n'accepte que les statuts connus", () => {
    expect(normalizeProjectStatus("EN_COURS")).toBe("en_cours");
    expect(normalizeProjectStatus("inactive")).toBeNull();
    expect(normalizeProjectStatus("")).toBeNull();
  });

  it("n'accepte que des identifiants de projet entiers positifs", () => {
    expect(parseProjectId("42")).toBe(42);
    expect(parseProjectId("0")).toBeNull();
    expect(parseProjectId("4.2")).toBeNull();
    expect(parseProjectId("1; DROP TABLE x")).toBeNull();
  });

  it("exige un nom et une entreprise à la création", () => {
    const { errors } = parseProjectPayload({ name: "  ", client_id: "abc" });
    expect(errors).toEqual(expect.arrayContaining(["name", "client_id"]));
  });

  it("normalise un projet valide", () => {
    const { values, errors } = parseProjectPayload({
      name: " Migration M365 ",
      client_id: "12",
      status: "en_cours",
      start_date: "2026-12-01",
      end_date: "2026-12-31T00:00:00Z",
      referent_id: UUID_A,
      budget_hours: "12,5",
      visible_to_client: "true",
    });
    expect(errors).toEqual([]);
    expect(values).toMatchObject({
      name: "Migration M365",
      client_id: 12,
      status: "en_cours",
      start_date: "2026-12-01",
      end_date: "2026-12-31",
      referent_id: UUID_A,
      budget_hours: 12.5,
      visible_to_client: true,
    });
  });

  it("refuse une échéance antérieure au début et un statut inconnu", () => {
    const { errors } = parseProjectPayload(
      { start_date: "2026-12-10", end_date: "2026-12-01", status: "done" },
      { partial: true },
    );
    expect(errors).toEqual(expect.arrayContaining(["end_date", "status"]));
  });

  it("en mise à jour partielle, ne renvoie que les champs fournis", () => {
    const { values, errors } = parseProjectPayload({ referent_id: "" }, { partial: true });
    expect(errors).toEqual([]);
    expect(values).toEqual({ referent_id: null });
  });

  it("assainit les données de gestion (temps, checklist)", () => {
    const management = normalizeProjectManagement({
      notes: "ok",
      timeEntries: [
        { id: "a", hours: 2, date: "2026-12-14", note: "x" },
        { id: "b", hours: -1 },
        { hours: 3 },
      ],
      checklist: [
        { id: "c", label: "Commander", done: 1 },
        { id: "d", label: "  " },
      ],
    });
    expect(management.notes).toBe("ok");
    expect(management.timeEntries).toHaveLength(1);
    expect(management.timeEntries[0]).toMatchObject({ id: "a", hours: 2, date: "2026-12-14" });
    expect(management.checklist).toEqual([{ id: "c", label: "Commander", done: true }]);
    expect(normalizeProjectManagement("nope")).toEqual({
      notes: "",
      timeEntries: [],
      checklist: [],
    });
  });
});

describe("projets : tâches du plan d'action", () => {
  it("ne garde que des assignés UUID, sans doublon", () => {
    expect(normalizeAssignedUserIds([UUID_A, UUID_A, "admin", UUID_B])).toEqual([UUID_A, UUID_B]);
    expect(normalizeAssignedUserIds(JSON.stringify([UUID_B]))).toEqual([UUID_B]);
    expect(normalizeAssignedUserIds(null)).toEqual([]);
  });

  it("calcule la durée quand seules les dates sont fournies", () => {
    const { values, errors } = parseStepPayload({
      name: "Recette",
      start_at: "2026-12-14T08:00:00Z",
      end_at: "2026-12-14T10:00:00Z",
      assigned_user_id: UUID_A,
    });
    expect(errors).toEqual([]);
    expect(Number(values.duration_hours)).toBe(2);
    expect(values.assigned_user_ids).toEqual([UUID_A]);
  });

  it("refuse une tâche sans nom ou qui finit avant de commencer", () => {
    expect(parseStepPayload({ name: "" }).errors).toContain("name");
    expect(
      parseStepPayload(
        { start_at: "2026-12-14T10:00:00Z", end_at: "2026-12-14T08:00:00Z" },
        { partial: true },
      ).errors,
    ).toContain("end_at");
  });

  it("valide l'ordre des tâches", () => {
    expect(parseStepOrders([{ id: UUID_A, order_index: 2 }])).toEqual([
      { id: UUID_A, order_index: 2 },
    ]);
    expect(parseStepOrders([{ id: "1 OR 1=1", order_index: 1 }])).toBeNull();
    expect(parseStepOrders([])).toBeNull();
  });

  it("propose un plan d'action par défaut dans la langue demandée", () => {
    expect(getDefaultProjectSteps("en-US").map((s: { name: string }) => s.name)[0]).toBe("Scoping");
    expect(getDefaultProjectSteps("xx")).toHaveLength(5);
    expect(getDefaultProjectSteps("fr")[4]).toEqual({ name: "Clôture", order_index: 5 });
  });
});

describe("projets : communication et coffre", () => {
  it("filtre et dédoublonne les destinataires", () => {
    expect(normalizeEmailList("A@x.fr; b@y.com,a@x.fr  pas-un-mail")).toEqual([
      "a@x.fr",
      "b@y.com",
    ]);
    expect(normalizeEmailList(["<script>@x", "ok@domaine.fr"])).toEqual(["ok@domaine.fr"]);
  });

  it("échappe le HTML du message saisi", () => {
    expect(plainTextToHtml("Bonjour <b>client</b>\nÀ bientôt")).toBe(
      "Bonjour &lt;b&gt;client&lt;/b&gt;<br>À bientôt",
    );
  });

  it("produit un nom de dossier valide pour le coffre", () => {
    expect(projectFolderName("Migration / serveur\\AD", 3)).toBe("Migration - serveur-AD");
    expect(projectFolderName("   ", 7)).toBe("Projet 7");
    expect(projectFolderName("x".repeat(300), 1)).toHaveLength(150);
  });
});

describe("projets : échanges consignés hors Veritas", () => {
  const now = new Date("2026-12-17T10:00:00.000Z");

  it("accepte un appel avec ses détails et nettoie les champs", () => {
    const { values, errors } = parseLoggedCommunicationPayload(
      {
        channel: "phone",
        direction: "incoming",
        subject: "  Appel du DSI  ",
        notes: "Valide le planning",
        participants: "  Claire   Vasseur ",
        occurred_at: "2026-12-16T15:30:00.000Z",
        step_id: UUID_A,
      },
      { now },
    );
    expect(errors).toEqual([]);
    expect(values).toEqual({
      channel: "phone",
      direction: "incoming",
      subject: "Appel du DSI",
      notes: "Valide le planning",
      participants: "Claire Vasseur",
      occurred_at: "2026-12-16T15:30:00.000Z",
      step_id: UUID_A,
    });
  });

  it("date l'échange à maintenant et laisse le sens facultatif", () => {
    const { values, errors } = parseLoggedCommunicationPayload(
      { channel: "meeting", subject: "Point mensuel" },
      { now },
    );
    expect(errors).toEqual([]);
    expect(values.occurred_at).toBe(now.toISOString());
    expect(values.direction).toBeNull();
    expect(values.step_id).toBeNull();
  });

  it("refuse un type inconnu, un objet vide, une date invalide ou trop lointaine", () => {
    expect(
      parseLoggedCommunicationPayload(
        { channel: "fax", direction: "up", subject: " ", occurred_at: "pas une date" },
        { now },
      ).errors,
    ).toEqual(["channel", "direction", "subject", "occurred_at"]);
    expect(
      parseLoggedCommunicationPayload(
        { channel: "phone", subject: "x", occurred_at: "2026-12-20T10:00:00.000Z", step_id: "x" },
        { now },
      ).errors,
    ).toEqual(["occurred_at", "step_id"]);
  });
});

describe("projets : informations du fil", () => {
  it("garde le message nettoyé et la tâche facultative", () => {
    expect(
      parseProjectNotePayload({ message: "  Matériel livré lundi  ", step_id: UUID_A }),
    ).toEqual({
      values: { message: "Matériel livré lundi", step_id: UUID_A },
      errors: [],
    });
    expect(
      parseProjectNotePayload({ message: "Sans tâche", step_id: "" }).values.step_id,
    ).toBeNull();
  });

  it("refuse un message vide ou une tâche invalide, tronque un message trop long", () => {
    expect(parseProjectNotePayload({ message: "   ", step_id: "x" }).errors).toEqual([
      "message",
      "step_id",
    ]);
    expect(parseProjectNotePayload({ message: null }).errors).toEqual(["message"]);
    expect(parseProjectNotePayload({ message: "a".repeat(25000) }).values.message).toHaveLength(
      20000,
    );
  });
});

describe("projets : icône, couleur et catégorie", () => {
  it("accepte une icône mdi, une couleur connue et une catégorie libre", () => {
    expect(
      parseProjectPayload(
        { icon: "mdi:server-network", color: "teal", category: "  Infra   réseau " },
        { partial: true },
      ),
    ).toEqual({
      values: { icon: "mdi:server-network", color: "teal", category: "Infra réseau" },
      errors: [],
    });
  });

  it("vide les champs laissés blancs et refuse les valeurs inconnues", () => {
    expect(
      parseProjectPayload({ icon: "", color: null, category: "   " }, { partial: true }).values,
    ).toEqual({ icon: null, color: null, category: null });
    expect(
      parseProjectPayload({ icon: "<img src=x>", color: "#ff0000" }, { partial: true }).errors,
    ).toEqual(["icon", "color"]);
  });

  it("limite la catégorie à 80 caractères", () => {
    expect(normalizeProjectCategory("x".repeat(120))).toHaveLength(80);
    expect(normalizeProjectCategory(undefined)).toBeNull();
  });
});
