// The 30 opcodes of the US event VM, read from its interpreter at 150ADAF0.
export const binaryOperators: Record<number, string> = {
  1: "+",
  2: "-",
  3: "*",
  4: "/",
  5: "%",
  9: "&",
  10: "|",
  11: "^",
  12: "<<",
  13: ">>",
  18: "<",
  19: ">",
  20: "<=",
  21: ">=",
  22: "==",
  23: "!=",
};
export const unaryOperators: Record<number, string> = {
  6: "-",
  7: "!",
  8: "~",
};

export const operationNames: Record<number, string> = {
  1: "Add",
  2: "Subtract",
  3: "Multiply",
  4: "Divide",
  5: "Remainder",
  6: "Negate",
  7: "Logical not",
  8: "Bitwise not",
  9: "Bitwise and",
  10: "Bitwise or",
  11: "Bitwise exclusive or",
  12: "Shift left",
  13: "Shift right",
  14: "Set",
  15: "Jump",
  16: "Branch if zero",
  17: "Branch if not zero",
  18: "Less than",
  19: "Greater than",
  20: "Less than or equal",
  21: "Greater than or equal",
  22: "Equal",
  23: "Not equal",
  24: "Push argument",
  25: "Call",
  26: "Return value",
  27: "Begin function",
  28: "Return",
  29: "Read array element",
  30: "Write array element",
};

export function operandCount(operation: number) {
  if (operation in binaryOperators || operation >= 29) return 3;
  if (operation in unaryOperators || [14, 16, 17].includes(operation)) return 2;
  return operation === 28 ? 0 : 1;
}
