import type { ManagedMenuItem, InventoryItem, MenuRecipe } from "./management-panels";
export type ImportLine={inventoryItemId:string;quantity:number;name:string;unit:string;perServing:number};
export type ImportGroup={menuItemId:number;name:string;yieldServings:number;prepMinutes:number;targetFoodCostPercent:number;steps:string;notes:string;lines:ImportLine[];missingCosts:string[];costCents:number};
export function parseCsv(text:string):string[][];
export function planImport(text:string,menus:ManagedMenuItem[],inventory:InventoryItem[],recipes:MenuRecipe[],costs?:Record<string,number>):{groups:ImportGroup[];errors:string[]};

export function planRows(rows:string[][],menus:ManagedMenuItem[],inventory:InventoryItem[],recipes:MenuRecipe[],costs?:Record<string,number>):{groups:ImportGroup[];errors:string[]};
