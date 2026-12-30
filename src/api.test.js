import { afterEach, expect, test, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

test("keeps the existing Render API environment variable working", async () => {
  vi.stubEnv("VITE_API_URL", "");
  vi.stubEnv("REACT_APP_API_URL", "https://old-api.example/");
  const { API_URL, socketURL } = await import("./api.js");
  expect(API_URL).toBe("https://old-api.example");
  expect(socketURL()).toBe("wss://old-api.example/ws?history=paged");
  expect([...new URL(socketURL()).searchParams.keys()]).toEqual(["history"]);
});

test("prefers the new Vite API environment variable when both are set", async () => {
  vi.stubEnv("VITE_API_URL", "https://new-api.example");
  vi.stubEnv("REACT_APP_API_URL", "https://old-api.example");
  const { API_URL } = await import("./api.js");
  expect(API_URL).toBe("https://new-api.example");
});
