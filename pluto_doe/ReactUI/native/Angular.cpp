// PLUTO angular spectrum engine. All coordinates are in mm. Full resolution
// phase is embedded at the centre of a 4096-square zero-padded array.
#define NOMINMAX
#include <windows.h>
#include <d3d11.h>
#include <d3dcompiler.h>
#include <wrl/client.h>
#include <algorithm>
#include <cmath>
#include <cstring>
#include <memory>
#include <mutex>
#include <string>
using Microsoft::WRL::ComPtr;
namespace {
constexpr int N=4096, S=512;
const char* kernels=R"HLSL(
#define N 4096
#define C 2047.5
cbuffer Params:register(b0){float wave,dx,z,coeff;uint inverse;float footprint;uint mode,pad0;}
StructuredBuffer<float2> src:register(t0);
StructuredBuffer<uint> png:register(t1);
RWStructuredBuffer<float2> dst:register(u0);
RWStructuredBuffer<float> pixels:register(u1);
float2 cis(float cycles){
  float a,b; sincos(frac(cycles)*6.28318530718,a,b);return float2(b,a);
}
float2 mulc(float2 a,float2 b){return float2(a.x*b.x-a.y*b.y,a.x*b.y+a.y*b.x);}
[numthreads(16,16,1)]
void source(uint3 p:SV_DispatchThreadID){
  uint2 local=p.xy-uint2(1088,1508);
  float2 v=0;
  if(local.x<1920 && local.y<1080){
    uint i=local.y*1920+local.x;
    v=cis(((png[i/4]>>(8*(i%4)))&255)/256.0);
  }
  dst[p.y*N+p.x]=v;
}

groupshared float2 row[N];
[numthreads(512,1,1)]
void fft(uint3 g:SV_GroupID,uint tid:SV_GroupIndex){
  uint start=g.x*N;
  [unroll]for(uint i=0;i<8;i++){
    uint t=tid+i*512;
    row[reversebits(t)>>20]=src[start+t];
  }
  GroupMemoryBarrierWithGroupSync();
  [loop]for(uint k=0;k<12;k++){
    uint m=1u<<k;
    [unroll]for(uint j=0;j<4;j++){
      uint t=tid+j*512;
      uint r=t&(m-1);
      uint a=t*2-r;
      float2 u=row[a],v=mulc(row[a+m],cis((inverse?0.5:-0.5)*float(r)/float(m)));
      row[a]=u+v;row[a+m]=u-v;
    }
    GroupMemoryBarrierWithGroupSync();
  }
  [unroll]for(uint j=0;j<8;j++){
    uint t=tid+j*512;
    dst[start+t]=row[t]/64.0;
  }
}
groupshared float2 tile[16][17];
[numthreads(16,16,1)]
void transpose(uint3 g:SV_GroupID,uint3 p:SV_DispatchThreadID,uint3 t:SV_GroupThreadID){
  tile[t.y][t.x]=src[p.y*N+p.x];
  GroupMemoryBarrierWithGroupSync();
  dst[(g.x*16+t.y)*N+g.y*16+t.x]=tile[t.x][t.y];
}
[numthreads(16,16,1)]
void transfer(uint3 p:SV_DispatchThreadID){
  uint i=p.y*N+p.x;
  float2 q=float2(min(p.xy,N-p.xy))*(wave/(N*dx));
  float a=dot(q,q),b=sqrt(max(0,1-a));
  // Drop the constant propagation phase; never subtract two large wavenumbers.
  float delta=-a/(1+b);
  // Scaled AS: subtract Fresnel propagation, using its rationalized residual.
  float residual=-0.5*delta*delta;
  float shift=max(q.x,q.y)*z/max(b,1e-8);
  float walk=mode==0?shift:shift*(-delta);
  dst[i]=(a<1 && walk<=N*dx*0.5)?mulc(src[i],cis((z/wave)*(mode==0?delta:residual))):float2(0,0);
}
[numthreads(16,16,1)]
void quadratic(uint3 p:SV_DispatchThreadID){
  uint i=p.y*N+p.x;
  float2 r=float2(p.xy)-C;
  float cycles=coeff*dot(r,r);
  // The centred FFT for the scaled path has a half-sample shift on both axes.
  if(mode!=0)cycles+=(float(p.x+p.y)*C)/N;
  dst[i]=mulc(src[i],cis(cycles));
}
// Physical detector bins, measured in cells of the propagated complex field.
// Exact overlap weights give area averaging, or linear interpolation below
// one cell per detector pixel. Do not periodically repeat the FFT domain.
float2 bounds(uint bin){
  float centre=N*0.5+(float(bin)-255.5)*footprint;
  return clamp(centre+float2(-0.5,0.5)*max(1.0,footprint),0.0,float(N));
}
float weight(float2 interval,int i){
  return max(0.0,min(interval.y,float(i+1))-max(interval.x,float(i)));
}
[numthreads(8,8,1)]
void horizontal(uint3 p:SV_DispatchThreadID){
  float2 span=bounds(p.x);
  float sum=0;
  [loop]for(int i=int(span.x);i<int(ceil(span.y));i++){
    float2 v=src[p.y*N+i];
    sum+=dot(v,v)*weight(span,i);
  }
  dst[p.y*512+p.x]=float2(sum/max(1.0,footprint),0);
}
[numthreads(8,8,1)]
void intensity(uint3 p:SV_DispatchThreadID){
  float2 span=bounds(p.y);
  float sum=0;
  [loop]for(int j=int(span.x);j<int(ceil(span.y));j++)
    sum+=src[j*512+p.x].x*weight(span,j);
  // Match the legacy positive-exponent DOE display axes.
  pixels[512*512-1-p.y*512-p.x]=sum/max(1.0,footprint);
}
)HLSL";
void check(HRESULT hr){if(FAILED(hr))throw hr;}
struct Params{float wave,dx,z,coeff;unsigned inv;float footprint;unsigned mode,pad;};
struct Buffer {
    ComPtr<ID3D11Buffer> buf;
    ComPtr<ID3D11ShaderResourceView> srv;
    ComPtr<ID3D11UnorderedAccessView> uav;
    void create(ID3D11Device* d,UINT count,UINT stride,UINT flags){
        D3D11_BUFFER_DESC b={};b.ByteWidth=count*stride;b.BindFlags=flags;
        b.MiscFlags=D3D11_RESOURCE_MISC_BUFFER_STRUCTURED;b.StructureByteStride=stride;
        check(d->CreateBuffer(&b,nullptr,&buf));
        if(flags&D3D11_BIND_SHADER_RESOURCE)check(d->CreateShaderResourceView(buf.Get(),nullptr,&srv));
        if(flags&D3D11_BIND_UNORDERED_ACCESS)check(d->CreateUnorderedAccessView(buf.Get(),nullptr,&uav));
    }
};
struct Engine {
    ComPtr<ID3D11Device> device;
    ComPtr<ID3D11DeviceContext> ctx;
    ComPtr<ID3D11Buffer> cb,readback;
    enum Program{Source,FFT,Transpose,Transfer,Quadratic,Horizontal,Intensity,Count};
    ComPtr<ID3D11ComputeShader> programs[Count];
    Buffer spec,b,c,upload,screen;
    Params p={};
    int cache=-1;
    double pitch=.008, lastZ=-1, step=.008;
    std::string why;
    void init(){
        D3D_FEATURE_LEVEL level=D3D_FEATURE_LEVEL_11_0;
        check(D3D11CreateDevice(nullptr,D3D_DRIVER_TYPE_HARDWARE,nullptr,0,&level,1,D3D11_SDK_VERSION,&device,nullptr,&ctx));
        const char* names[]={"source","fft","transpose","transfer","quadratic","horizontal","intensity"};
        for(int i=0;i<Count;i++){
            ComPtr<ID3DBlob> bin,err;
            HRESULT hr=D3DCompile(kernels,strlen(kernels),nullptr,nullptr,nullptr,names[i],"cs_5_0",
                                  D3DCOMPILE_OPTIMIZATION_LEVEL3,0,&bin,&err);
            if(FAILED(hr)&&err)why=static_cast<char*>(err->GetBufferPointer());
            check(hr);
            check(device->CreateComputeShader(bin->GetBufferPointer(),bin->GetBufferSize(),nullptr,&programs[i]));
        }
        D3D11_BUFFER_DESC desc={};desc.BindFlags=D3D11_BIND_CONSTANT_BUFFER;desc.ByteWidth=sizeof(p);
        check(device->CreateBuffer(&desc,nullptr,&cb));
        desc={};desc.ByteWidth=S*S*4;desc.Usage=D3D11_USAGE_STAGING;desc.CPUAccessFlags=D3D11_CPU_ACCESS_READ;
        check(device->CreateBuffer(&desc,nullptr,&readback));
        for(auto v:{&spec,&b,&c})v->create(device.Get(),N*N,8,D3D11_BIND_SHADER_RESOURCE|D3D11_BIND_UNORDERED_ACCESS);
        upload.create(device.Get(),1920*1080/4,4,D3D11_BIND_SHADER_RESOURCE);
        screen.create(device.Get(),S*S,4,D3D11_BIND_UNORDERED_ACCESS);
        ctx->CSSetConstantBuffers(0,1,cb.GetAddressOf());
    }
    void run(Program prog,Buffer* src,Buffer* dst){
        ID3D11ShaderResourceView* ins[]={src?src->srv.Get():nullptr,upload.srv.Get()};
        ID3D11UnorderedAccessView* outs[]={dst?dst->uav.Get():nullptr,screen.uav.Get()};
        ctx->UpdateSubresource(cb.Get(),0,nullptr,&p,0,0);
        ctx->CSSetShader(programs[prog].Get(),nullptr,0);
        ctx->CSSetShaderResources(0,2,ins);
        ctx->CSSetUnorderedAccessViews(0,2,outs,nullptr);
        if(prog==FFT)ctx->Dispatch(N,1,1);
        else if(prog==Horizontal)ctx->Dispatch(S/8,N/8,1);
        else if(prog==Intensity)ctx->Dispatch(S/8,S/8,1);
        else ctx->Dispatch(N/16,N/16,1);
        ID3D11ShaderResourceView* empty=nullptr;ID3D11UnorderedAccessView* none=nullptr;
        ctx->CSSetShaderResources(0,1,&empty);
        ctx->CSSetUnorderedAccessViews(0,1,&none,nullptr);
    }
    // All arrays are square. Leave each 2D FFT transposed, since the propagation
    // kernel and lens are radial. A second FFT restores orientation.
    void fft(Buffer* input,Buffer* tmp,Buffer* dest,bool inverse){
        p.inv=inverse;
        run(FFT,input,tmp);run(Transpose,tmp,input);run(FFT,input,dest);
    }
    // spec contains the cached transposed input spectrum. Result in c.
    double propagate(double wave,double dx,double z){
        p.wave=float(wave);p.dx=float(dx);p.z=float(z);
        const double expanded=wave*z/(N*dx);
        p.mode=expanded>dx;
        run(Transfer,&spec,&b);
        fft(&b,&c,&c,true);
        if(!p.mode)return dx; // result is c
        p.coeff=float(dx*dx/(2*wave*z));
        run(Quadratic,&c,&b);
        fft(&b,&c,&c,false);
        run(Transpose,&c,&b);
        p.coeff=float(expanded*expanded/(2*wave*z));
        run(Quadratic,&b,&c);
        return expanded;
    }
    double render(const unsigned char* phase,int key,double wave,double gap,double f,double z,double side,float* out){
        if(cache!=key){
            cache=-1;lastZ=-1;pitch=.008;
            ctx->UpdateSubresource(upload.buf.Get(),0,nullptr,phase,0,0);
            run(Source,nullptr,&b);
            fft(&b,&c,&spec,false);
            if(gap>0){
                pitch=propagate(wave,pitch,gap);
                p.mode=0;p.coeff=float(-pitch*pitch/(2*wave*f));
                run(Quadratic,&c,&b);
                fft(&b,&c,&spec,false);
            }
            cache=key;
        }
        // The field in c survives detector changes. Reuse b for the first pass.
        if(lastZ!=z){step=propagate(wave,pitch,z);lastZ=z;}
        p.footprint=float(side/(S*step));
        run(Horizontal,&c,&b);
        run(Intensity,&b,nullptr);
        D3D11_MAPPED_SUBRESOURCE mapped={};
        ctx->CopyResource(readback.Get(),screen.buf.Get());
        check(ctx->Map(readback.Get(),0,D3D11_MAP_READ,0,&mapped));
        memcpy(out,mapped.pData,S*S*4);
        ctx->Unmap(readback.Get(),0);
        return N*step;
    }
};
std::unique_ptr<Engine> engine;
std::mutex guard;
}
extern "C" __declspec(dllexport) int __cdecl AngularScreen(const unsigned char* phase,int key,int nm,int gap,int f,int z,double side,
    float* out,double* width,char* error) noexcept {
    if(!phase||!out||!width||!error||nm<380||nm>1100||z<0||gap<0||gap>5000||z>25000-gap||
       (gap&&f<50)||!(side>=10 && side<=1000))return 1;
    std::lock_guard<std::mutex> lock(guard);
    try{
        if(!engine){engine.reset(new Engine());engine->init();}
        *width=engine->render(phase,key,nm*1.e-6,gap,f,z,side,out);
        return 0;
    }catch(HRESULT hr){
        snprintf(error,512,"Direct3D 11 (0x%08lx) %.420s",(unsigned long)hr,engine?engine->why.c_str():"");
    }catch(...){snprintf(error,512,"GPU allocation failed");}
    engine.reset();return 2;
}
