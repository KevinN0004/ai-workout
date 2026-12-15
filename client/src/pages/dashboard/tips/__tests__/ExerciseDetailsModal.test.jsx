import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import ExerciseDetailsModal from "../ExerciseDetailsModal";
import { markUnanswered } from "../../../../lib/connection";

// The detail sheet behind every exercise card in Tips. Almost all of it is
// fallback text for fields the wger catalogue leaves out -- category, muscles,
// equipment and description are each optional upstream -- plus the save button,
// which has three states and must not fire twice.
//
// The exercise holds only the fields the sheet reads, and each test's variant
// of it, a field taken away or replaced, is cast to the prop where it is given.
/** @typedef {Parameters<typeof ExerciseDetailsModal>[0]} ModalProps */

const exercise = {
  id: 7,
  name: "Barbell Squat",
  description: "Sit back between the heels.",
  category: { name: "Legs" },
  muscles: [{ name: "Quadriceps" }, { name: "Glutes" }],
  equipment: [{ name: "Barbell" }],
  videos: [{ id: "v1", url: "https://example.test/a.mp4" }],
  recommendation: { reasons: ["Matches your strength focus."] }
};

/** @param {Partial<ModalProps>} [props] */
const renderModal = (props = {}) => {
  const handlers = { onClose: vi.fn(), onSave: vi.fn() };
  const utils = render(
    <ExerciseDetailsModal
      selectedExercise={
        /** @type {ModalProps["selectedExercise"]} */ (/** @type {unknown} */ (exercise))
      }
      isSaved={false}
      isSaving={false}
      {...handlers}
      {...props}
    />
  );
  return { ...utils, ...handlers };
};

