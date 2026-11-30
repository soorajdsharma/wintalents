import { describe, test } from "node:test";
import { strict as assert } from "node:assert";
import { convertBooleanMode } from "./boolean-mode";

describe("Boolean operator mode", () => {
  test("Google Operator converts uppercase OR to a pipe", () => {
    assert.equal(convertBooleanMode('(React OR Vue) AND Gujarat', "google"), '(React | Vue) AND Gujarat');
  });
  test("LinkedIn converts pipes back to OR", () => {
    assert.equal(convertBooleanMode('(React | Vue) AND Gujarat', "linkedin"), '(React OR Vue) AND Gujarat');
  });
  test("quoted keywords and lowercase or remain unchanged", () => {
    assert.equal(convertBooleanMode('"OR | experience" OR or OR ORacle', "google"), '"OR | experience" | or | ORacle');
  });
  test("mode switching is reversible", () => {
    const query = '("React Developer" OR "Frontend Developer") NOT Intern';
    assert.equal(convertBooleanMode(convertBooleanMode(query, "google"), "linkedin"), query);
  });
});