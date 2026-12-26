import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { commitPendingEdits } from "../../hooks/usePendingEdit";
import { getOwnBrand, setBrandMode } from "../../report/brandSettings";
import { BrandTabContent } from "./BrandTab";

it("bewaart de gewijzigde huisstijl ook als de naam nog de focus heeft", async () => {
  await setBrandMode("eigen");
  render(<BrandTabContent />);
  const field = await screen.findByPlaceholderText("Ingenieursbureau …");
  field.focus();
  fireEvent.change(field, {target: {value: "Bureau"}});
  await act(async () => { commitPendingEdits(); });
  expect(field).toHaveFocus();
  expect(await getOwnBrand()).toMatchObject({organization: "Bureau"});
});
