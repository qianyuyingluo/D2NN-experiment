using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Security.Cryptography;
using System.Windows.Forms;

static class Portable {
    static string Hash(Stream s) {
        using (var h=SHA256.Create()) return BitConverter.ToString(h.ComputeHash(s)).Replace("-","");
    }
    static bool Matches(string file, ZipArchiveEntry entry) {
        if (!File.Exists(file) || new FileInfo(file).Length!=entry.Length) return false;
        using(var a=File.OpenRead(file))
        using(var b=entry.Open()) return Hash(a)==Hash(b);
    }
    [STAThread] static int Main(string[] args) {
        try {
            string dir;
            using(var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("bundle")) {
                dir=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "PLUTOPhase","Portable",Hash(stream).Substring(0,24));
                Directory.CreateDirectory(dir);
                stream.Position=0;
                using(var zip=new ZipArchive(stream,ZipArchiveMode.Read)){
                    foreach(var entry in zip.Entries){
                        if(entry.Name!=entry.FullName || entry.Name.Length==0)throw new InvalidDataException();
                        var file=Path.Combine(dir,entry.Name);
                        if(Matches(file,entry))continue;
                        var temp=Path.Combine(dir,Path.GetRandomFileName());
                        try {
                            using(var input=entry.Open())
                            using(var output=new FileStream(temp,FileMode.CreateNew,FileAccess.Write))input.CopyTo(output);
                            if(!Matches(temp,entry))throw new InvalidDataException(entry.Name);
                            try {
                                if(File.Exists(file))File.Replace(temp,file,null);
                                else File.Move(temp,file);
                            } catch(IOException){if(!Matches(file,entry))throw;}
                        } finally {if(File.Exists(temp))File.Delete(temp);}
                    }
                }
            }
            var start=new ProcessStartInfo(Path.Combine(dir,"PLUTO_React.exe"));
            start.WorkingDirectory=dir;
            start.UseShellExecute=false;
            if(args.Length>0 && File.Exists(args[0]))start.Arguments="\""+Path.GetFullPath(args[0])+"\"";
            using(var app=Process.Start(start)){app.WaitForExit();return app.ExitCode;}
        } catch(Exception e) {
            MessageBox.Show(e.Message,"PLUTO 启动失败",MessageBoxButtons.OK,MessageBoxIcon.Error);
            return 1;
        }
    }
}
