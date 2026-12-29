using System;
using System.Net;
using System.IO;
using System.Drawing;
using System.Threading;
using System.Diagnostics;
using System.Windows.Forms;

static class Orbit {
    static Process server;
    static string url;
    static string root = AppDomain.CurrentDomain.BaseDirectory;
    static bool portable = File.Exists(Path.Combine(root,"app","server.js"));
    static bool Ready() {
        try {
            var request = (HttpWebRequest)WebRequest.Create(url+"/api/local/health");
            request.Proxy=null; request.Timeout=700; request.ReadWriteTimeout=700;
            using(var response=request.GetResponse())
            using(var reader=new StreamReader(response.GetResponseStream()))
                return reader.ReadToEnd().Contains("orbit-local-v1");
        } catch { return false; }
    }
    static void ShowDesk() {
        Process.Start(new ProcessStartInfo(url+"/") { UseShellExecute=true });
    }
    static void Stop() {
        if(server!=null && !server.HasExited) {
            server.Kill();
            server.WaitForExit(3000);
        }
    }
    [STAThread]
    static int Main(string[] args) {
        bool checking = args.Length>0 && args[0]=="--check";
        bool background = args.Length>0 && args[0]=="--background";
        int port = checking ? 3226 : portable ? 3012 : 3000;
        url = "http://127.0.0.1:"+port;
        try {
            if(Ready()) {
                if(checking)return 2;
                if(!background) ShowDesk();
                return 0;
            }
            string dir=portable?Path.Combine(root,"app"):Path.Combine(root,".local","runtime","app");
            var info=new ProcessStartInfo(Path.Combine(dir,"node.exe"),"server.js");
            info.WorkingDirectory=dir;
            info.UseShellExecute=false; info.CreateNoWindow=true; info.WindowStyle=ProcessWindowStyle.Hidden;
            var env=info.EnvironmentVariables;
            env["HOSTNAME"]="127.0.0.1";
            env["PORT"]=port.ToString();
            env["NEXT_TELEMETRY_DISABLED"]="1";
            env["WORKBENCH_STORE"]=Path.Combine(root,portable?"本机数据":".local","workbench.json");
            env["ORBIT_INBOX"]=Path.Combine(root,"待发布视频");
            server=Process.Start(info);
            for(int i=0;i<65 && !server.HasExited && !Ready();i++)Thread.Sleep(250);
            if(server.HasExited || !Ready()) throw new Exception("无法启动本机服务，请检查解压目录的写入权限和端口 "+port+"。");
            if(checking){ Thread.Sleep(1200); return server.HasExited?1:0; }
            Application.EnableVisualStyles();
            using(var tray=new NotifyIcon())
            using(var menu=new ContextMenuStrip()) {
                tray.Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath)??SystemIcons.Application;
                tray.Text="学识教育·星舰驾驶舱 · 正在运行";
                menu.Items.Add("打开驾驶舱",null,delegate { ShowDesk(); });
                menu.Items.Add("退出工作台",null,delegate { Application.Exit(); });
                tray.ContextMenuStrip=menu;
                tray.DoubleClick+=delegate { ShowDesk(); };
                tray.Visible=true;
                if(!background) ShowDesk();
                if(!background) tray.ShowBalloonTip(3000,"学识教育·星舰驾驶舱","关闭页面后仍会读取成片，右键此图标可以退出。",ToolTipIcon.Info);
                var timer=new System.Windows.Forms.Timer { Interval=2000 };
                timer.Tick+=delegate { if(server.HasExited)Application.Exit(); };
                timer.Start();
                Application.Run();
                tray.Visible=false;
            }
            return 0;
        } catch(Exception e) {
            if(!checking)MessageBox.Show(e.Message,"学识教育·星舰驾驶舱", MessageBoxButtons.OK,MessageBoxIcon.Error);
            return 1;
        } finally { Stop(); }
    }
}
