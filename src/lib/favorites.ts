import type { EntryKind } from "@/lib/types";

export type FavoriteEntry={id:string;name:string;description:string;kind:EntryKind;amount:string;categoryId?:string;accountId?:string;cardId?:string;paymentMethod?:string};
export const favoriteKey=(email:string)=>`prumo:favorites:${email.toLocaleLowerCase("pt-BR")}`;
export function readFavorites(email:string):FavoriteEntry[]{
  try{const value=JSON.parse(localStorage.getItem(favoriteKey(email))??"[]");return Array.isArray(value)?value.filter((row)=>row&&typeof row.id==="string"&&typeof row.name==="string"):[]}catch{return []}
}
export function writeFavorites(email:string,items:FavoriteEntry[]){localStorage.setItem(favoriteKey(email),JSON.stringify(items));}
