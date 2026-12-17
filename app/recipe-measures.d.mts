export type StockUnit = "kg" | "liter" | "unit" | "pack";
export type RecipeUnit = "g"|"kg"|"ml"|"tsp"|"tbsp"|"liter"|"unit"|"pack";
export declare function defaultRecipeUnit(stockUnit: StockUnit): RecipeUnit;
export declare function recipeUnits(stockUnit: StockUnit): RecipeUnit[];
export declare function labelRecipeUnit(unit: RecipeUnit): string;
export declare function toStockQuantity(value: number|string, stockUnit: StockUnit, displayUnit: RecipeUnit): number;
export declare function fromStockQuantity(value: number, stockUnit: StockUnit, displayUnit: RecipeUnit): number;
export declare function formatRecipeMeasure(milliStockQuantity: number, stockUnit: StockUnit, unit?: RecipeUnit): string;
export declare function importedRecipeUnit(unitString: string): "tsp"|"tbsp"|null;
