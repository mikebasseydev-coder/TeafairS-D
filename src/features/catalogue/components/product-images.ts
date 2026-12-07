// The product pictures bundled with the app (B7): a catalogue row names a
// picture by key (central_products.image_key), never by URL, so nothing is
// fetched on a weak network and no remote image can be injected. Each file is
// a 320 px WebP on the neutral card ground (5-13 KB). A product without a
// picture shows its initials disc instead.
import type { ImageSourcePropType } from "react-native";
import type { PackUnit } from "../services/cart";

const UNIT: Record<string, ImageSourcePropType> = {
  "purerigin-coconut-oil-200ml": require("../../../../assets/products/purerigin-coconut-oil-200ml.webp"),
  "purerigin-coconut-oil-100ml": require("../../../../assets/products/purerigin-coconut-oil-100ml.webp"),
};

/** A carton's own photograph, where one exists; otherwise the bottle stands for it. */
const CARTON: Record<string, ImageSourcePropType> = {
  "purerigin-coconut-oil-200ml": require("../../../../assets/products/purerigin-coconut-oil-carton-200ml-x12.webp"),
};

export function productImage(key: string | null, unit: PackUnit): ImageSourcePropType | null {
  if (!key) return null;
  return (unit === "CARTON" ? CARTON[key] : undefined) ?? UNIT[key] ?? null;
}
