export async function register(){
  if(process.env.NEXT_RUNTIME==="nodejs" && process.env.NEXT_PHASE!=="phase-production-build"){
    const {startInbox}=await import("./lib/inbox");
    startInbox();
    const {restoreHandoffs}=await import("./lib/handoff");
    restoreHandoffs();
    const {startReturns}=await import("./lib/maitian");
    startReturns();
    const {startWeekly}=await import("./lib/weekly");
    startWeekly();
  }
}
