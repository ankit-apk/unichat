import { describe, expect, it } from "vitest";
import { resolveSessionConfigRequest } from "./client.js";

describe("ACP session config selection", () => {
  const options = [
    {
      id: "llm",
      name: "Model",
      category: "model",
      type: "select",
      currentValue: "model-a",
      options: [
        { value: "model-a", name: "A" },
        { value: "model-b", name: "B" },
      ],
    },
    {
      id: "deep",
      name: "Deep reasoning",
      type: "boolean",
      currentValue: false,
    },
  ];

  it("uses the advertised config id for a semantic model selection", () => {
    expect(resolveSessionConfigRequest(options, "model", "model-b")).toEqual({
      supported: true,
      request: { configId: "llm", value: "model-b" },
    });
  });

  it("uses the ACP boolean request shape and skips unchanged values", () => {
    expect(resolveSessionConfigRequest(options, "deep", true)).toEqual({
      supported: true,
      request: { configId: "deep", value: true, type: "boolean" },
    });
    expect(resolveSessionConfigRequest(options, "deep", false)).toEqual({
      supported: true,
    });
  });

  it("reports an option that the session did not advertise", () => {
    expect(resolveSessionConfigRequest(options, "missing", "x")).toEqual({
      supported: false,
    });
  });
});
