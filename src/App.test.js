import { fireEvent, render, screen } from "@testing-library/react";
import App from "./App";
import { key } from "./model";

beforeEach(() => {
  localStorage.clear();
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
const click = (name) => fireEvent.click(screen.getByRole("button", { name }));
test("counts survive a remount and undo restores a deleted counter", () => {
  const app = render(<App />);
  click("Increase Tasks");
  app.unmount();
  render(<App />);
  expect(screen.getByLabelText("Set value for Tasks").textContent).toBe("1");
  click("Options for Tasks");
  click("Delete counter");
  expect(screen.queryByLabelText("Increase Tasks")).toBeNull();
  fireEvent.keyDown(document.body, { key: "z", ctrlKey: true });
  expect(screen.getByLabelText("Set value for Tasks").textContent).toBe("1");
});
test("keeps damaged storage intact and warns about temporary edits", () => {
  localStorage.setItem(key, "broken");
  render(<App />);
  click("Increase Water");
  expect(screen.getByRole("alert").textContent).toContain("temporary");
  expect(localStorage.getItem(key)).toBe("broken");
});
test("prevents silently overwriting changes in another tab", () => {
  render(<App />);
  localStorage.setItem(key, "other");
  click("Increase Tasks");
  expect(screen.getByRole("alert").textContent).toContain("Another tab");
  expect(localStorage.getItem(key)).toBe("other");
});
