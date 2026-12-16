using System;
using System.Drawing;
using System.IO;
using System.Text;
using System.Linq;
using System.Diagnostics;
using System.Reflection;
using System.Threading.Tasks;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

sealed partial class Host : Form {
#if DEV
    readonly string devUrl=Environment.GetEnvironmentVariable("PLUTO_DEV_URL");
#endif
    [DllImport("PlutoCore.dll",CallingConvention=CallingConvention.Cdecl,ExactSpelling=true)]
    static extern int Generate([In]byte[] data,int w,int h,int n,uint seed,int levels,
        [Out]byte[] unit,[Out]byte[] full,[Out]byte[] preview);
    [DllImport("LensCore.dll",CallingConvention=CallingConvention.Cdecl,ExactSpelling=true)]
    static extern int Focus([In]byte[] raw,int n,int digital,double nm,double mm,int levels,
        [Out]byte[] panel,[Out]byte[] preview);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("Angular.dll",CallingConvention=CallingConvention.Cdecl,ExactSpelling=true)]
    static extern int AngularScreen([In]byte[] panel,int key,int nm,int gap,int focal,int distance,double sideMm,
        [Out]float[] power,out double span,[Out]byte[] error);
    [STAThread] static void Main(string[] args) {
        SetProcessDPIAware(); Application.EnableVisualStyles();
        Application.Run(new Host(args.Length>0?args[0]:null));
    }
    readonly WebView2 browser = new WebView2();
    readonly JavaScriptSerializer json = new JavaScriptSerializer{MaxJsonLength=100*1024*1024};
    readonly string startup;
    static Stream Resource(string id){return Assembly.GetExecutingAssembly().GetManifestResourceStream(id);}
    static string Source(string id){using(var r=new StreamReader(Resource(id)))return r.ReadToEnd();}
    Host(string file) {
        startup=file;
        Text="相位生成器   ·   PLUTO"; Icon=System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        AutoScaleMode=AutoScaleMode.None;
        double dpi; using (var g=CreateGraphics())dpi=g.DpiX/96.0;
        var area=Screen.PrimaryScreen.WorkingArea;
        MinimumSize=new Size(Math.Min((int)(860*dpi),area.Width),Math.Min((int)(610*dpi),area.Height));
        Size=new Size(Math.Min((int)(1220*dpi),area.Width-16),Math.Min((int)(830*dpi),area.Height-14));
        StartPosition=FormStartPosition.CenterScreen;
        browser.Dock=DockStyle.Fill;
        Controls.Add(browser);
        Shown+=Start;
    }
    async void Start(object sender,EventArgs args){
        try {
            var folder=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"PLUTOPhase","WebView");
            var env=await CoreWebView2Environment.CreateAsync(null,folder);
            await browser.EnsureCoreWebView2Async(env);
            var core=browser.CoreWebView2;
#if DEV
            Uri uri;
            if(!Uri.TryCreate(devUrl,UriKind.Absolute,out uri)||uri.Scheme!="http"||uri.Host!="127.0.0.1")
                throw new Exception("Invalid local development URL.");
            Text+="  ·  开发模式";
            core.NavigationStarting+=(s,e)=>e.Cancel=e.Uri!=devUrl;
            core.NewWindowRequested+=(s,e)=>e.Handled=true;
            core.WebMessageReceived+=OnRequest;
            core.Navigate(devUrl);
#else
            core.Settings.AreDevToolsEnabled=false;
            core.Settings.AreBrowserAcceleratorKeysEnabled=false;
            core.Settings.AreDefaultContextMenusEnabled=false;
            core.Settings.IsStatusBarEnabled=false;
            core.Settings.IsZoomControlEnabled=false;
            core.Settings.AreHostObjectsAllowed=false;
            core.NewWindowRequested+=(s,e)=>e.Handled=true;
            bool initialNavigation=true;
            core.NavigationStarting+=(s,e)=>{
                e.Cancel=!initialNavigation;
                initialNavigation=false;
            };
            core.WebMessageReceived+=OnRequest;
#if CHECK
            InitChecks(core);
#endif
            core.NavigateToString("<!doctype html><html lang='zh-CN'><head><meta charset='utf-8'><meta http-equiv='Content-Security-Policy' content=\"default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'\"><style>"+Source("css")+"</style></head><body><div id='root'></div><script type='module'>"+Source("js").Replace("</script","<\\/script")+"</script></body></html>");
#endif
        }catch(Exception ex){
#if CHECK
            Fail(ex.ToString());
#else
            MessageBox.Show("无法启动界面，请检查 WebView2 运行时和程序目录。\n"+ex.Message);Close();
#endif
        }
    }
    // Populated from React messages by JavaScriptSerializer.
