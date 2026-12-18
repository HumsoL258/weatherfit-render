/** Public fields only. Permission evidence and signing material stay on the server. */
export type OfferDetails = {
  shop?: string;
  shopId?: string;
  sku?: string;
  variant?: string;
  priceNote?: string;
  stock?: string;
  delivery?: string;
  source?: "public" | "licensed";
  validUntil?: string;
  ad?: boolean;
  commission?: boolean;
  imageUse?: "none" | "reference" | "display";
  tryOnAllowed?: boolean;
};
