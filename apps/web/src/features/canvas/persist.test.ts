import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_CAMERA } from "./camera";
import { loadCamera, saveCamera } from "./persist";

describe("camera persistence", () => {
  afterEach(() => localStorage.clear());

  it("saves and loads the camera per board", () => {
    saveCamera("b1", { x: 10, y: -5, zoom: 20 });
    expect(loadCamera("b1")).toEqual({ x: 10, y: -5, zoom: 8 });
    expect(loadCamera("b2")).toEqual(DEFAULT_CAMERA);
  });

  it("ignores broken entries", () => {
    localStorage.setItem("mirro.camera.b1", "{");
    expect(loadCamera("b1")).toEqual(DEFAULT_CAMERA);
    localStorage.setItem(
      "mirro.camera.b1",
      JSON.stringify({ x: "1", y: 0, zoom: 1 }),
    );
    expect(loadCamera("b1")).toEqual(DEFAULT_CAMERA);
    localStorage.setItem("mirro.camera.b1", "null");
    expect(loadCamera("b1")).toEqual(DEFAULT_CAMERA);
  });
});
