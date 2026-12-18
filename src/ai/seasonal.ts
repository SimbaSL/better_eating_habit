/**
 * Curated produce in season by country and month (1 = January), used to ground shopping ideas.
 * M1 covers Finland; add a country before inviting a tester who lives there. For other
 * countries the list is empty and the model falls back to its general knowledge.
 */
const FI_WINTER = [
  "potatoes",
  "carrots",
  "beetroot",
  "swede",
  "cabbage",
  "kale",
  "onions",
  "stored apples",
  "frozen lingonberries",
  "frozen bilberries",
];
const FI_SPRING = [
  "potatoes",
  "carrots",
  "cabbage",
  "rhubarb",
  "greenhouse cucumber",
  "greenhouse tomatoes",
  "nettles",
  "frozen bilberries",
];
const FI_SUMMER = [
  "new potatoes",
  "peas",
  "strawberries",
  "bilberries",
  "raspberries",
  "dill",
  "cucumber",
  "tomatoes",
  "lettuce",
  "zucchini",
];
const FI_AUTUMN = [
  "potatoes",
  "carrots",
  "beetroot",
  "cabbage",
  "cauliflower",
  "broccoli",
  "apples",
  "lingonberries",
  "chanterelles",
  "pumpkin",
];

const SEASONAL: Record<string, readonly (readonly string[])[]> = {
  FI: [
    FI_WINTER,
    FI_WINTER,
    FI_WINTER,
    FI_SPRING,
    FI_SPRING,
    FI_SUMMER,
    FI_SUMMER,
    FI_SUMMER,
    FI_AUTUMN,
    FI_AUTUMN,
    FI_AUTUMN,
    FI_WINTER,
  ],
};

export function seasonalProduce(countryCode: string, month: number): string[] {
  return [...(SEASONAL[countryCode.toUpperCase()]?.[month - 1] ?? [])];
}
