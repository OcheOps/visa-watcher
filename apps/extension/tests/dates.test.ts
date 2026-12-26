import { findDates, todayIso } from "../src/core/dates";

describe("findDates", () => {
  it.each([
    ["14-03-2027", "2027-03-14"],
    ["14/03/2027", "2027-03-14"],
    ["14.03.2027", "2027-03-14"],
    ["2027-03-14", "2027-03-14"],
    ["Wednesday, 10 February 2027", "2027-02-10"],
    ["3rd Feb 2027", "2027-02-03"],
    ["February 3, 2027", "2027-02-03"],
    ["12 mars 2027", "2027-03-12"],
    ["12. März 2027", "2027-03-12"],
    ["1er août 2027", "2027-08-01"]
  ])("parses %s", (text, expected) => {
    expect(findDates(text)).toEqual([expected]);
  });

  it("rejects impossible dates", () => {
    expect(findDates("31-02-2027 and 00/01/2027")).toEqual([]);
  });

  it("returns dates in order of appearance without double-counting", () => {
    expect(findDates("from 2027-01-05 to 9 February 2027, or 01/03/2027")).toEqual(["2027-01-05", "2027-02-09", "2027-03-01"]);
  });

  it("ignores times and reference numbers", () => {
    expect(findDates("Slot 09:30, ref 12345678")).toEqual([]);
  });
});

describe("todayIso", () => {
  it("formats local date", () => {
    expect(todayIso(new Date(2027, 0, 5, 12).getTime())).toBe("2027-01-05");
  });
});
