/*
  Test unitari per src/lib/validazione-media.ts
  Copre: validaChiaveR2.
*/

import { describe, it, expect } from "vitest";
import { validaChiaveR2 } from "@/lib/validazione-media";

describe("validazione-media", () => {
  describe("validaChiaveR2", () => {
    it("chiave valida fotografie/ con categoria 'fotografia' → true", () => {
      expect(
        validaChiaveR2(
          "fotografie/2026/01/abc-def-123.webp",
          "fotografia"
        )
      ).toBe(true);
    });

    it("chiave valida loghi/ con categoria 'logo_gruppo' → true", () => {
      expect(
        validaChiaveR2("loghi/2026/01/uuid.png", "logo_gruppo")
      ).toBe(true);
    });

    it("chiave valida inline/ con categoria 'immagine_inline' → true", () => {
      expect(
        validaChiaveR2(
          "inline/2026/01/uuid.jpg",
          "immagine_inline"
        )
      ).toBe(true);
    });

    it("chiave con estensione .jpeg è ammessa", () => {
      expect(
        validaChiaveR2("fotografie/2026/01/foto.jpeg", "fotografia")
      ).toBe(true);
    });

    it("chiave con estensione .gif è ammessa", () => {
      expect(
        validaChiaveR2("fotografie/2026/01/foto.gif", "fotografia")
      ).toBe(true);
    });

    it("chiave maiuscola con regex case-insensitive è ammessa", () => {
      expect(
        validaChiaveR2("fotografie/2026/01/FOTO.WEBP", "fotografia")
      ).toBe(true);
    });

    it("chiave con prefisso sbagliato → false", () => {
      expect(
        validaChiaveR2("malicious/2026/01/uuid.webp", "fotografia")
      ).toBe(false);
    });

    it("chiave con categoria sbagliata ma prefisso di un'altra categoria → false", () => {
      expect(
        validaChiaveR2("loghi/2026/01/uuid.png", "fotografia")
      ).toBe(false);
    });

    it("chiave con caratteri non ammessi (spazio) → false", () => {
      expect(
        validaChiaveR2("fotografie/2026/01/uuid file.webp", "fotografia")
      ).toBe(false);
    });

    it("chiave con caratteri non ammessi (punto e virgola) → false", () => {
      expect(
        validaChiaveR2("fotografie/2026/01/uuid;cmd.webp", "fotografia")
      ).toBe(false);
    });

    it("chiave troppo lunga (>300 caratteri) → false", () => {
      const chiaveLunga =
        "fotografie/2026/01/" + "a".repeat(290) + ".webp";
      expect(chiaveLunga.length).toBeGreaterThan(300);
      expect(validaChiaveR2(chiaveLunga, "fotografia")).toBe(false);
    });

    it("chiave esattamente 300 caratteri → true", () => {
      // 19 chars prefisso "fotografie/2026/01/" + 276 chars nome + 5 chars ".webp" = 300
      const nome = "a".repeat(276);
      const chiave = "fotografie/2026/01/" + nome + ".webp";
      expect(chiave.length).toBe(300);
      expect(validaChiaveR2(chiave, "fotografia")).toBe(true);
    });

    it("chiave con estensione .svg → false", () => {
      expect(
        validaChiaveR2("loghi/2026/01/logo.svg", "logo_gruppo")
      ).toBe(false);
    });

    it("chiave con estensione .txt → false", () => {
      expect(
        validaChiaveR2("inline/2026/01/file.txt", "immagine_inline")
      ).toBe(false);
    });

    it("chiave con estensione mancante → false", () => {
      expect(
        validaChiaveR2("fotografie/2026/01/uuid", "fotografia")
      ).toBe(false);
    });

    it("chiave con path traversal '../' → false", () => {
      expect(
        validaChiaveR2("../fotografie/2026/01/uuid.webp", "fotografia")
      ).toBe(false);
    });

    it("chiave con path traversal inline → false", () => {
      expect(
        validaChiaveR2("fotografie/2026/../../../etc/passwd.webp", "fotografia")
      ).toBe(false);
    });

    it("chiave con http:// → false", () => {
      expect(
        validaChiaveR2("http://example.com/foto.webp", "fotografia")
      ).toBe(false);
    });

    it("chiave con data: → false", () => {
      expect(
        validaChiaveR2("data:image/png;base64,abc", "fotografia")
      ).toBe(false);
    });

    it("chiave vuota → false", () => {
      expect(validaChiaveR2("", "fotografia")).toBe(false);
    });

    it("chiave con underscore e trattini è ammessa", () => {
      expect(
        validaChiaveR2(
          "fotografie/2026/01/uuid_with-dash.webp",
          "fotografia"
        )
      ).toBe(true);
    });
  });
});
