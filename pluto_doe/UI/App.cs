using System;
using System.IO;
using System.Text;
using System.Linq;
using System.Threading.Tasks;
using System.Diagnostics;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Microsoft.Win32;
using System.Globalization;
using System.Windows.Markup;
using System.Windows.Threading;
using System.Windows.Controls.Primitives;

class Studio {
    [DllImport("PlutoCore.dll",CallingConvention=CallingConvention.Cdecl,ExactSpelling=true)]
    static extern int Generate([In]byte[] data,int w,int h,int n,uint seed,int levels,
        [Out]byte[] unit,[Out]byte[] full,[Out]byte[] preview);
    static Stream Resource(string id){return Assembly.GetExecutingAssembly().GetManifestResourceStream(id);}
    readonly Window win;
    T C<T>(string id) where T:class {return (T)win.FindName(id);}
    TextBlock L(string id){return C<TextBlock>(id);}
    Button B(string id){return C<Button>(id);}
    readonly ComboBox period,levels;
    readonly TextBox seed;
    readonly Image result;
    readonly Grid view;
    readonly ScaleTransform zoom;
    readonly TranslateTransform pan;
    readonly Random rng=new Random();
    readonly string[] ids={"rings","ring","portrait","line","spiral","arrow"};
    readonly string[] labels={"四圆环","单环","人物线稿","竖线","螺旋线","箭头"};
    readonly int[] sizes={0,128,200,256,512};
    readonly int[] counts={32,128,256};
    readonly string[] captions={"傅里叶面相对光强  ·  未指定传播距离","一个平铺周期  ·  灰度表示相位","SLM 输出  ·  8 位灰度，居中平铺"};
    string sourceName,sourcePath,lastDir;
    int origW,origH,n,w,h,tab;
    bool busy,testing;
    Point last;
    byte[] data;
    BitmapSource original;
    BitmapSource[] outputs;
    uint lastSeed;
    int lastLevels;
    Studio(){
        using(var src=Resource("ui"))win=(Window)XamlReader.Load(src);
        win.Width=Math.Min(win.Width,SystemParameters.WorkArea.Width-12);
        win.Height=Math.Min(win.Height,SystemParameters.WorkArea.Height-10);
        if(SystemParameters.WorkArea.Height<705 || SystemParameters.WorkArea.Width<950){
            var layout=(Grid)win.Content;
            win.Content=null;
            win.MinHeight=480;win.MinWidth=700;
            layout.Width=960;layout.Height=660;
            win.Content=new Viewbox { Child=layout,Stretch=Stretch.Uniform };
        }
        period=C<ComboBox>("Period"); levels=C<ComboBox>("Levels"); seed=C<TextBox>("Seed");
        result=C<Image>("Result");view=C<Grid>("Viewport");
        var group=(TransformGroup)result.RenderTransform;
        zoom=(ScaleTransform)group.Children[0];pan=(TranslateTransform)group.Children[1];
        foreach(int k in sizes) period.Items.Add(k==0?"自动":k+" × "+k+" px");
        foreach(int k in counts) levels.Items.Add(k+" 级");
        period.SelectedIndex=0; levels.SelectedIndex=1;
        period.SelectionChanged+=(s,e)=>Prepare();
        levels.SelectionChanged+=(s,e)=>Clear();
        seed.TextChanged+=(s,e)=>Clear();
        C<CheckBox>("Invert").Click+=(s,e)=>Prepare();
        B("Shuffle").Click+=(s,e)=>seed.Text=rng.Next().ToString();
        B("Import").Click+=(s,e)=>Choose();
        C<Border>("TargetBox").MouseLeftButtonUp+=(s,e)=>Choose();
        B("Generate").Click+=async(s,e)=>await Run();
        B("Save").Click+=(s,e)=>Save();
        B("Export").Click+=(s,e)=>Export();
        var menu=new ContextMenu{MinWidth=166,FontFamily=win.FontFamily,FontSize=14};
        for(int i=0;i<ids.Length;i++){
            int id=i;
            var item=new MenuItem{Header=labels[i],Padding=new Thickness(9,6,14,6)};
            item.Click+=async(s,e)=>{if(!busy){Sample(id);await Run();}};
            menu.Items.Add(item);
        }
        B("Samples").Click+=(s,e)=>{menu.PlacementTarget=B("Samples");menu.Placement=PlacementMode.Bottom;menu.IsOpen=true;};
        for(int i=0;i<3;i++){
            int id=i;
            C<RadioButton>("View"+id).Checked+=(s,e)=>{tab=id;ShowView();};
        }
        B("Plus").Click+=(s,e)=>Scale(1.5,new Point(view.ActualWidth/2,view.ActualHeight/2));
        B("Minus").Click+=(s,e)=>Scale(1/1.5,new Point(view.ActualWidth/2,view.ActualHeight/2));
        B("Fit").Click+=(s,e)=>Reset();
        view.MouseWheel+=(s,e)=>Scale(e.Delta>0?1.25:.8,e.GetPosition(view));
        view.MouseLeftButtonDown+=(s,e)=>{
            if(e.ClickCount==2)Reset();
            else if(zoom.ScaleX>1){last=e.GetPosition(view);view.CaptureMouse();}
        };
        view.MouseMove+=(s,e)=>{
            if(!view.IsMouseCaptured)return;
            var p=e.GetPosition(view);pan.X+=p.X-last.X;pan.Y+=p.Y-last.Y;last=p;Clamp();
        };
        view.MouseLeftButtonUp+=(s,e)=>view.ReleaseMouseCapture();
        view.SizeChanged+=(s,e)=>Clamp();
        win.PreviewDragOver+=(s,e)=>{e.Effects=!busy && e.Data.GetDataPresent(DataFormats.FileDrop)?DragDropEffects.Copy:DragDropEffects.None;e.Handled=true;};
        win.PreviewDrop+=(s,e)=>{
            if(busy)return;
            var files=e.Data.GetData(DataFormats.FileDrop) as string[];
            if(files!=null && files.Length==1)LoadPath(files[0]);
            else Notice("一次请拖入一张目标图片。");
            e.Handled=true;
        };
        win.PreviewKeyDown+=async(s,e)=>{
            if(busy || Keyboard.Modifiers!=ModifierKeys.Control)return;
            if(e.Key==Key.O){e.Handled=true;Choose();}
            if(e.Key==Key.S && outputs!=null){e.Handled=true;Save();}
            if(e.Key==Key.Enter){e.Handled=true;await Run();}
        };
    }
    void Notice(string msg){
        if(testing)throw new Exception(msg);
        MessageBox.Show(win,msg,"相位生成器",MessageBoxButton.OK,MessageBoxImage.Information);
    }
    void Status(string label,string detail){
        L("State").Text=label; L("Detail").Text=detail;L("Detail").ToolTip=detail;
    }
    void Choose(){
        if(busy)return;
        var d=new OpenFileDialog{Title="导入目标强度图",Filter="目标图片|*.png;*.jpg;*.jpeg;*.bmp;*.tif;*.tiff;*.gif|所有文件|*.*"};
        if(d.ShowDialog(win)==true)LoadPath(d.FileName);
    }
    void Sample(int id){
        using(var stream=Resource(ids[id]))Load(stream,labels[id]+"  ·  示例",null);
    }
    void LoadPath(string file){
        try{
            file=Path.GetFullPath(file);
            using(var stream=File.OpenRead(file))Load(stream,Path.GetFileName(file),file);
        }catch(Exception ex){
            Notice("无法导入这张图片。请选择 PNG、JPEG、BMP、TIFF 或 GIF 文件。\n"+ex.Message);
        }
    }
    void Load(Stream stream,string name,string path){
        var decoder=BitmapDecoder.Create(stream,BitmapCreateOptions.PreservePixelFormat|BitmapCreateOptions.IgnoreColorProfile,BitmapCacheOption.None);
        int x=decoder.Frames[0].PixelWidth,y=decoder.Frames[0].PixelHeight;
        if(x<1||y<1)throw new InvalidDataException();
        stream.Position=0;
        var b=new BitmapImage();
        b.BeginInit();b.CacheOption=BitmapCacheOption.OnLoad;b.StreamSource=stream;b.CreateOptions=BitmapCreateOptions.IgnoreColorProfile;
        if(Math.Max(x,y)>1600){if(x>=y)b.DecodePixelWidth=1600;else b.DecodePixelHeight=1600;}
        b.EndInit(); b.Freeze();
        original=b;origW=x;origH=y;sourceName=name;sourcePath=path;
        C<CheckBox>("Invert").IsChecked=false;
        L("Filename").Text=name; L("Filename").ToolTip=path??name;
        Prepare();
    }
    static BitmapSource Gray(byte[] a,int width,int height){
        var b=BitmapSource.Create(width,height,96,96,PixelFormats.Gray8,null,a,width);b.Freeze();return b;
    }
    void Prepare(){
        if(original==null || period.SelectedIndex<0)return;
        Clear();
        int size=sizes[period.SelectedIndex];
        int limit=size==0?400:Math.Min(size,400);
        double ratio=Math.Min(1.0,(double)limit/Math.Max(origW,origH));
        w=Math.Max(1,(int)Math.Round(origW*ratio));h=Math.Max(1,(int)Math.Round(origH*ratio));
        n=size;
        if(n==0){n=1;while(5*n<6*Math.Max(w,h))n*=2;}
        BitmapSource b=original;
        if(w!=original.PixelWidth || h!=original.PixelHeight){
            b=new TransformedBitmap(original,new ScaleTransform((double)w/original.PixelWidth,(double)h/original.PixelHeight));
        }
        b=new FormatConvertedBitmap(b,PixelFormats.Bgra32,null,0);
        w=b.PixelWidth;h=b.PixelHeight;
        var pixels=new byte[w*h*4];b.CopyPixels(pixels,w*4,0);
        bool invert=C<CheckBox>("Invert").IsChecked==true;
        data=new byte[w*h];
        for(int i=0;i<w*h;i++){
            int p=i*4;
            int g=(pixels[p]*5+pixels[p+1]*16+pixels[p+2]*11)/32;
            data[i]=(byte)(((invert?255-g:g)*pixels[p+3]+127)/255);
        }
        C<Image>("Target").Source=Gray(data,w,h);
        L("Dimensions").Text=origW+" × "+origH+(origW==w&&origH==h?" px":" → "+w+" × "+h+" px")+"   ·   可拖入换图";
        L("Dimensions").ToolTip="透明区域按黑色处理，白色背景可勾选反相";
        Clear();
    }
    void Clear(){
        if(original==null)return;
        outputs=null;ShowView();L("Prompt").Text="点击「生成相位」查看结果";
        Status("等待生成","周期 "+n+" × "+n+" px");
    }
    void ShowView(){
        Reset();
        bool has=outputs!=null;
        B("Save").IsEnabled=B("Export").IsEnabled=B("Plus").IsEnabled=B("Fit").IsEnabled=B("Minus").IsEnabled=has;
        C<StackPanel>("Empty").Visibility=has?Visibility.Collapsed:Visibility.Visible;
        result.Source=has?outputs[tab]:null;
        L("Caption").Text=captions[tab];
        L("ImgSize").Text=tab==2?"1920 × 1080":n+" × "+n;
    }
    void Reset(){
        zoom.ScaleX=zoom.ScaleY=1;pan.X=pan.Y=0;view.Cursor=Cursors.Arrow;
        B("Fit").Content="适应";
        RenderOptions.SetBitmapScalingMode(result,BitmapScalingMode.HighQuality);
    }
    void Clamp(){
        double dx=result.ActualWidth*zoom.ScaleX-view.ActualWidth;
        double dy=result.ActualHeight*zoom.ScaleY-view.ActualHeight;
        pan.X=dx<0?0:Math.Max(-dx/2,Math.Min(dx/2,pan.X));
        pan.Y=dy<0?0:Math.Max(-dy/2,Math.Min(dy/2,pan.Y));
    }
    void Scale(double factor,Point focus){
        if(outputs==null)return;
        double z=Math.Min(16,Math.Max(1,zoom.ScaleX*factor));
        if(z<1.001){Reset();return;}
        double k=z/zoom.ScaleX;
        pan.X=pan.X*k+(focus.X-view.ActualWidth/2)*(1-k);
        pan.Y=pan.Y*k+(focus.Y-view.ActualHeight/2)*(1-k);
        zoom.ScaleX=zoom.ScaleY=z;Clamp();
        B("Fit").Content=Math.Round(z*100)+"%";
        view.Cursor=Cursors.Hand;
        RenderOptions.SetBitmapScalingMode(result,tab==0?BitmapScalingMode.HighQuality:BitmapScalingMode.NearestNeighbor);
    }
    async Task Run(){
        if(busy||data==null)return;
        uint s;
        if(!UInt32.TryParse(seed.Text,NumberStyles.None,CultureInfo.InvariantCulture,out s)){Notice("随机种子请填写 0 到 4294967295 之间的整数。");return;}
        if(!data.Any(v=>v>0)){Notice("处理后的图片全黑，请检查目标图片或反相设置。");return;}
        int count=counts[levels.SelectedIndex],width=w,height=h,size=n;
        byte[] input=data,tile=new byte[n*n],full=new byte[1920*1080],preview=new byte[n*n];
        busy=true;Clear();L("Prompt").Text="正在计算相位…";L("RunLabel").Text="计算中…";
        Status("正在计算","IFTA   ·   30 轮迭代");
        var bar=C<ProgressBar>("BusyBar");bar.Visibility=Visibility.Visible;bar.IsIndeterminate=true;
        C<Grid>("Inputs").IsEnabled=B("Import").IsEnabled=B("Samples").IsEnabled=false;
        try{
            var watch=Stopwatch.StartNew();
            int ret=await Task.Run(()=>Generate(input,width,height,size,s,count,tile,full,preview));
            if(ret!=0)throw new Exception("请检查目标尺寸和周期。");
            lastSeed=s;lastLevels=count;
            outputs=new[]{Gray(preview,n,n),Gray(tile,n,n),Gray(full,1920,1080)};
            ShowView();
            Status("已生成   ·   "+watch.ElapsedMilliseconds+" ms",n+" px 周期   ·   "+count+" 级   ·   1920 × 1080");
        }catch(Exception ex){
            Clear();Notice("计算失败，请检查程序目录中的 PlutoCore.dll。\n"+ex.Message);
        }finally{
            busy=false;L("RunLabel").Text="生成相位";bar.IsIndeterminate=false;bar.Visibility=Visibility.Collapsed;
            C<Grid>("Inputs").IsEnabled=B("Import").IsEnabled=B("Samples").IsEnabled=true;
        }
    }
    string Stem(){return sourcePath==null?sourceName.Split(' ')[0]:Path.GetFileNameWithoutExtension(sourceName);}
    static void Write(string file,BitmapSource bmp){
        var encoder=new PngBitmapEncoder();encoder.Frames.Add(BitmapFrame.Create(bmp));
        using(var f=new FileStream(file,FileMode.CreateNew,FileAccess.Write))encoder.Save(f);
    }
    SaveFileDialog Dialog(string title,string filename,bool bundle){
        var d=new SaveFileDialog{Title=title,FileName=filename,DefaultExt=bundle?"":".png",Filter=bundle?"导出目录名|*.*":"灰度 PNG|*.png",
            AddExtension=!bundle,OverwritePrompt=!bundle,CheckPathExists=true};
        if(!String.IsNullOrEmpty(lastDir))d.InitialDirectory=lastDir;
        else if(sourcePath!=null)d.InitialDirectory=Path.GetDirectoryName(sourcePath);
        return d;
    }
    void Save(){
        if(outputs==null)return;
        var d=Dialog("保存 SLM 整屏相位",Stem()+"_phase_1920x1080.png",false);
        if(d.ShowDialog(win)!=true)return;
        string file=d.FileName;
        if(!file.EndsWith(".png",StringComparison.OrdinalIgnoreCase)){Notice("请使用 .png 扩展名。");return;}
        if(String.Equals(file,sourcePath,StringComparison.OrdinalIgnoreCase)){Notice("请选择其他文件名，以保留原始目标图。");return;}
        string temp=file+"."+Guid.NewGuid().ToString("N")+".tmp";
        try{
            Write(temp,outputs[2]);
            if(File.Exists(file))File.Replace(temp,file,null);else File.Move(temp,file);
            lastDir=Path.GetDirectoryName(file);
            Status("已保存整屏相位",file);
        }catch(Exception ex){Notice("保存失败，请尝试其他目录。\n"+ex.Message);}
        finally{try{if(File.Exists(temp))File.Delete(temp);}catch(IOException){}}
    }
    string Bundle(string dest){
        string dir=dest;
        for(int i=2;Directory.Exists(dir)||File.Exists(dir);i++)dir=dest+"_"+i;
        Directory.CreateDirectory(dir);
        Write(Path.Combine(dir,"phase_1920x1080.png"),outputs[2]);
        Write(Path.Combine(dir,"phase_tile.png"),outputs[1]);
        Write(Path.Combine(dir,"fourier_preview.png"),outputs[0]);
        Write(Path.Combine(dir,"target.png"),Gray(data,w,h));
        using(var log=new StreamWriter(new FileStream(Path.Combine(dir,"parameters.txt"),FileMode.CreateNew),Encoding.UTF8)){
            log.WriteLine("source="+sourceName+"\noriginal="+origW+"x"+origH+"\ntarget="+w+"x"+h+"\ninvert="+C<CheckBox>("Invert").IsChecked);
            log.WriteLine("seed="+lastSeed+"\nskip=0\nperiod="+n+"\nlevels="+lastLevels+"\niterations=30");
        }
        return dir;
    }
    void Export(){
        if(outputs==null)return;
        var d=Dialog("导出全部 · 输入新建文件夹名称",Stem()+"_DOE",true);
        if(d.ShowDialog(win)!=true)return;
        try{
            string dir=Bundle(d.FileName);
            lastDir=Path.GetDirectoryName(dir);
            Status("已导出 5 个文件",dir);
            Process.Start(new ProcessStartInfo(dir){UseShellExecute=true});
        }catch(Exception ex){Notice("无法完成导出或打开目录。\n"+ex.Message);}
    }
    [STAThread] static int Main(string[] args){
        try{
            var app=new Application();
            var ui=new Studio();
            if(args.Length==2 && args[0]=="--test"){
                ui.testing=true;
                app.Dispatcher.InvokeAsync(async()=>{try{await ui.Test(args[1]);app.Shutdown(0);}catch(Exception e){File.WriteAllText(Path.Combine(args[1],"error.txt"),e.ToString());app.Shutdown(1);}});
                return app.Run();
            }
            ui.win.Loaded+=async(s,e)=>{
                if(args.Length==0){ui.Sample(0);await ui.Run();}
                else ui.LoadPath(args[0]);
            };
            return app.Run(ui.win);
        }catch(Exception ex){
            if(args.Length==2 && args[0]=="--test")File.WriteAllText(Path.Combine(args[1],"error.txt"),ex.ToString());
            else MessageBox.Show(ex.Message,"相位生成器");
            return 1;
        }
    }
    void Snapshot(string path,int width,int height){
        var layout=(FrameworkElement)win.Content;
        layout.Measure(new Size(width,height));layout.Arrange(new Rect(0,0,width,height));layout.UpdateLayout();
        var snap=new RenderTargetBitmap(width,height,96,96,PixelFormats.Pbgra32);snap.Render(layout);Write(path,snap);
    }
    async Task Test(string dir){
        Sample(0);await Run(); Bundle(Path.Combine(dir,"rings"));Snapshot(Path.Combine(dir,"ui.png"),1114,746);
        Sample(2);await Run();Bundle(Path.Combine(dir,"portrait"));
        C<RadioButton>("View2").IsChecked=true;
        Snapshot(Path.Combine(dir,"small.png"),904,634);
        levels.SelectedIndex=0;period.SelectedIndex=2;Sample(0);await Run();
        Bundle(Path.Combine(dir,"p200"));
        period.SelectedIndex=0;levels.SelectedIndex=1;
        LoadPath(Path.Combine(dir,"大图 测试.png"));
        if(outputs!=null||B("Save").IsEnabled||Math.Max(w,h)!=400)throw new Exception("Invalid resize or stale output");
        await Run();Bundle(Path.Combine(dir,"large"));
        period.SelectedIndex=1;C<CheckBox>("Invert").IsChecked=true;Prepare();
        seed.Text="1001";await Run();Bundle(Path.Combine(dir,"inv"));
        File.WriteAllText(Path.Combine(dir,"ok.txt"),"OK");
    }
}
