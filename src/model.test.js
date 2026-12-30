import { initial, active, record, validate, csv, due, zero } from "./model";
test("round-trips JSON with history", () => {
  const d = initial();
  record(d, active(d).items[0], 4, "Added");
  expect(validate(JSON.parse(JSON.stringify(d)))).toEqual(d);
  expect(d.history[0].before).toBe(0);
});
test("rejects invalid counts, missing boards and duplicate identifiers", () => {
  const d = initial(),
    c = active(d).items[0];
  c.value = -1;
  expect(() => validate(d)).toThrow();
  c.value = 1;
  active(d).items.push(c);
  expect(() => validate(d)).toThrow();
  expect(() => validate({ ...initial(), active: "missing" })).toThrow();
});
test("resets weekly on Monday only once", () => {
  const d = initial(),
    c = active(d).items[0];
  c.value = 12;
  c.reset = "Weekly";
  c.updated = new Date(2023, 0, 1).getTime();
  expect(due(d, new Date(2023, 0, 2))).toBe(true);
  expect(c.value).toBe(0);
  expect(due(d, new Date(2023, 0, 2))).toBe(false);
  expect(d.history).toHaveLength(1);
});
test("reset respects positive lower bounds and negative upper bounds", () => {
  expect(zero({ min: 3, max: 9 })).toBe(3);
  expect(zero({ min: -5, max: -1 })).toBe(-1);
});
test("escapes spreadsheet formulas and quotation marks", () => {
  expect(csv([["=123", 'a"b', -5]])).toBe('\uFEFF"\'=123","a""b","-5"');
});
