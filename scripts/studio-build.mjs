import {execFileSync} from "node:child_process";
import {join,resolve} from "node:path";
import {mkdirSync} from "node:fs";

export function buildStudio(dest) {
  const framework=join(process.env.SystemRoot,"Microsoft.NET","Framework64","v4.0.30319");
  mkdirSync(dest,{recursive:true});
  execFileSync(join(framework,"csc.exe"),[
    "/nologo","/codepage:65001","/r:System.Management.dll",
    ...["UIAutomationClient","UIAutomationTypes","WindowsBase"].map(name=>"/r:"+join(framework,"WPF",name+".dll")),
    "/out:"+join(dest,"StudioWindow.exe"),resolve("scripts/StudioWindow.cs")
  ],{stdio:"inherit",windowsHide:true});
}
