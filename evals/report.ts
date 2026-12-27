// Prints the results table for the README, from every result except the quick
// ones, or from the files you name.
import { report } from "./report-text";
import { load } from "./records";

console.log(report(load(process.argv.slice(2))));
