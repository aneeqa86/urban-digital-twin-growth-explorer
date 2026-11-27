export interface Violation {
  file: string;
  line: number;
  rule: string;
  match: string;
}
export declare const RULES: { name: string; pattern: RegExp }[];
export declare function findViolations(text: string, file?: string): Violation[];
export declare function scanRepository(root: string): Violation[];
