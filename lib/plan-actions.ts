export function canRemovePlan(state?:string){
  return !state || ["failed","ready","partial","exported"].includes(state);
}
