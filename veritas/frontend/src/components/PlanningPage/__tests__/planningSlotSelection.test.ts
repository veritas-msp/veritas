import { describe, expect, it } from "vitest";
import {
  applyEventFormFieldChange,
  defaultNewEventSchedule,
  scheduleForDay,
  scheduleFromSlotSelection,
} from "../planningSlotSelection";

const at = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi);

describe("création d'un événement depuis une sélection du planning", () => {
  it("un clic sur une date donne 09:00–12:00 ce jour-là", () => {
    expect(
      scheduleFromSlotSelection({
        start: at(2026, 12, 16),
        end: at(2026, 12, 17),
        action: "click",
      }),
    ).toMatchObject({
      startDate: "2026-12-16",
      startTime: "09:00",
      endDate: "2026-12-16",
      endTime: "12:00",
      allDay: false,
    });
  });

  it("un glisser sur plusieurs jours ouvrés donne un événement sur la journée entière de ces jours", () => {
    // Lundi 14 → vendredi 18 décembre (fin exclusive : samedi 19).
    expect(
      scheduleFromSlotSelection({
        start: at(2026, 12, 14),
        end: at(2026, 12, 19),
        action: "select",
      }),
    ).toMatchObject({
      startDate: "2026-12-14",
      endDate: "2026-12-18",
      allDay: true,
      businessDaysOnly: true,
      durationDays: 5,
    });
  });

  it("un glisser qui enjambe un week-end garde la date de fin choisie", () => {
    // Mercredi 16 → mardi 22 : 5 jours ouvrés, la fin reste le mardi.
    expect(
      scheduleFromSlotSelection({
        start: at(2026, 12, 16),
        end: at(2026, 12, 23),
        action: "select",
      }),
    ).toMatchObject({
      startDate: "2026-12-16",
      endDate: "2026-12-22",
      businessDaysOnly: true,
      durationDays: 5,
    });
  });

  it("un glisser qui finit un week-end compte tous les jours", () => {
    // Jeudi 17 → dimanche 20.
    expect(
      scheduleFromSlotSelection({
        start: at(2026, 12, 17),
        end: at(2026, 12, 21),
        action: "select",
      }),
    ).toMatchObject({
      startDate: "2026-12-17",
      endDate: "2026-12-20",
      allDay: true,
      businessDaysOnly: false,
      durationDays: 4,
    });
  });

  it("une plage horaire glissée est reprise telle quelle", () => {
    expect(
      scheduleFromSlotSelection({
        start: at(2026, 12, 16, 10, 30),
        end: at(2026, 12, 16, 14),
        action: "select",
      }),
    ).toMatchObject({
      startDate: "2026-12-16",
      startTime: "10:30",
      endDate: "2026-12-16",
      endTime: "14:00",
      allDay: false,
    });
  });

  it("un clic sur un créneau horaire donne une heure", () => {
    expect(
      scheduleFromSlotSelection({
        start: at(2026, 12, 16, 15),
        end: at(2026, 12, 16, 15, 30),
        action: "click",
      }),
    ).toMatchObject({ startTime: "15:00", endTime: "16:00", endDate: "2026-12-16" });
    expect(scheduleFromSlotSelection({ start: at(2026, 12, 16, 23, 30) })).toMatchObject({
      startDate: "2026-12-16",
      startTime: "23:30",
      endDate: "2026-12-17",
      endTime: "00:30",
    });
  });

  it("le bouton « Nouvel événement » part de la demi-heure suivante", () => {
    expect(defaultNewEventSchedule(at(2026, 12, 14, 14, 37))).toMatchObject({
      startDate: "2026-12-14",
      startTime: "15:00",
      endTime: "16:00",
    });
    expect(defaultNewEventSchedule(at(2026, 12, 14, 9, 0))).toMatchObject({
      startTime: "09:00",
      endTime: "10:00",
    });
    expect(scheduleForDay(at(2026, 12, 20, 16))).toMatchObject({
      startDate: "2026-12-20",
      startTime: "09:00",
      endTime: "12:00",
    });
  });
});

describe("modification des dates dans le formulaire", () => {
  const form = {
    startDate: "2026-12-16",
    startTime: "10:00",
    endDate: "2026-12-16",
    endTime: "12:00",
    allDay: false,
  };

  it("déplacer le début déplace la fin pour garder la durée", () => {
    expect(applyEventFormFieldChange(form, "startDate", "2026-12-18")).toMatchObject({
      startDate: "2026-12-18",
      endDate: "2026-12-18",
      endTime: "12:00",
    });
    expect(applyEventFormFieldChange(form, "startTime", "11:30")).toMatchObject({
      endDate: "2026-12-16",
      endTime: "13:30",
    });
  });

  it("la fin, les autres champs et la journée entière ne bougent pas le reste", () => {
    expect(applyEventFormFieldChange(form, "endTime", "15:00")).toEqual({
      ...form,
      endTime: "15:00",
    });
    expect(
      applyEventFormFieldChange({ ...form, allDay: true }, "startDate", "2026-12-18"),
    ).toMatchObject({ startDate: "2026-12-18", endDate: "2026-12-16" });
    expect(applyEventFormFieldChange(form, "startTime", "")).toMatchObject({
      startTime: "",
      endTime: "12:00",
    });
  });
});
