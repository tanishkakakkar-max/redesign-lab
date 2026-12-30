/** Plural of a category's use noun: wear → wears, serving → servings, day of use → days of use. */
export const pluralUse = (noun: string) => noun.replace(/^\w+/, (w) => `${w}s`);
