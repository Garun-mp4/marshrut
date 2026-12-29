import { ZxcvbnFactory } from "@zxcvbn-ts/core";
import { dictionary, adjacencyGraphs } from "@zxcvbn-ts/language-common";
import { dictionary as english, translations } from "@zxcvbn-ts/language-en";
import common from "../../../backend/core/weak.json";

const estimator = new ZxcvbnFactory({
  dictionary: { ...dictionary, ...english, common },
  graphs: adjacencyGraphs,
  translations,
  maxLength: 512,
});
export const score = (value: string) => estimator.check(value).score;
