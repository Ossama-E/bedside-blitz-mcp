// Prints the results table for the README.
import { report } from "./report-text";
import { pickFile, read } from "./records";

console.log(report(read(pickFile())));
