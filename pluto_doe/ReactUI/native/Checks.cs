using System;
using System.IO;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;

sealed partial class Host {
    int bundleNo;
    string TestPath(bool all) {
        var cases=new[]{"rings","far","farWide","smallSide","wideSide","before","after","focus","physical","digital","digBefore","restore","portrait","p200","large","inv","digital200","p4plus","p4minus","p2both","p8plus","p8minus","p16plus","p16minus","p32plus","p32minus","blazeOff","p4physical","p4free","p32free"};
        return Path.Combine(startup,all?cases[bundleNo++]:"saved.png");
    }
    void Fail(string reason){
        File.WriteAllText(Path.Combine(startup,"error.txt"),reason);
        Close();
    }
    async Task Snapshot(CoreWebView2 core,string name){
        await Task.Delay(250);
        using(var file=File.Create(Path.Combine(startup,name+".png")))
            await core.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,file);
    }
    void InitChecks(CoreWebView2 core){
        core.NavigationCompleted+=async (s,e)=>{
            string error;
            try{
                await Task.Delay(500);
                if(await core.ExecuteScriptAsync("!!document.getElementById('root')")!="true")
                    throw new Exception("WebView2 did not load the React document.");
                await core.ExecuteScriptAsync(Source("checks"));
                for(int i=0;i<600;i++){
                    await Task.Delay(100);
                    string state=await core.ExecuteScriptAsync("window.testStage");
                    if(state=="\"done\""){
                        string speed=await core.ExecuteScriptAsync("window.speed");
                        File.WriteAllText(Path.Combine(startup,"speed.json"),speed);
                        File.WriteAllText(Path.Combine(startup,"ok.txt"),"OK");Close();return;
                    }
                    if(state=="\"default\"" || state=="\"small\"" || state=="\"physical\"" || state=="\"digital\"" || state=="\"tight\"" || state=="\"defocus\""){
                        if(state=="\"small\"")Size=MinimumSize;
                        await Snapshot(core,state.Trim('"'));
                        await core.ExecuteScriptAsync("window.testStage='running'");
                    }
                    if(state.StartsWith("\"error"))throw new Exception(state);
                }
                throw new TimeoutException();
            }catch(Exception ex){
                error=ex.ToString();
            }
            var msg=await core.ExecuteScriptAsync("document.body.innerText");
            Fail(error+"\n"+msg);
        };
    }
}