#pragma warning disable 0649
    public class Request {
        public int id,period,levels,version;
        public string op,sample,name,file,seed;
        public string lens;
        public int focal,wavelength,gap,distance,blaze;
        public double sideMm;
        public bool autoSide;
        public bool logScale;
        public bool invert;
    }
#pragma warning restore 0649
    class Input {
        public string name,path;
        public int width,height,w,h,n,period;
        public BitmapSource original;
        public bool invert;
        public byte[] gray,png;
    }
    class Result {
        public uint seed;
        public int levels;
        public byte[] phase,unit,preview;
        public string blazeSuffix;
        public int fourierGrid;
        public byte[] raw,basePhase,basePreview,rawPreview;
        public byte[] modulated,linear;
        public int spectrumId;
        public string screenInfo;
        public string optics;
        public long ms;
    }
    Input image;
    Result result;
    static int spectrumCounter;
    int version;
    string lastPath;
    bool working;
    static byte[] Png(byte[] buf,int w,int h){
        var enc=new PngBitmapEncoder();
        enc.Frames.Add(BitmapFrame.Create(BitmapSource.Create(w,h,96,96,PixelFormats.Gray8,null,buf,w)));
        using(var ms=new MemoryStream()){enc.Save(ms);return ms.ToArray();}
    }
    static string Url(byte[] buf){return "data:image/png;base64,"+Convert.ToBase64String(buf);}
    static Input Read(Stream stream,string name,string path){
        try{
            var dec=BitmapDecoder.Create(stream,BitmapCreateOptions.PreservePixelFormat|BitmapCreateOptions.IgnoreColorProfile,BitmapCacheOption.None);
            int x=dec.Frames[0].PixelWidth,y=dec.Frames[0].PixelHeight;
            if(x<1||y<1)throw new InvalidDataException();
            stream.Position=0;
            var b=new BitmapImage();
            b.BeginInit();b.CacheOption=BitmapCacheOption.OnLoad;b.StreamSource=stream;b.CreateOptions=BitmapCreateOptions.IgnoreColorProfile;
            if(Math.Max(x,y)>1600){if(x>=y)b.DecodePixelWidth=1600;else b.DecodePixelHeight=1600;}
            b.EndInit();b.Freeze();
            return new Input{width=x,height=y,name=name,path=path,original=b};
        }catch(Exception ex){throw new InvalidDataException("无法读取图像，请用 PNG、JPEG、BMP、GIF 或 TIFF 文件。",ex);}
    }
    static Input FromPath(string path){
        path=Path.GetFullPath(path);
        using(var file=File.OpenRead(path))return Read(file,Path.GetFileName(path),path);
    }
    static Input Prepare(Input src,int period,bool invert){
        if(!new[]{0,128,200,256,512}.Contains(period))throw new ArgumentException("请选择支持的周期。");
        int limit=period==0?400:Math.Min(period,400);
        double scale=Math.Min(1.0,(double)limit/Math.Max(src.width,src.height));
        int w=Math.Max(1,(int)Math.Round(src.width*scale)),h=Math.Max(1,(int)Math.Round(src.height*scale));
        BitmapSource b=src.original;
        if(w!=b.PixelWidth || h!=b.PixelHeight)
            b=new TransformedBitmap(b,new ScaleTransform((double)w/b.PixelWidth,(double)h/b.PixelHeight));
        b=new FormatConvertedBitmap(b,PixelFormats.Bgra32,null,0);
        w=b.PixelWidth;h=b.PixelHeight;
        var px=new byte[w*h*4];b.CopyPixels(px,w*4,0);
        byte[] gray=new byte[w*h];
        for(int i=0;i<w*h;i++){
            int p=i*4;
            int g=(px[p]*5+px[p+1]*16+px[p+2]*11)/32;
            gray[i]=(byte)(((invert?255-g:g)*px[p+3]+127)/255);
        }
        int n=period;
        if(n==0){n=1;while(5*n<6*Math.Max(w,h))n*=2;}
        return new Input{original=src.original,width=src.width,height=src.height,w=w,h=h,n=n,gray=gray,
            name=src.name,path=src.path,period=period,invert=invert,png=Png(gray,w,h)};
    }
    static Result Run(Input input,int levels,string seedText){
        uint seed;
        if(!uint.TryParse(seedText,out seed))throw new ArgumentException("随机种子应为 0 到 4294967295 的整数。");
        if(!input.gray.Any(x=>x!=0))throw new ArgumentException("图像全黑，请检查目标图或切换反相。");
        var tick=Stopwatch.StartNew();
        int n=input.n;
        byte[] unit=new byte[n*n],full=new byte[1920*1080],preview=new byte[n*n];
        if(Generate(input.gray,input.w,input.h,n,seed,levels,unit,full,preview)!=0)throw new Exception("相位计算失败，请检查图像及参数。");
        long ms=tick.ElapsedMilliseconds;
        return new Result{raw=full,rawPreview=preview,basePhase=Png(full,1920,1080),basePreview=Png(preview,n,n),unit=Png(unit,n,n),seed=seed,levels=levels,ms=ms};
    }
    static Result ApplyLens(Result data,int n,Request r){
        data.modulated=data.raw;
        data.spectrumId=++spectrumCounter;
        var panel=data.basePhase;
        var view=data.basePreview;
        string log="lens=none\npreview=single_period_fourier\n";
        int period=Math.Abs(r.blaze);
        if(r.blaze!=0 && r.blaze!=2 && period!=4 && period!=8 && period!=16 && period!=32)
            throw new ArgumentException("未知光栅模式。");
        // Resolve fractional order shifts when the DOE and ramp periods differ.
        int grid=n;
        while(period!=0 && grid%period!=0)grid*=2;
        var source=data.raw;
        data.blazeSuffix="";
        if(period!=0){
            // Rebuild from the original DOE. The ramp is an exact multiple of
            // each available quantization step. Never mutate the cached DOE.
            source=new byte[data.raw.Length];
            int step=256/r.blaze;
            for(int i=0;i<source.Length;i++)
                source[i]=(byte)((data.raw[i]+(i%1920)*step)&255);
            data.modulated=source;
            data.blazeSuffix=period==2?"_P2_both":"_P"+period+(r.blaze>0?"_plus":"_minus");
            if(r.lens=="none" && grid==n){
                panel=Png(source,1920,1080);
                var shifted=new byte[n*n];
                var original=data.rawPreview;
                for(int y=0;y<n;y++)for(int x=0;x<n;x++)
                    shifted[y*n+x]=original[y*n+(x+n+n/r.blaze)%n];
                view=Png(shifted,n,n);
            }
        }
        if(r.lens!="none" || grid!=n){
            bool digital=r.lens=="digital";
            if(!digital && r.lens!="physical" && r.lens!="none")throw new ArgumentException("未知透镜类型。");
            int gap=digital?0:r.gap;
            if(gap<0 || gap>5000)throw new ArgumentException("透镜距离超出范围。");
            var pixels=new byte[1920*1080];var intensity=new byte[grid*grid];
            // The non-digital FFT has no focal-length dependence.
            if(Focus(source,grid,digital?1:0,r.wavelength,r.lens=="none"?500:r.focal,data.levels,pixels,intensity)!=0)
                throw new ArgumentException("透镜参数无效或光强计算失败。");
            if(digital || period!=0){panel=Png(pixels,1920,1080);data.modulated=pixels;}
            view=Png(intensity,grid,grid);
            if(r.lens=="none")log="lens=none\npreview=full_panel_fourier\n";
            else log=String.Format(System.Globalization.CultureInfo.InvariantCulture,
                "lens={0}\nwavelength_nm={1}\npitch_um=8\nfocal_mm={2}\nslm_to_lens_mm={3}\nslm_to_focus_mm={4}\norder_spacing_mm={5:G12}\npreview=back_focal_plane_orders\nphase_tile=base_doe\nlens_in_panel={6}\n",
                r.lens,r.wavelength,r.focal,gap,r.focal+gap,r.wavelength*1e-6*r.focal/(.008*n),digital);
        }
        if(r.lens=="none")log+="wavelength_nm="+r.wavelength+"\npitch_um=8\n";
        if(period!=0)log+="blaze_period_px="+period+"\nblaze_axis=x\nblaze_mode="+data.blazeSuffix.Substring(1)+"\nblaze_increment_gray="+(256/r.blaze)+"\nblaze_in_tile=False\n";
        if(period!=0)log+="fourier_grid_px="+grid+"\n";
        data.fourierGrid=grid;
        data.phase=panel;data.preview=view;data.optics=log;
        return data;
    }
    static object ScreenFrame(Result data,Request r){
        const int side=512;
        int gap=r.lens=="physical"?r.gap:0;
        double span;
        var field=new float[side*side];var error=new byte[512];
        data.linear=null;data.screenInfo="angular=unavailable\n";
        var tick=Stopwatch.StartNew();
        int code=AngularScreen(data.modulated,data.spectrumId,r.wavelength,gap,r.focal,r.distance,r.sideMm,field,out span,error);
        long gpu=tick.ElapsedMilliseconds;
        if(code!=0) return new{error="无法计算角谱，请检查显卡和驱动。"+Encoding.ASCII.GetString(error).TrimEnd('\0')};
        float peak=0;
        for(int i=0;i<field.Length;i++)peak=Math.Max(peak,field[i]);
        if(!(peak>0)||float.IsInfinity(peak))return new{error="光屏上没有有效光强。"};
        var linear=new byte[field.Length];var shown=r.logScale?new byte[field.Length]:linear;
        double logMax=Math.Log(101);
        for(int i=0;i<field.Length;i++){
            double v=field[i]/peak;
            linear[i]=(byte)(v*255+.5);
            if(r.logScale)shown[i]=(byte)(Math.Log(1+100*v)/logMax*255+.5);
        }
        data.linear=linear;
        data.screenInfo=String.Format(System.Globalization.CultureInfo.InvariantCulture,
            "slm_to_screen_mm={0}\nlast_segment_mm={1}\nscreen_width_mm={2:G12}\nscreen_auto={3}\nangular_span_mm={4:G12}\nscreen_pixel_mm={5:G12}\nangular_grid=4096\nscreen_pixels=512\nscreen_intensity=linear_normalized\n",
            gap+r.distance,r.distance,r.sideMm,r.autoSide,span,r.sideMm/side);
        return new {url=Url(Png(shown,side,side)),width=r.sideMm,span=span,gpu=gpu,mm=gap+r.distance};
    }
    string PickImage(){
#if CHECK
        return Path.Combine(startup,"大图 测试.png");
#else
        using(var dlg=new OpenFileDialog{Title="导入目标强度图",Filter="目标图片|*.png;*.jpg;*.jpeg;*.bmp;*.gif;*.tif;*.tiff|所有文件|*.*",RestoreDirectory=true}){
            if(image!=null && image.path!=null)dlg.InitialDirectory=Path.GetDirectoryName(image.path);
            return dlg.ShowDialog(this)==DialogResult.OK?dlg.FileName:null;
        }
#endif
    }
    static void Write(string path,byte[] data){
        using(var output=new FileStream(path,FileMode.CreateNew,FileAccess.Write))output.Write(data,0,data.Length);
    }
    void SavePhase(string path){
        if(String.Equals(path,image.path,StringComparison.OrdinalIgnoreCase))throw new IOException("请另选文件名，避免覆盖输入图像。");
        if(!path.EndsWith(".png",StringComparison.OrdinalIgnoreCase))throw new IOException("请使用 PNG 文件扩展名。");
        string tmp=Path.Combine(Path.GetDirectoryName(path),Guid.NewGuid().ToString("N")+".tmp");
        try{
            Write(tmp,result.phase);
            if(File.Exists(path))File.Replace(tmp,path,null);else File.Move(tmp,path);
        }finally{if(File.Exists(tmp))File.Delete(tmp);}
    }
    string Bundle(string path){
        string dir=path;
        for(int i=2;Directory.Exists(dir)||File.Exists(dir);i++)dir=path+"_"+i;
        Directory.CreateDirectory(dir);
        Write(Path.Combine(dir,"phase_1920x1080.png"),result.phase);
        Write(Path.Combine(dir,"phase_tile.png"),result.unit);
        Write(Path.Combine(dir,"fourier_preview.png"),result.preview);
        if(result.linear!=null)Write(Path.Combine(dir,"screen_intensity.png"),Png(result.linear,512,512));
        Write(Path.Combine(dir,"target.png"),image.png);
        Write(Path.Combine(dir,"parameters.txt"),Encoding.UTF8.GetBytes(String.Format(
            "source={0}\noriginal={1}x{2}\ntarget={3}x{4}\ninvert={5}\nseed={6}\nskip=0\nperiod={7}\nlevels={8}\niterations=30\n",
            image.name,image.width,image.height,image.w,image.h,image.invert,result.seed,image.n,result.levels)+result.optics+result.screenInfo));
        return dir;
    }
    object Save(bool all){
        if(result==null)throw new Exception("请先生成相位。");
        string stem=Path.GetFileNameWithoutExtension(image.name);
        if(result.optics.StartsWith("lens=digital"))stem+="_digital";
        stem+=result.blazeSuffix;
        string path;
#if CHECK
        path=TestPath(all);
#else
        using(var dlg=new SaveFileDialog{Title=all?"导出全部 · 输入要新建的文件夹名称":"保存 1920 × 1080 相位图",
            Filter=all?"新建文件夹|*.*":"灰度图像|*.png",FileName=stem+(all?"_DOE":"_phase_1920x1080.png"),
            AddExtension=!all,OverwritePrompt=!all,RestoreDirectory=true}){
            if(lastPath!=null)dlg.InitialDirectory=Path.GetDirectoryName(lastPath);
            else if(image.path!=null)dlg.InitialDirectory=Path.GetDirectoryName(image.path);
            if(dlg.ShowDialog(this)!=DialogResult.OK)return null;
            path=dlg.FileName;
        }
#endif
        if(all)path=Bundle(path);else SavePhase(path);
        lastPath=path;return new{path=path};
    }
    async Task<object> Dispatch(Request r){
        if(r.op=="folder"){
            if(lastPath!=null)Process.Start("explorer.exe","/select,\""+lastPath+"\"");
            return null;
        }
        if(r.op=="save" || r.op=="export"){
            if(r.version!=version)throw new Exception("参数已变更，请重新生成。");
            return Save(r.op=="export");
        }
        if(r.op=="screen"){
            if(r.version!=version||result==null)throw new Exception("请重新生成相位。");
            var frame=await Task.Run(()=>ScreenFrame(result,r));
            return new{frame=frame};
        }
        if(r.op=="run" || r.op=="optics"){
            if(r.version!=version || image==null)throw new Exception("请先导入目标图。");
            if(r.op=="optics" && result==null)throw new Exception("请先生成相位。");
            var res=await Task.Run(()=>ApplyLens(r.op=="run"?Run(image,r.levels,r.seed):result,image.n,r));
            result=res;
            var frame=await Task.Run(()=>ScreenFrame(res,r));
            return new {unit=Url(res.unit),full=Url(res.phase),preview=Url(res.preview),fourierGrid=res.fourierGrid,ms=res.ms,frame=frame};
        }
        Input source;
        switch(r.op){
            case "open":
                string path=PickImage();if(path==null)return null;
                source=await Task.Run(()=>FromPath(path));break;
            case "drop":
                using(var mem=new MemoryStream(Convert.FromBase64String(r.file)))
                    source=await Task.Run(()=>Read(mem,Path.GetFileName(r.name),null));
                break;
            case "prepare":source=image;break;
            case "init":case "sample":
                if(r.op=="init" && startup!=null && File.Exists(startup)){
                    source=await Task.Run(()=>FromPath(startup)); break;
                }
                if(!new[]{"rings","ring","portrait","line","spiral","arrow"}.Contains(r.sample))throw new Exception("未知示例。");
                using(var sample=Resource(r.sample))source=Read(sample,r.sample+".png",null);
                break;
            default:throw new Exception("未知操作。");
        }
        var a=Prepare(source,r.period,r.invert);
        image=a;version++;result=null;
        return new {version=version,name=a.name,originalWidth=a.width,originalHeight=a.height,
            width=a.w,height=a.h,n=a.n,src=Url(a.png),sample=a.path==null && r.op!="drop" && r.op!="prepare",
            fromPath=a.path!=null};
    }
    async void OnRequest(object sender,CoreWebView2WebMessageReceivedEventArgs e){
#if DEV
        if(e.Source!=devUrl)return;
#else
        if(e.Source!="about:blank")return;
#endif
        var r=json.Deserialize<Request>(e.WebMessageAsJson);
        if(r==null || working)return;
        working=true;
        object value=null;string error=null;
        try {
            await Task.Yield(); // Show native dialogs outside WebView2 event callbacks.
            value=await Dispatch(r);
        }catch(Exception ex){error=ex.Message;}
        finally{working=false;}
        if(!IsDisposed&&!browser.IsDisposed)browser.CoreWebView2.PostWebMessageAsJson(json.Serialize(new{id=r.id,value=value,error=error}));
    }
}
