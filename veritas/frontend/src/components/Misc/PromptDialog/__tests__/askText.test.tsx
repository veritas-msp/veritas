import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { askConfirm, askText } from "../askText";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("askText", () => {
  it("renvoie le texte saisi à la validation", async () => {
    let result: Promise<string | null> = Promise.resolve(null);
    act(() => {
      result = askText({ title: "Adresse du lien", defaultValue: "https://" });
    });
    const input = await screen.findByRole("textbox");
    fireEvent.change(input, { target: { value: "https://veritas.test" } });
    fireEvent.click(screen.getByRole("button", { name: "OK" }));
    expect(await result).toBe("https://veritas.test");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("renvoie null avec Échap", async () => {
    let result: Promise<string | null> = Promise.resolve("x");
    act(() => {
      result = askText({ title: "Largeur" });
    });
    await screen.findByRole("dialog");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(await result).toBeNull();
  });
});

describe("askConfirm", () => {
  it("bouton rouge « Supprimer » pour une suppression, true si confirmé", async () => {
    let result: Promise<boolean> = Promise.resolve(false);
    act(() => {
      result = askConfirm("Supprimer ce commentaire ?");
    });
    const confirm = await screen.findByRole("button", { name: /Supprimer|Delete/ });
    fireEvent.click(confirm);
    expect(await result).toBe(true);
  });

  it("« Confirmer » pour une action non destructive, false si annulé", async () => {
    let result: Promise<boolean> = Promise.resolve(true);
    act(() => {
      result = askConfirm("Des modifications ne sont pas enregistrées. Quitter ?");
    });
    await screen.findByRole("button", { name: /Confirmer|Confirm/ });
    fireEvent.click(screen.getByRole("button", { name: /Annuler|Cancel/ }));
    expect(await result).toBe(false);
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });
});
