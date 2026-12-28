using System;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Drawing;
using System.Diagnostics;
using System.Threading.Tasks;
using System.Windows.Forms;

[assembly: AssemblyTitle("学识教育 · 星舰驾驶舱安装程序")]
[assembly: AssemblyProduct("星舰驾驶舱")]
[assembly: AssemblyVersion("0.1.0.0")]

class StarshipInstaller {
    const string Product="学识教育·星舰驾驶舱";
    const string Launcher=Product+".exe";
    static readonly string Target=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs","XueshiStarship");
    static readonly string Shortcut=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),Product+".lnk");

    static void Extract(string dir, Action<int> progress) {
        if(!Environment.Is64BitOperatingSystem)throw new Exception("需要 64 位 Windows 系统。");
        if(Directory.Exists(dir)||File.Exists(dir))throw new Exception("安装目录已存在。为保护本机数据，请先检查该目录或使用原有版本。");
        string stage=Path.Combine(Path.GetDirectoryName(dir),"xs-"+Guid.NewGuid().ToString("N").Substring(0,12));
        Directory.CreateDirectory(stage);
        using(var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("starship.zip"))
        using(var zip=new ZipArchive(stream,ZipArchiveMode.Read)){
            long total=0,done=0;
            foreach(var item in zip.Entries)total+=item.Length;
            foreach(var item in zip.Entries){
                string path=Path.GetFullPath(Path.Combine(stage,item.FullName));
                if(!path.StartsWith(stage+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase))throw new InvalidDataException();
                Directory.CreateDirectory(Path.GetDirectoryName(path));
                if(item.Name.Length>0)item.ExtractToFile(path);
                done+=item.Length;
                progress((int)(done*95/total));
            }
        }
        foreach(string file in new[]{Launcher,@"app\server.js",@"app\node.exe",@"app\.next\BUILD_ID"})
            if(!File.Exists(Path.Combine(stage,file)))throw new InvalidDataException("安装包缺少必要文件。");
        Directory.Move(stage,dir);
        progress(100);
    }

    static void CreateShortcut() {
        if(File.Exists(Shortcut))throw new Exception("已保留原有同名快捷方式。");
        dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        dynamic link=shell.CreateShortcut(Shortcut);
        link.TargetPath=Path.Combine(Target,Launcher);
        link.WorkingDirectory=Target;
        link.IconLocation=link.TargetPath+",0";
        link.Save();
    }

    [STAThread]
    static int Main(string[] args) {
        if(args.Length==1&&args[0]=="--check"){
            string path=Path.Combine(Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location),"check-"+Guid.NewGuid().ToString("N").Substring(0,12));
            try{
                Extract(path,delegate(int n){});
                var info=new ProcessStartInfo(Path.Combine(path,Launcher),"--check"){UseShellExecute=false,WorkingDirectory=path,CreateNoWindow=true};
                using(var p=Process.Start(info)){return p.WaitForExit(45000)?p.ExitCode:3;}
            }catch(Exception ex){Console.Error.WriteLine(ex.Message);return 4;}
        }
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        var form=new Form{Text=Product+" 安装",ClientSize=new Size(520,300),StartPosition=FormStartPosition.CenterScreen,MaximizeBox=false,FormBorderStyle=FormBorderStyle.FixedDialog,Font=new Font("Microsoft YaHei UI",10),Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath)};
        var heading=new Label{Text=Product,Location=new Point(24,22),AutoSize=true,Font=new Font(form.Font.FontFamily,16,FontStyle.Bold)};
        var detail=new Label{Text="Windows x64   ·   0.1.0\n仅为当前用户安装，约需 120 MB 磁盘空间。",Location=new Point(26,73),Size=new Size(470,52)};
        var location=new TextBox{Text=Target,ReadOnly=true,Location=new Point(28,135),Width=464};
        var desktop=new CheckBox{Text="创建桌面快捷方式",Checked=true,Location=new Point(26,175),AutoSize=true};
        var bar=new ProgressBar{Location=new Point(28,210),Size=new Size(464,8)};
        var start=new Button{Text="立即安装",Location=new Point(372,240),Size=new Size(120,38)};
        var cancel=new Button{Text="取消",Location=new Point(255,240),Size=new Size(105,38)};
        form.Controls.AddRange(new Control[]{heading,detail,location,desktop,bar,start,cancel});
        bool working=false,installed=false;
        cancel.Click+=delegate{form.Close();};
        form.FormClosing+=(s,e)=>{if(working)e.Cancel=true;};
        start.Click+=async delegate{
            if(installed){
                try{Process.Start(new ProcessStartInfo(Path.Combine(Target,Launcher)){WorkingDirectory=Target});form.Close();}
                catch(Exception ex){MessageBox.Show(form,ex.Message,Product);}
                return;
            }
            working=true;start.Enabled=false;cancel.Enabled=false;desktop.Enabled=false;
            detail.Text="正在安装，请稍候…";
            int previous=-1;
            try{
                await Task.Run(()=>Extract(Target,n=>{if(n!=previous){previous=n;bar.BeginInvoke((Action)(()=>bar.Value=n));}}));
                installed=true;
                heading.Text="安装完成";
                detail.Text="点击「打开驾驶舱」开始使用。\n退出时请右键单击系统托盘中的驾驶舱图标。";
                start.Text="打开驾驶舱";cancel.Text="完成";
                if(desktop.Checked)try{CreateShortcut();}catch(Exception ex){detail.Text="安装完成。"+ex.Message+" 可直接从安装目录启动。";}
            }catch(Exception ex){heading.Text="安装未完成";detail.Text=ex.Message;cancel.Text="关闭";}
            finally{working=false;start.Enabled=installed;cancel.Enabled=true;}
        };
        Application.Run(form);
        return installed?0:1;
    }
}
