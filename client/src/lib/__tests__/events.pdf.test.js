import { beforeEach, describe, expect, test, vi } from "vitest";

// Hoisted so vi.mock (which is itself hoisted) can close over these.
const pdf = vi.hoisted(() => ({
  save: vi.fn(),
  text: vi.fn(),
  addPage: vi.fn(),
  splitTextToSize: vi.fn(),
  construct: vi.fn()
}));

vi.mock("jspdf", () => ({
  jsPDF: function jsPDF(/** @type {unknown} */ options) {
    pdf.construct(options);
    return {
      internal: { pageSize: { getWidth: () => 612, getHeight: () => 792 } },
      splitTextToSize: pdf.splitTextToSize,
      text: pdf.text,
      addPage: pdf.addPage,
      save: pdf.save
    };
  }
}));

const { createAppEventHandlers } = await import("../events.js");

// The factory destructures a large dependency bag but only reads it inside the
// individual handlers, so the PDF path needs nothing but `result` and the error
// setter its failure branch calls.
/** @param {string} result */
const buildHandlers = (result) => {
  const setError = vi.fn();
  return {
    ...createAppEventHandlers(
      /** @type {import("../events.js").AppEventDeps} */ (
        /** @type {unknown} */ ({ result, setError })
      )
    ),
    setError
  };
};

describe("downloadPlanPdf", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    pdf.splitTextToSize.mockReturnValue(["line one", "line two"]);
  });

  test("renders the plan text and saves it under the expected filename", async () => {
    const { downloadPlanPdf } = buildHandlers("Monday\nSquats 3x5");
    await downloadPlanPdf();

    expect(pdf.construct).toHaveBeenCalledWith({ unit: "pt", format: "letter" });
    expect(pdf.splitTextToSize).toHaveBeenCalledWith("Monday\nSquats 3x5", 612 - 48 * 2);
    expect(pdf.text.mock.calls.map((call) => call[0])).toEqual(["line one", "line two"]);
    expect(pdf.save).toHaveBeenCalledWith("ai-workout-plan.pdf");
  });

  test("does nothing when there is no plan text", async () => {
    const { downloadPlanPdf } = buildHandlers("");
    await downloadPlanPdf();

    expect(pdf.construct).not.toHaveBeenCalled();
    expect(pdf.save).not.toHaveBeenCalled();
  });

  // Loading jspdf on demand can fail in ways the static import could not, so the
  // handler must not leave an unhandled rejection behind.
  test("reports a failure instead of rejecting", async () => {
    pdf.splitTextToSize.mockImplementation(() => {
      throw new Error("chunk load failed");
    });
    const { downloadPlanPdf, setError } = buildHandlers("Monday\nSquats 3x5");

    await expect(downloadPlanPdf()).resolves.toBeUndefined();
    expect(setError).toHaveBeenCalledWith("chunk load failed");
    expect(pdf.save).not.toHaveBeenCalled();
  });

  test("renders the current plan and saves it", async () => {
    const { downloadPlanPdf } = buildHandlers("Monday - Push\nBench press");
    await downloadPlanPdf();

    expect(pdf.construct).toHaveBeenCalledTimes(1);
    expect(pdf.text).toHaveBeenCalledTimes(2);
    expect(pdf.save).toHaveBeenCalledWith("ai-workout-plan.pdf");
  });

  test("does nothing when there is no plan to export", async () => {
    const { downloadPlanPdf, setError } = buildHandlers("");
    await downloadPlanPdf();

    expect(pdf.construct).not.toHaveBeenCalled();
    expect(setError).not.toHaveBeenCalled();
  });

  // Enough lines to run past the bottom of a page.
  test("starts a new page when the text runs off the bottom", async () => {
    pdf.splitTextToSize.mockReturnValue(Array.from({ length: 60 }, (_, i) => `Line ${i}`));
    const { downloadPlanPdf } = buildHandlers("Monday");
    await downloadPlanPdf();

    expect(pdf.addPage).toHaveBeenCalled();
  });

  // The reason the handler catches at all: loading jspdf on demand can fail on
  // a flaky network or against a stale deploy, and an unhandled rejection would
  // leave the button looking like it did nothing.
  test("reports a failed load instead of rejecting", async () => {
    pdf.construct.mockImplementationOnce(() => {
      throw new Error("chunk load failed");
    });
    const { downloadPlanPdf, setError } = buildHandlers("Monday");

    await expect(downloadPlanPdf()).resolves.toBeUndefined();
    expect(setError).toHaveBeenCalledWith("chunk load failed");
  });

  test("falls back to a readable message when the failure has none", async () => {
    pdf.construct.mockImplementationOnce(() => {
      throw new Error("");
    });
    const { downloadPlanPdf, setError } = buildHandlers("Monday");
    await downloadPlanPdf();

    expect(setError).toHaveBeenCalledWith("Could not prepare the PDF. Please try again.");
  });
});
