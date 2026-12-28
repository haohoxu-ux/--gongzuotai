using System;
using System.Collections.Generic;
using System.IO;
using System.Management;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Automation;

// Read the visible creator homepage in this slot's dedicated browser only.
static class StudioWindow {
    [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr window,int cmd);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
    static bool CanFocus(string url,string site) {
        Uri parsed;
        if(!Uri.TryCreate(url,UriKind.Absolute,out parsed) || parsed.Scheme!="https" || !parsed.IsDefaultPort)return false;
        if(IsHome(url,site))return true;
        if(parsed.AbsolutePath!="/" && !parsed.AbsolutePath.StartsWith("/login"))return false;
        return (site=="douyin" && parsed.Host=="creator.douyin.com") ||
            (site=="red" && parsed.Host=="creator.xiaohongshu.com") ||
            (site=="wechat" && parsed.Host=="channels.weixin.qq.com");
    }
    static int WindowProcess(string profile) {
        string path=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                                 "XueshiStarship","Profiles",profile);
        int found=0;
        using(var query=new ManagementObjectSearcher(
            "SELECT ProcessId,CommandLine FROM Win32_Process WHERE (Name='msedge.exe' OR Name='chrome.exe') AND CommandLine LIKE '%"+profile+"%'")) {
            foreach(ManagementObject item in query.Get()) {
                string command=Convert.ToString(item["CommandLine"]).Replace("\"","");
                if(command.Contains("--type="))continue;
                if((command+" ").IndexOf("--user-data-dir="+path+" ",StringComparison.OrdinalIgnoreCase)<0)continue;
                if(found!=0)return 0;
                found=Convert.ToInt32(item["ProcessId"]);
            }
        }
        return found;
    }
    static string Location(AutomationElement document) {
        object pattern;
        if(!document.TryGetCurrentPattern(ValuePattern.Pattern,out pattern))return "";
        return ((ValuePattern)pattern).Current.Value;
    }
    static bool IsHome(string url,string site) {
        Uri parsed;
        if(!Uri.TryCreate(url,UriKind.Absolute,out parsed) || parsed.Scheme!="https" || !parsed.IsDefaultPort)return false;
        string path=parsed.AbsolutePath.TrimEnd('/');
        switch(site) {
            case "douyin":return parsed.Host=="creator.douyin.com" && path=="/creator-micro/home";
            case "red":return parsed.Host=="creator.xiaohongshu.com" && (path=="" || path=="/new/home" || path=="/home");
            case "wechat":return parsed.Host=="channels.weixin.qq.com" && (path=="/platform" || path=="/platform/home");
            default:return false;
        }
    }
    [MTAThread]
    static int Main(string[] args) {
        Console.OutputEncoding=new UTF8Encoding(false);
        Guid profile;
        if((args.Length!=2 && args.Length!=3) || !Guid.TryParseExact(args[0],"D",out profile))return 1;
        try {
            int pid=WindowProcess(profile.ToString());
            if(pid==0)return 2;
            var windows=AutomationElement.RootElement.FindAll(TreeScope.Children,
                new PropertyCondition(AutomationElement.ProcessIdProperty,pid));
            var isDocument=new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Document);
            var pages=new List<string>();
            foreach(AutomationElement window in windows) {
                if(window.Current.ClassName!="Chrome_WidgetWin_1")continue;
                var document=window.FindFirst(TreeScope.Descendants,isDocument);
                if(document==null)continue;
                string url=Location(document);
                if(args.Length==3 && args[2]=="focus" && CanFocus(url,args[1])) {
                    IntPtr handle=new IntPtr(window.Current.NativeWindowHandle);
                    if(IsIconic(handle))ShowWindowAsync(handle,9);
                    SetForegroundWindow(handle);
                    return 0;
                }
                if(!IsHome(url,args[1]))continue;
                string page=ReadPage(document);
                if(Location(document)!=url)return 4;
                pages.Add(page);
            }
            if(pages.Count==0 || args.Length==3)return 4;
            Console.WriteLine(String.Join("\u001e",pages));
            return 0;
        }catch(Exception){return 5;}
    }
    static string ReadPage(AutomationElement home) {
            var cache=new CacheRequest();
            cache.Add(AutomationElement.NameProperty);
            cache.AutomationElementMode=AutomationElementMode.None;
            var lines=new List<string>();
            using(cache.Activate()) {
                var texts=home.FindAll(TreeScope.Descendants,
                    new OrCondition(new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Text),
                                    new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.TabItem)));
                foreach(AutomationElement text in texts) {
                    string line=text.Cached.Name.Trim();
                    if(line=="创作话题" && lines.Exists(entry=>entry.StartsWith("小红书账号") || entry.StartsWith("小红书号")))break;
                    if((line=="收入变现" || line=="互动管理" || line=="创作推荐") && lines.Contains("账号总览"))break;
                    if(line.Length>0 && line.Length<=500)lines.Add(line.Replace('\r',' ').Replace('\n',' ').Replace('\u001e',' '));
                    if(lines.Count>=180)break;
                }
            }
            return String.Join("\n",lines);
    }
}