describe("ExerciseDetailsModal", () => {
  test("renders nothing without an exercise", () => {
    const { container } = renderModal({ selectedExercise: null });

    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("names the exercise in the heading and the image alt text", () => {
    renderModal();

    expect(screen.getByRole("heading", { name: "Barbell Squat" })).toBeTruthy();
    expect(screen.getByAltText("Barbell Squat")).toBeTruthy();
  });

  // wger leaves any of these out depending on the entry, and a missing one must
  // read as unknown rather than as a blank row with a dangling label.
  describe("fallbacks for fields the catalogue omits", () => {
    test("an absent category reads as Unknown", () => {
      renderModal({
        selectedExercise: /** @type {ModalProps["selectedExercise"]} */ (
          /** @type {unknown} */ ({ ...exercise, category: undefined })
        )
      });

      expect(screen.getByText(/Unknown/)).toBeTruthy();
    });

    test.each([
      ["absent", undefined],
      ["an empty list", []],
      ["entries with no name", [{ name: "" }]]
    ])("muscles that are %s read as Not specified", (_label, muscles) => {
      renderModal({
        selectedExercise: /** @type {ModalProps["selectedExercise"]} */ (
          /** @type {unknown} */ ({ ...exercise, muscles })
        )
      });

      expect(screen.getAllByText(/Not specified/).length).toBeGreaterThan(0);
    });

    test("equipment that is absent reads as Not specified", () => {
      renderModal({
        selectedExercise: /** @type {ModalProps["selectedExercise"]} */ (
          /** @type {unknown} */ ({ ...exercise, equipment: undefined })
        )
      });

      expect(screen.getAllByText(/Not specified/).length).toBeGreaterThan(0);
    });

    test("an absent description says so rather than leaving a gap", () => {
      renderModal({
        selectedExercise: /** @type {ModalProps["selectedExercise"]} */ (
          /** @type {unknown} */ ({ ...exercise, description: "" })
        )
      });

      expect(screen.getByText("No description provided for this exercise.")).toBeTruthy();
    });
  });

  test("lists at most four muscles", () => {
    renderModal({
      selectedExercise: /** @type {ModalProps["selectedExercise"]} */ (
        /** @type {unknown} */ ({
          ...exercise,
          muscles: [{ name: "A" }, { name: "B" }, { name: "C" }, { name: "D" }, { name: "E" }]
        })
      )
    });

    expect(screen.getByText(/A, B, C, D$/)).toBeTruthy();
  });

  describe("the save button", () => {
    test.each([
      ["offers to save when neither saved nor saving", {}, "Save to my plan", false],
      ["reads as saving while in flight", { isSaving: true }, "Saving...", true],
      ["reads as saved once stored", { isSaved: true }, "Saved to plan", true]
    ])("%s", (_label, props, label, disabled) => {
      renderModal(props);

      const button = /** @type {HTMLButtonElement} */ (screen.getByRole("button", { name: label }));
      expect(button.disabled).toBe(disabled);
    });

    test("saving reports the exercise and its recommendation", () => {
      const { onSave } = renderModal();

      fireEvent.click(screen.getByRole("button", { name: "Save to my plan" }));

      expect(onSave).toHaveBeenCalledWith(exercise, exercise.recommendation);
    });
  });

  describe("the recommendation", () => {
    test("shows the reasons when there are any", () => {
      renderModal();

      expect(screen.getByRole("heading", { name: "Why this was recommended" })).toBeTruthy();
      expect(screen.getByText("Matches your strength focus.")).toBeTruthy();
    });

    test.each([
      ["there is no recommendation", undefined],
      ["it carries no reasons", { reasons: [] }]
    ])("is omitted entirely when %s", (_label, recommendation) => {
      renderModal({
        selectedExercise: /** @type {ModalProps["selectedExercise"]} */ (
          /** @type {unknown} */ ({ ...exercise, recommendation })
        )
      });

      expect(screen.queryByRole("heading", { name: "Why this was recommended" })).toBeNull();
    });
  });

  describe("video links", () => {
    test("links to a reference video when the entry has one", () => {
      renderModal();

      const link = screen.getByRole("link", { name: "Watch reference video" });
      expect(link.getAttribute("href")).toContain("a.mp4");
      // Opening an upstream video must not navigate the dashboard away.
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toBe("noreferrer");
    });

    test("shows at most two, however many the entry carries", () => {
      renderModal({
        selectedExercise: /** @type {ModalProps["selectedExercise"]} */ (
          /** @type {unknown} */ ({
            ...exercise,
            videos: [
              { id: "v1", url: "https://example.test/a.mp4" },
              { id: "v2", url: "https://example.test/b.mp4" },
              { id: "v3", url: "https://example.test/c.mp4" }
            ]
          })
        )
      });

      expect(screen.getAllByRole("link", { name: "Watch reference video" })).toHaveLength(2);
    });

    // wger's URLs are not checked on the server, since a root-relative one is
    // made absolute here; so each is checked once it has been made absolute.
    test("skips a video that is not http or https and still shows two", () => {
      renderModal({
        selectedExercise: /** @type {ModalProps["selectedExercise"]} */ (
          /** @type {unknown} */ ({
            ...exercise,
            videos: [
              { id: "v1", url: "javascript:alert(1)" },
              { id: "v2", url: "https://example.test/b.mp4" },
              { id: "v3", url: "/media/c.mp4" }
            ]
          })
        )
      });

      const links = screen.getAllByRole("link", { name: "Watch reference video" });
      expect(links.map((link) => link.getAttribute("href"))).toEqual([
        "https://example.test/b.mp4",
        "https://wger.de/media/c.mp4"
      ]);
    });

    test("says there are none when no video is safe", () => {
      renderModal({
        selectedExercise: /** @type {ModalProps["selectedExercise"]} */ (
          /** @type {unknown} */ ({
            ...exercise,
            videos: [{ id: "v1", url: "javascript:alert(1)" }]
          })
        )
      });

      expect(screen.queryByRole("link", { name: "Watch reference video" })).toBeNull();
      expect(screen.getByText("No video links available for this exercise.")).toBeInTheDocument();
    });

    test.each([
      ["absent", undefined],
      ["an empty list", []]
    ])("are omitted when %s", (_label, videos) => {
      renderModal({
        selectedExercise: /** @type {ModalProps["selectedExercise"]} */ (
          /** @type {unknown} */ ({ ...exercise, videos })
        )
      });

      expect(screen.queryByRole("link", { name: "Watch reference video" })).toBeNull();
    });
  });

  describe("dismissal", () => {
    test("the close button reports it", () => {
      const { onClose } = renderModal();

      fireEvent.click(screen.getByRole("button", { name: "Close" }));

      expect(onClose).toHaveBeenCalled();
    });

    test("clicking the backdrop reports it", () => {
      const { onClose } = renderModal();

      fireEvent.click(screen.getByRole("dialog"));

      expect(onClose).toHaveBeenCalled();
    });

    // The click handler sits on the backdrop, so without stopPropagation every
    // click inside the sheet would close it.
    test("clicking inside the sheet does not", () => {
      const { onClose } = renderModal();

      const dialog = screen.getByRole("dialog");
      fireEvent.click(within(dialog).getByRole("heading", { name: "Barbell Squat" }));

      expect(onClose).not.toHaveBeenCalled();
    });
  });
});

// A saved exercise cannot be kept for later, so Save waits for a connection
// (docs/specs/2026-11-06-offline-ready-pwa-design.md).
describe("ExerciseDetailsModal offline", () => {
  test("disables Save to my plan and says why", () => {
    markUnanswered();
    renderModal();

    expect(screen.getByRole("button", { name: "Save to my plan" })).toBeDisabled();
    expect(screen.getByText("You're offline")).toBeInTheDocument();
  });
});
