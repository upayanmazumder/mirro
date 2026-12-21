import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
import { client } from "../api/gen/client.gen";

// Node's fetch needs absolute URLs, so tests call a fixed origin that mocked fetch answers.
client.setConfig({ baseUrl: "http://localhost:3000" });

afterEach(() => {
  cleanup();
});
