import {TeamDashboard} from "@/components/team-dashboard";
import {accounts} from "@/lib/accounts";

export default async function TeamPage({searchParams}:{searchParams:Promise<{account?:string}>}){
  const id=(await searchParams).account;
  return <TeamDashboard initial={accounts.find(a=>a.id===id)?.id??accounts[0].id}/>;
}
