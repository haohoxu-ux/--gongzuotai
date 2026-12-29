using System;
using System.IO;
using System.Text;
using System.Collections.Generic;
using System.Diagnostics;
using System.Windows.Forms;
using Microsoft.Win32;
using System.Security.Cryptography;

internal static class Removal {
    const string Product="学识教育·星舰驾驶舱";
    const string Tool="卸载星舰驾驶舱.exe";
    const string Base=@"Software\Microsoft\Windows\CurrentVersion\Uninstall\XueshiStarship-";
    static string Digest(Stream data){
        using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(data)).Replace("-","");
    }
    static string Key(string dir){
        return Base+Digest(new MemoryStream(Encoding.UTF8.GetBytes(dir.ToUpperInvariant()))).Substring(0,24);
    }
    internal static void Install(string dir){
        string exe=Path.Combine(dir,Tool);
        using(var input=typeof(Removal).Assembly.GetManifestResourceStream("remove.exe"))
        using(var output=new FileStream(exe,FileMode.CreateNew))input.CopyTo(output);
        using(var key=Registry.CurrentUser.CreateSubKey(Key(dir))){
            key.SetValue("DisplayName",Product+" 0.1.7 ("+dir+")");
            key.SetValue("DisplayVersion","0.1.7");
            key.SetValue("Publisher","学识教育");
            key.SetValue("DisplayIcon",Path.Combine(dir,Product+".exe"));
            key.SetValue("InstallLocation",dir);
            key.SetValue("UninstallString","\""+exe+"\"");
            key.SetValue("NoModify",1);
            key.SetValue("NoRepair",1);
        }
    }
    internal static void Remember(string dir,string link){
        using(var key=Registry.CurrentUser.OpenSubKey(Key(dir),true))key.SetValue("Shortcut",link);
    }
    static bool Plain(string dir,string path){
        if(!path.StartsWith(dir+"\\",StringComparison.OrdinalIgnoreCase))throw new IOException("安装位置异常");
        for(string p=path;p!=dir;p=Path.GetDirectoryName(p))
            if((File.Exists(p)||Directory.Exists(p))&&(File.GetAttributes(p)&FileAttributes.ReparsePoint)!=0)return false;
        return (File.GetAttributes(dir)&FileAttributes.ReparsePoint)==0;
    }
    internal static void Remove(string dir){
        string exe=Path.Combine(dir,Tool),shortcut;
        using(var key=Registry.CurrentUser.OpenSubKey(Key(dir))){
            if(key==null||(string)key.GetValue("InstallLocation")!=dir||!Plain(dir,exe))throw new IOException("未找到此目录的安装记录。");
            shortcut=(string)key.GetValue("Shortcut");
        }
        foreach(string name in new[]{Product,"node"})
            foreach(var process in Process.GetProcessesByName(name))using(process){
                string image;
                try{image=process.MainModule.FileName;}catch{continue;}
                if(String.Equals(image,Path.Combine(dir,Product+".exe"),StringComparison.OrdinalIgnoreCase)||
                   String.Equals(image,Path.Combine(dir,@"app\node.exe"),StringComparison.OrdinalIgnoreCase))
                    throw new IOException("该版本仍在运行，请先从托盘退出。");
            }
        foreach(string item in new[]{Product+".exe",@"app\node.exe",Tool}){
            string file=Path.Combine(dir,item);
            if(File.Exists(file)&&Plain(dir,file))using(File.Open(file,FileMode.Open,FileAccess.Read,FileShare.None)){}
        }
        var files=new List<string>();
        var dirs=new HashSet<string>();
        using(var reader=new StreamReader(typeof(Removal).Assembly.GetManifestResourceStream("files.txt"),Encoding.UTF8)){
            string line;
            while((line=reader.ReadLine())!=null){
                string path=Path.GetFullPath(Path.Combine(dir,line.Substring(65)));
                if(!File.Exists(path)||!Plain(dir,path))continue;
                using(var input=File.OpenRead(path))if(Digest(input)!=line.Substring(0,64))continue;
                files.Add(path);
                for(string p=Path.GetDirectoryName(path);p!=dir;p=Path.GetDirectoryName(p))dirs.Add(p);
            }
        }
        foreach(string file in files)File.Delete(file);
        var ordered=new List<string>(dirs);
        ordered.Sort((a,b)=>b.Length.CompareTo(a.Length));
        foreach(string d in ordered)if(Directory.Exists(d)&&Directory.GetFileSystemEntries(d).Length==0)Directory.Delete(d,false);
        if(shortcut!=null&&File.Exists(shortcut)&&Path.GetExtension(shortcut)==".lnk"){
            dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
            if(String.Equals((string)shell.CreateShortcut(shortcut).TargetPath,Path.Combine(dir,Product+".exe"),StringComparison.OrdinalIgnoreCase))File.Delete(shortcut);
        }
        File.Delete(exe);
        Registry.CurrentUser.DeleteSubKey(Key(dir));
        if(Directory.GetFileSystemEntries(dir).Length==0)Directory.Delete(dir,false);
    }
#if UNINSTALL
    [STAThread]
    static void Main(string[] args){
        Application.EnableVisualStyles();
        try{
            if(args.Length==0){
                string dir=Path.GetDirectoryName(Application.ExecutablePath);
                string copy=Path.Combine(Path.GetTempPath(),"Starship-"+Guid.NewGuid().ToString("N")+".exe");
                File.Copy(Application.ExecutablePath,copy);
                Process.Start(new ProcessStartInfo(copy,"\""+dir+"\""){UseShellExecute=false});
                return;
            }
            if(args.Length!=1)return;
            string target=Path.GetFullPath(args[0]);
            if(MessageBox.Show("确定卸载以下位置的星舰驾驶舱？\n"+target+"\n\n请先从托盘退出该版本。将保留本机数据、登录资料、视频和自行添加的文件。",Product,MessageBoxButtons.OKCancel,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.OK)return;
            Remove(target);
            MessageBox.Show(Directory.Exists(target)?"程序已卸载。保留的文件位于\n"+target:"卸载完成。",Product);
        }catch(Exception e){MessageBox.Show("卸载未完成，请退出该版本后重试。\n"+e.Message,Product);}
    }
#endif
}
