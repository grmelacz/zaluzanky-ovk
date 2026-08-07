import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import {
  createCsvExport,
  createXlsxExport,
  exportFilename,
  formatCzechDate,
  neutralizeSpreadsheetCell,
  parseAdminApplicationExport,
  parseAdminApplicationExportFormData,
} from "@/server/admin/exports";

describe("admin export formatting", () => {
  it("accepts only the allowlisted filter shape and defaults exports to active", () => {
    expect(parseAdminApplicationExport({ format: "csv" })).toMatchObject({
      format: "csv", status: "ACTIVE",
    });
    expect(() => parseAdminApplicationExport({ format: "csv", cursor: "secret" })).toThrow("Neplatný filtr exportu.");
    expect(() => parseAdminApplicationExport({ format: "pdf" })).toThrow("Neplatný filtr exportu.");
  });

  it("rejects duplicate and binary form fields instead of silently choosing a value", () => {
    const duplicate = new FormData();
    duplicate.append("format", "csv");
    duplicate.append("format", "xlsx");
    expect(() => parseAdminApplicationExportFormData(duplicate)).toThrow("Neplatný filtr exportu.");

    const binary = new FormData();
    binary.append("format", new Blob(["csv"]));
    expect(() => parseAdminApplicationExportFormData(binary)).toThrow("Neplatný filtr exportu.");
  });

  it.each(["=1+1", "+SUM(A1)", "-1", "@cmd", "\tformula", "\rformula", "\nformula"])(
    "neutralizes dangerous spreadsheet text %s",
    (value) => expect(neutralizeSpreadsheetCell(value)).toBe(`'${value}`),
  );

  it("creates BOM-prefixed semicolon CSV with correct quotes and CR/LF", () => {
    const bytes = createCsvExport({
      columns: ["A", "B"], rows: [["a; b", "say \"hi\"\r\nnext"]],
    });
    expect(bytes.subarray(0, 3)).toEqual(new Uint8Array([0xef, 0xbb, 0xbf]));
    expect(new TextDecoder().decode(bytes)).toBe('"A";"B"\r\n"a; b";"say ""hi""\r\nnext"\r\n');
  });

  it("creates a parseable XLSX with text cells and stable filename/date formatting", async () => {
    const content = await createXlsxExport({ columns: ["Text"], rows: [["'=1+1"]] });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(content.buffer as ArrayBuffer);
    expect(workbook.worksheets[0]?.getCell("A2").value).toBe("'=1+1");
    expect(exportFilename("xlsx", new Date("2026-08-06T12:00:00Z"))).toBe("ovk-aplikace-2026-08-06.xlsx");
    expect(formatCzechDate("2000-01-02")).toContain("2. 1. 2000");
  });
});
