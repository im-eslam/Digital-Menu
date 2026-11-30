import { createClientConfig } from "../types";
import landing from "./landing.json" with { type: "json" };
import review from "./review.json" with { type: "json" };
import theme from "./theme.json" with { type: "json" };

export const client898 = createClientConfig({
  theme,
  landing,
  review,
});
