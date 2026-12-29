import type {Page,Locator} from "playwright-core";
import {fillTopics} from "./publish-topics.ts";

export function fillRedTopics(page:Page,editor:Locator,topics:string[],guard:()=>void){
  return fillTopics(page,editor,topics,guard,"小红书");
}
