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
[assembly: AssemblyVersion("0.1.7.0")]

class StarshipInstaller {
    const string Product="学识教育·星舰驾驶舱";
    const string Launcher=Product+".exe";
    static string Target=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs","XueshiStarship");
    static string Shortcut=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),Product+".lnk");

    static string Destination(string raw) {
        string value=raw.Trim().Trim('"').Replace('/','\\');
        if(value.Length<3||value[1]!=':'||value[2]!='\\'||!Char.IsLetter(value[0])||value.IndexOf(':',2)>=0)
            throw new IOException(@"请填写完整的本机路径，例如 D:\学识教育\星舰驾驶舱。");
        string dir=Path.GetFullPath(value);
        string root=Path.GetPathRoot(dir);
        var drive=new DriveInfo(root);
        if(!drive.IsReady||drive.DriveType==DriveType.Network||drive.DriveType==DriveType.CDRom)
            throw new IOException("请选择可用的本机磁盘。");
        if(drive.AvailableFreeSpace<125000000)throw new IOException("可用空间不足，请更换磁盘。");
        if(dir.Length==root.Length)dir=Path.Combine(root,"XueshiStarship");
        dir=dir.TrimEnd('\\');
        if(dir.Length>90)throw new IOException("路径太长，请选择较短的安装位置。");
        if(File.Exists(dir))throw new IOException("该路径指向文件，请选择文件夹。");
        if(Directory.Exists(dir)&&Directory.GetFileSystemEntries(dir).Length!=0)
            throw new IOException("此目录已有文件。请选择空文件夹或新建目录，原有数据不会被覆盖。");
        return dir;
    }

    static string BrowsePath(string folder){
        if(File.Exists(Path.Combine(folder,Launcher)))return folder;
        if(Path.GetPathRoot(folder)==folder||Directory.GetFileSystemEntries(folder).Length!=0)
            return Path.Combine(folder,"XueshiStarship");
        return folder;
    }

    static void Extract(string dir, Action<int> progress) {
        if(!Environment.Is64BitOperatingSystem)throw new Exception("需要 64 位 Windows 系统。");
        dir=Destination(dir);
        bool existing=Directory.Exists(dir);
        string stage=Path.Combine(existing?dir:Path.GetDirectoryName(dir),"xs-"+Guid.NewGuid().ToString("N").Substring(0,12));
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
        if(existing){
            foreach(string entry in Directory.GetFileSystemEntries(stage)){
                string dest=Path.Combine(dir,Path.GetFileName(entry));
                if(Directory.Exists(entry))Directory.Move(entry,dest);
                else File.Move(entry,dest);
            }
            Directory.Delete(stage,false);
        }else Directory.Move(stage,dir);
        progress(100);
    }

    static void CreateShortcut(string shortcut) {
        if(File.Exists(shortcut))throw new Exception("已保留原有同名快捷方式。");
        dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        dynamic link=shell.CreateShortcut(shortcut);
        link.TargetPath=Path.Combine(Target,Launcher);
        link.WorkingDirectory=Target;
        link.IconLocation=link.TargetPath+",0";
        link.Save();
    }

    [STAThread]
    static int Main(string[] args) {
        if(args.Length==1&&args[0]=="--check"){
            string parent=Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
            string path=Path.Combine(parent,"自选安装 目录-"+Guid.NewGuid().ToString("N").Substring(0,6));
            try{
                if(Destination(Path.GetPathRoot(parent))!=Path.Combine(Path.GetPathRoot(parent),"XueshiStarship"))return 5;
                if(BrowsePath(parent)!=Path.Combine(parent,"XueshiStarship"))return 6;
                Directory.CreateDirectory(path);
                if(BrowsePath(path)!=path)return 7;
                Target=Destination(path);
                Extract(Target,delegate(int n){});
                try{Destination(path);return 8;}catch(IOException){}
                string shortcut=path+".lnk";
                CreateShortcut(shortcut);
                if(!File.Exists(shortcut))return 9;
                string fresh=Path.Combine(parent,"new-"+Guid.NewGuid().ToString("N").Substring(0,6));
                Extract(fresh,delegate(int n){});
                if(!File.Exists(Path.Combine(fresh,Launcher)))return 10;
                var info=new ProcessStartInfo(Path.Combine(path,Launcher),"--check"){UseShellExecute=false,WorkingDirectory=path,CreateNoWindow=true};
                using(var p=Process.Start(info)){if(!p.WaitForExit(45000)||p.ExitCode!=0)return 3;}
                Removal.Install(path);
                Removal.Remember(path,shortcut);
                string keep=Path.Combine(path,"本机数据","保留测试.txt");
                Directory.CreateDirectory(Path.GetDirectoryName(keep));
                File.WriteAllText(keep,"test");
                string custom=Path.Combine(path,"app","自建.txt");
                File.WriteAllText(custom,"test");
                Removal.Remove(path);
                if(!File.Exists(custom)||!File.Exists(keep)||File.Exists(shortcut)||File.Exists(Path.Combine(path,Launcher))||File.Exists(Path.Combine(path,@"app\node.exe")))return 11;
                return 0;
            }catch(Exception ex){Console.Error.WriteLine(ex.Message);return 4;}
        }
        if(Directory.Exists(Target)) Target+="-0.1.7";
        if(File.Exists(Shortcut)) Shortcut=Path.Combine(Path.GetDirectoryName(Shortcut),Product+" 0.1.7.lnk");
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        var form=new Form{Text=Product+" 安装",ClientSize=new Size(560,360),StartPosition=FormStartPosition.CenterScreen,MaximizeBox=false,FormBorderStyle=FormBorderStyle.FixedDialog,Font=new Font("Microsoft YaHei UI",10),Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath)};
        var heading=new Label{Text=Product,Location=new Point(24,22),AutoSize=true,Font=new Font(form.Font.FontFamily,16,FontStyle.Bold)};
        const string intro="Windows x64   ·   0.1.7    约需 120 MB 磁盘空间。\n可以直接输入路径，或点击「浏览」选择其他磁盘和文件夹。";
        var detail=new Label{Text=intro,Location=new Point(26,70),Size=new Size(510,54)};
        var caption=new Label{Text="安装位置",AutoSize=true,Location=new Point(26,130)};
        var location=new TextBox{Text=Target,Location=new Point(28,160),Width=408,AccessibleName="安装位置"};
        var browse=new Button{Text="浏览…",Location=new Point(446,156),Size=new Size(86,34)};
        var hint=new Label{Text=@"例如 D:\学识教育\星舰驾驶舱。请选择空目录或新目录。",Location=new Point(26,200),Size=new Size(510,26)};
        var desktop=new CheckBox{Text="创建桌面快捷方式",Checked=true,Location=new Point(26,232),AutoSize=true};
        var bar=new ProgressBar{Location=new Point(28,271),Size=new Size(504,8)};
        var start=new Button{Text="立即安装",Location=new Point(412,300),Size=new Size(120,38)};
        var cancel=new Button{Text="取消",Location=new Point(295,300),Size=new Size(105,38)};
        form.Controls.AddRange(new Control[]{heading,detail,caption,location,browse,hint,desktop,bar,start,cancel});
        browse.Click+=delegate{
            using(var picker=new FolderBrowserDialog{Description="请选择安装磁盘或文件夹，已包含文件的目录将自动附加 XueshiStarship 子目录。",ShowNewFolderButton=true}){
                if(Directory.Exists(location.Text))picker.SelectedPath=location.Text;
                if(picker.ShowDialog(form)!=DialogResult.OK)return;
                try{location.Text=BrowsePath(picker.SelectedPath);heading.Text=Product;detail.Text=intro;}
                catch(Exception ex){MessageBox.Show(form,ex.Message,"无法使用此位置");}
            }
        };
        bool working=false,installed=false;
        cancel.Click+=delegate{form.Close();};
        form.FormClosing+=(s,e)=>{if(working)e.Cancel=true;};
        start.Click+=async delegate{
            if(installed){
                try{Process.Start(new ProcessStartInfo(Path.Combine(Target,Launcher)){WorkingDirectory=Target});form.Close();}
                catch(Exception ex){MessageBox.Show(form,ex.Message,Product);}
                return;
            }
            try{Target=Destination(location.Text);location.Text=Target;}
            catch(Exception ex){MessageBox.Show(form,ex.Message,"请更换安装位置");location.Focus();return;}
            working=true;location.ReadOnly=true;browse.Enabled=false;start.Enabled=false;cancel.Enabled=false;desktop.Enabled=false;
            detail.Text="正在安装，请稍候…";
            int previous=-1;
            try{
                await Task.Run(()=>Extract(Target,n=>{if(n!=previous){previous=n;bar.BeginInvoke((Action)(()=>bar.Value=n));}}));
                Removal.Install(Target);
                installed=true;
                heading.Text="安装完成";
                detail.Text="点击「打开驾驶舱」开始使用。\n退出时请右键单击系统托盘中的驾驶舱图标。";
                start.Text="打开驾驶舱";cancel.Text="完成";
                hint.Text="可在 Windows「已安装的应用」中卸载，保留数据和视频。";
                if(desktop.Checked)try{CreateShortcut(Shortcut);Removal.Remember(Target,Shortcut);}catch(Exception ex){detail.Text="安装完成。"+ex.Message+" 可直接从安装目录启动。";}
            }catch(Exception ex){heading.Text="安装未完成";detail.Text=ex.Message;cancel.Text="关闭";}
            finally{
                working=false;start.Enabled=true;cancel.Enabled=true;
                if(!installed){bar.Value=0;location.ReadOnly=false;browse.Enabled=true;desktop.Enabled=true;start.Text="重新安装";}
            }
        };
        Application.Run(form);
        return installed?0:1;
    }
}
