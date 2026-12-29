import {mkdirSync,mkdtempSync} from "node:fs";
import {join} from "node:path";

mkdirSync(".local",{recursive:true});
export const isolated=join(mkdtempSync(join(process.cwd(),".local","extras-test-")),"test.json");
process.env.WORKBENCH_STORE=isolated;
